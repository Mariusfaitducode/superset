import type { WorkState } from "@superset/shared/work-state";

export type GraphNodeKind =
	| "subject"
	| "workspace"
	| "conversation"
	| "pullRequest"
	| "ticket";

/** Workspace labels that ask for the user's attention, with their weight. */
const PRIORITY_LABELS: Record<string, number> = {
	"top priority": 0.35,
	today: 0.25,
	waiting: 0.2,
};

/** A subject: a project of the PR page, with its Notion page and deadline. */
export interface GraphSubjectInput {
	id: string;
	name: string;
	status: string | null;
	notionUrl: string | null;
	/** `YYYY-MM-DD`, local time. */
	deadline: string | null;
}

export interface GraphWorkspaceInput {
	id: string;
	name: string;
	subjectId: string;
	labels: readonly string[];
}

export interface GraphConversationInput {
	terminalId: string;
	workspaceId: string;
	title: string;
	state: WorkState;
	column: "waiting" | "working" | "todo" | "done";
	/** When it entered its state, ms. */
	since: number;
	talkedToday: boolean;
	why: string | null;
}

export interface GraphTicketInput {
	url: string;
	title: string | null;
	source: "notion" | "linear" | "jira";
}

export interface GraphPullRequestInput {
	key: string;
	title: string;
	number: number;
	url: string;
	subjectId: string;
	/** The workspace on its head branch, if any. */
	workspaceId: string | null;
	waitingOnViewer: boolean;
	tickets: readonly GraphTicketInput[];
}

export interface BuildFocusGraphInput {
	subjects: readonly GraphSubjectInput[];
	/** The bucket of workspaces no subject claims. */
	otherSubject: { id: string; name: string };
	workspaces: readonly GraphWorkspaceInput[];
	conversations: readonly GraphConversationInput[];
	pullRequests: readonly GraphPullRequestInput[];
	/** Keep workspaces with no conversation, PR or priority label. */
	showIdle: boolean;
	now: number;
	startOfToday: number;
}

export interface GraphNode {
	id: string;
	kind: GraphNodeKind;
	label: string;
	/** 0–1: how much it needs the user now. */
	urgency: number;
	/** Conversations only. */
	state?: WorkState;
	talkedToday?: boolean;
	/** Subjects: days until the deadline, negative when late. */
	daysLeft?: number | null;
	status?: string | null;
	url?: string | null;
	workspaceId?: string;
	terminalId?: string;
	subjectId?: string;
	labels?: readonly string[];
	why?: string | null;
	since?: number;
	waitingOnViewer?: boolean;
}

export interface GraphEdge {
	source: string;
	target: string;
}

export interface FocusGraph {
	nodes: GraphNode[];
	edges: GraphEdge[];
}

const DAY = 24 * 60 * 60_000;

const COLUMN_URGENCY: Record<GraphConversationInput["column"], number> = {
	waiting: 0.8,
	working: 0.45,
	todo: 0.35,
	done: 0.1,
};

/** Subjects the user parked: they stay on the map, quietly. */
const QUIET_STATUSES = new Set(["paused", "backlog", "done", "canceled"]);

export function subjectNodeId(id: string): string {
	return `subject:${id}`;
}
export function workspaceNodeId(id: string): string {
	return `workspace:${id}`;
}
export function conversationNodeId(terminalId: string): string {
	return `conversation:${terminalId}`;
}
function pullRequestNodeId(key: string): string {
	return `pr:${key}`;
}
function ticketNodeId(url: string): string {
	return `ticket:${url}`;
}

/** Whole days from today to a `YYYY-MM-DD` date; negative when past. */
export function daysUntil(deadline: string, startOfToday: number): number {
	const [year, month, day] = deadline.split("-").map(Number);
	const due = new Date(year as number, (month as number) - 1, day).getTime();
	return Math.round((due - startOfToday) / DAY);
}

/** 1 when late or due today, fading to 0 three weeks out. */
export function deadlineUrgency(daysLeft: number | null): number {
	if (daysLeft === null) return 0;
	if (daysLeft <= 0) return 1;
	if (daysLeft <= 2) return 0.9;
	if (daysLeft <= 7) return 0.7;
	if (daysLeft <= 21) return 0.4;
	return 0.1;
}

function conversationUrgency(
	conversation: GraphConversationInput,
	now: number,
): number {
	const base = COLUMN_URGENCY[conversation.column];
	if (conversation.column !== "waiting") return base;
	// A wait grows more pressing over its first hours.
	const hours = Math.max(0, now - conversation.since) / (60 * 60_000);
	return Math.min(1, base + Math.min(0.2, hours / 20));
}

function labelUrgency(labels: readonly string[]): number {
	let best = 0;
	for (const label of labels) {
		best = Math.max(best, PRIORITY_LABELS[label.toLowerCase()] ?? 0);
	}
	return best;
}

/**
 * The map of the user's work: subjects, their workspaces, the conversations
 * and PRs in them, and the tickets the PRs link. Each node carries how much
 * it needs the user now, so the view can size and rank it.
 */
export function buildFocusGraph(input: BuildFocusGraphInput): FocusGraph {
	const nodes = new Map<string, GraphNode>();
	const edges: GraphEdge[] = [];
	const edgeKeys = new Set<string>();
	const link = (source: string, target: string) => {
		const key = `${source}→${target}`;
		if (edgeKeys.has(key)) return;
		edgeKeys.add(key);
		edges.push({ source, target });
	};

	const conversationsByWorkspace = new Map<string, GraphConversationInput[]>();
	for (const conversation of input.conversations) {
		const list = conversationsByWorkspace.get(conversation.workspaceId) ?? [];
		list.push(conversation);
		conversationsByWorkspace.set(conversation.workspaceId, list);
	}
	const pullRequestsByWorkspace = new Map<string, GraphPullRequestInput[]>();
	for (const pr of input.pullRequests) {
		if (!pr.workspaceId) continue;
		const list = pullRequestsByWorkspace.get(pr.workspaceId) ?? [];
		list.push(pr);
		pullRequestsByWorkspace.set(pr.workspaceId, list);
	}

	const shownWorkspaces = input.workspaces.filter(
		(workspace) =>
			input.showIdle ||
			conversationsByWorkspace.has(workspace.id) ||
			pullRequestsByWorkspace.has(workspace.id) ||
			labelUrgency(workspace.labels) > 0,
	);
	const shownWorkspaceIds = new Set(shownWorkspaces.map((ws) => ws.id));
	const usedSubjects = new Set<string>([
		...shownWorkspaces.map((workspace) => workspace.subjectId),
		...input.pullRequests.map((pr) => pr.subjectId),
	]);

	const subjects = [
		...input.subjects,
		{
			id: input.otherSubject.id,
			name: input.otherSubject.name,
			status: null,
			notionUrl: null,
			deadline: null,
		},
	];
	for (const subject of subjects) {
		const daysLeft = subject.deadline
			? daysUntil(subject.deadline, input.startOfToday)
			: null;
		const quiet = subject.status !== null && QUIET_STATUSES.has(subject.status);
		// A subject with nothing open shows only for a live deadline.
		if (!usedSubjects.has(subject.id) && (quiet || daysLeft === null)) {
			continue;
		}
		const id = subjectNodeId(subject.id);
		nodes.set(id, {
			id,
			kind: "subject",
			label: subject.name,
			urgency: deadlineUrgency(daysLeft),
			daysLeft,
			status: subject.status,
			url: subject.notionUrl,
			subjectId: subject.id,
		});
		if (subject.notionUrl) {
			const ticketId = ticketNodeId(subject.notionUrl);
			nodes.set(ticketId, {
				id: ticketId,
				kind: "ticket",
				label: subject.name,
				urgency: 0,
				url: subject.notionUrl,
				subjectId: subject.id,
			});
			link(id, ticketId);
		}
	}

	for (const workspace of shownWorkspaces) {
		const id = workspaceNodeId(workspace.id);
		nodes.set(id, {
			id,
			kind: "workspace",
			label: workspace.name,
			urgency: labelUrgency(workspace.labels),
			labels: workspace.labels,
			workspaceId: workspace.id,
			subjectId: workspace.subjectId,
		});
		link(subjectNodeId(workspace.subjectId), id);
		for (const conversation of conversationsByWorkspace.get(workspace.id) ??
			[]) {
			const conversationId = conversationNodeId(conversation.terminalId);
			nodes.set(conversationId, {
				id: conversationId,
				kind: "conversation",
				label: conversation.title,
				urgency: conversationUrgency(conversation, input.now),
				state: conversation.state,
				talkedToday: conversation.talkedToday,
				workspaceId: workspace.id,
				terminalId: conversation.terminalId,
				subjectId: workspace.subjectId,
				why: conversation.why,
				since: conversation.since,
			});
			link(id, conversationId);
		}
	}

	for (const pr of input.pullRequests) {
		const id = pullRequestNodeId(pr.key);
		nodes.set(id, {
			id,
			kind: "pullRequest",
			label: `#${pr.number} ${pr.title}`,
			urgency: pr.waitingOnViewer ? 0.6 : 0.2,
			url: pr.url,
			subjectId: pr.subjectId,
			workspaceId: pr.workspaceId ?? undefined,
			waitingOnViewer: pr.waitingOnViewer,
		});
		link(
			pr.workspaceId && shownWorkspaceIds.has(pr.workspaceId)
				? workspaceNodeId(pr.workspaceId)
				: subjectNodeId(pr.subjectId),
			id,
		);
		for (const ticket of pr.tickets) {
			const ticketId = ticketNodeId(ticket.url);
			if (!nodes.has(ticketId)) {
				nodes.set(ticketId, {
					id: ticketId,
					kind: "ticket",
					label: ticket.title ?? ticket.url,
					urgency: 0,
					url: ticket.url,
					subjectId: pr.subjectId,
				});
			}
			link(id, ticketId);
		}
	}

	// A parent is as pressing as its most pressing child.
	const children = new Map<string, string[]>();
	for (const edge of edges) {
		const list = children.get(edge.source) ?? [];
		list.push(edge.target);
		children.set(edge.source, list);
	}
	const settle = (id: string, seen: Set<string>): number => {
		const node = nodes.get(id);
		if (!node || seen.has(id)) return 0;
		seen.add(id);
		let urgency = node.urgency;
		for (const child of children.get(id) ?? []) {
			urgency = Math.max(urgency, settle(child, seen));
		}
		if (
			node.kind === "subject" &&
			node.status &&
			QUIET_STATUSES.has(node.status)
		)
			urgency *= 0.5;
		node.urgency = urgency;
		return urgency;
	};
	for (const node of nodes.values()) {
		if (node.kind === "subject") settle(node.id, new Set());
	}

	return {
		nodes: [...nodes.values()],
		edges: edges.filter(
			(edge) => nodes.has(edge.source) && nodes.has(edge.target),
		),
	};
}

export type FocusItemReason =
	| "waiting"
	| "deadline"
	| "pullRequest"
	| "priorityLabel";

export interface FocusItem {
	nodeId: string;
	reason: FocusItemReason;
	label: string;
	/** The subject's name, for context. */
	subject: string | null;
	score: number;
	/** Waits: since, ms. Deadlines: days left. */
	since?: number;
	daysLeft?: number;
	labels?: readonly string[];
}

/**
 * What to look at first: conversations waiting on the user, near deadlines,
 * PRs on the user, and workspaces labelled as a priority. Most pressing first.
 */
export function rankFocusItems(graph: FocusGraph, limit = 12): FocusItem[] {
	const subjectName = new Map(
		graph.nodes
			.filter((node) => node.kind === "subject")
			.map((node) => [node.subjectId, node.label]),
	);
	const items: FocusItem[] = [];
	for (const node of graph.nodes) {
		const subject = node.subjectId
			? (subjectName.get(node.subjectId) ?? null)
			: null;
		if (node.kind === "conversation" && node.state === "waiting") {
			items.push({
				nodeId: node.id,
				reason: "waiting",
				label: node.label,
				subject,
				score: node.urgency + 0.1,
				since: node.since,
			});
		} else if (
			node.kind === "subject" &&
			node.daysLeft !== null &&
			node.daysLeft !== undefined &&
			node.daysLeft <= 14
		) {
			items.push({
				nodeId: node.id,
				reason: "deadline",
				label: node.label,
				subject: null,
				score: deadlineUrgency(node.daysLeft) + 0.05,
				daysLeft: node.daysLeft,
			});
		} else if (node.kind === "pullRequest" && node.waitingOnViewer) {
			items.push({
				nodeId: node.id,
				reason: "pullRequest",
				label: node.label,
				subject,
				score: node.urgency,
			});
		} else if (node.kind === "workspace") {
			const weight = labelUrgency(node.labels ?? []);
			if (weight >= PRIORITY_LABELS.today) {
				items.push({
					nodeId: node.id,
					reason: "priorityLabel",
					label: node.label,
					subject,
					score: 0.4 + weight,
					labels: node.labels,
				});
			}
		}
	}
	return items.sort((a, b) => b.score - a.score).slice(0, limit);
}
