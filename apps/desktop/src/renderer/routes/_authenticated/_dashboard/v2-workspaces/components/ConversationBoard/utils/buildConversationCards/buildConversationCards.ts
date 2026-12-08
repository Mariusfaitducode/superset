import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import {
	AGENT_IDENTITY_LABELS,
	type AgentIdentityId,
} from "@superset/shared/agent-catalog";
import {
	countLiveChildren,
	deriveConversationState,
	deriveWorkState,
	type WorkState,
	type WorkStateInfo,
	type WorkStateMark,
	type WorkStateReport,
} from "@superset/shared/work-state";
import { pickConversationTitle } from "renderer/routes/_authenticated/_dashboard/components/DashboardSidebar/components/DashboardSidebarWorkspaceItem/components/DashboardSidebarExpandedWorkspaceRow/components/DashboardSidebarConversationList/utils/conversation-title";

export type ConversationColumn = "waiting" | "working" | "todo" | "done";

export const CONVERSATION_COLUMNS: readonly ConversationColumn[] = [
	"waiting",
	"working",
	"todo",
	"done",
];

export const CONVERSATION_COLUMN_LABELS: Record<
	ConversationColumn,
	MessageDescriptor
> = {
	waiting: msg({ message: "Waiting on you" }),
	working: msg({ message: "Working" }),
	todo: msg({ message: "To do" }),
	done: msg({ message: "Done" }),
};

/** "To check" (a silent turn) needs a look from the user, like a wait. */
const COLUMN_OF_STATE: Record<WorkState, ConversationColumn> = {
	waiting: "waiting",
	check: "waiting",
	working: "working",
	todos: "todo",
	resume: "todo",
	done: "done",
};

export interface BoardBinding {
	terminalId: string;
	workspaceId: string;
	agentId: AgentIdentityId;
	lastEventType: string;
	lastEventAt: number;
	startedAt: number;
	subagents?: readonly { lastEventAt?: number }[];
	backgroundTasks?: readonly { kind: string }[];
}

export interface BoardWorkspace {
	id: string;
	name: string;
	hostId: string;
	projectName: string | null;
	projectIconUrl: string | null;
}

export interface BoardReport extends WorkStateReport {
	terminalId: string;
	summary: string;
}

export interface BoardTodo {
	terminalId: string;
	text: string;
	done: boolean;
	author?: string;
}

export interface BoardMark extends WorkStateMark {
	terminalId: string;
}

export interface BoardStats {
	model: string | null;
	contextUsed: number;
	contextMax: number | null;
	/** Absent on hosts older than the field. */
	lastPromptAt?: number | null;
}

export interface ConversationCard {
	terminalId: string;
	workspaceId: string;
	hostId: string;
	title: string;
	agentLabel: string;
	workspaceName: string;
	projectName: string | null;
	projectIconUrl: string | null;
	work: WorkStateInfo;
	column: ConversationColumn;
	/** Host clock, ms: when the conversation entered its current state. */
	since: number;
	/** When the user last wrote to it; null when the host cannot tell. */
	lastPromptAt: number | null;
	talkedToday: boolean;
	/** The open report the user has to read, newest first. */
	openReport: { kind: BoardReport["kind"]; summary: string } | null;
	topTodo: string | null;
	openTodos: number;
	liveChildren: number;
	/** 0–1, null when unknown. */
	contextShare: number | null;
}

export interface BuildConversationCardsInput {
	bindings: Iterable<BoardBinding>;
	workspaces: ReadonlyMap<string, BoardWorkspace>;
	terminalSeenAt: Readonly<Record<string, number>>;
	titles: ReadonlyMap<
		string,
		{ customTitle: string | null; runtimeTitle: string | null }
	>;
	tabNames: ReadonlyMap<string, string>;
	syncNames: boolean;
	marks: ReadonlyMap<string, BoardMark>;
	reports: ReadonlyMap<string, readonly BoardReport[]>;
	todos: ReadonlyMap<string, readonly BoardTodo[]>;
	showAgentTodos: boolean;
	stats: ReadonlyMap<string, BoardStats>;
	now: number;
	/** Local midnight, ms. */
	startOfToday: number;
}

/** Reports the user still has to act on; a progress note asks nothing. */
const OPEN_REPORT_KINDS = new Set(["decision", "draft", "blocked", "done"]);

/**
 * One card per live agent conversation in the given workspaces. The state is
 * the one every other surface shows (`deriveWorkState`): pull requests never
 * decide it.
 */
export function buildConversationCards(
	input: BuildConversationCardsInput,
): ConversationCard[] {
	const cards: ConversationCard[] = [];
	for (const binding of input.bindings) {
		const workspace = input.workspaces.get(binding.workspaceId);
		if (!workspace) continue;
		const { terminalId } = binding;
		const liveChildren = countLiveChildren(binding);
		const conversation = deriveConversationState({
			lastEventType: binding.lastEventType,
			lastEventAt: binding.lastEventAt,
			lastSeenAt: input.terminalSeenAt[terminalId],
			liveChildren,
		});
		const todos = (input.todos.get(terminalId) ?? []).filter(
			(todo) => !todo.done && (input.showAgentTodos || todo.author !== "agent"),
		);
		const reports = input.reports.get(terminalId) ?? [];
		const mark = input.marks.get(terminalId) ?? null;
		const work = deriveWorkState({
			conversation,
			since: binding.lastEventAt,
			openTodos: todos.length,
			reports,
			mark: mark
				? { state: mark.state, setBy: mark.setBy, setAt: mark.setAt }
				: null,
			hasChildren: (binding.subagents?.length ?? 0) > 0,
			now: input.now,
		});
		const openReport =
			[...reports]
				.filter(
					(report) =>
						report.status === "open" && OPEN_REPORT_KINDS.has(report.kind),
				)
				.sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
		const stats = input.stats.get(terminalId);
		const lastPromptAt = stats?.lastPromptAt ?? null;
		const agentLabel =
			AGENT_IDENTITY_LABELS[binding.agentId] ?? binding.agentId;
		const title = input.titles.get(terminalId);
		cards.push({
			terminalId,
			workspaceId: binding.workspaceId,
			hostId: workspace.hostId,
			title: pickConversationTitle({
				customTitle: title?.customTitle ?? null,
				tabName: input.tabNames.get(terminalId) ?? null,
				runtimeTitle: title?.runtimeTitle ?? null,
				agentLabel,
				syncNames: input.syncNames,
			}),
			agentLabel,
			workspaceName: workspace.name,
			projectName: workspace.projectName,
			projectIconUrl: workspace.projectIconUrl,
			work,
			column: COLUMN_OF_STATE[work.state],
			since: binding.lastEventAt,
			lastPromptAt,
			talkedToday: lastPromptAt !== null && lastPromptAt >= input.startOfToday,
			openReport: openReport
				? { kind: openReport.kind, summary: openReport.summary }
				: null,
			topTodo: todos[0]?.text ?? null,
			openTodos: todos.length,
			liveChildren,
			contextShare:
				stats?.contextMax && stats.contextMax > 0
					? Math.min(1, stats.contextUsed / stats.contextMax)
					: null,
		});
	}
	return cards;
}

export interface ConversationColumnGroups {
	column: ConversationColumn;
	/** Talked to today, last message first. */
	today: ConversationCard[];
	/** Not yet today: the longest wait first in "Waiting", else the latest. */
	earlier: ConversationCard[];
}

export function groupConversationCards(
	cards: readonly ConversationCard[],
): ConversationColumnGroups[] {
	return CONVERSATION_COLUMNS.map((column) => {
		const inColumn = cards.filter((card) => card.column === column);
		const today = inColumn
			.filter((card) => card.talkedToday)
			.sort((a, b) => (b.lastPromptAt ?? 0) - (a.lastPromptAt ?? 0));
		const earlier = inColumn
			.filter((card) => !card.talkedToday)
			.sort((a, b) =>
				column === "waiting" ? a.since - b.since : b.since - a.since,
			);
		return { column, today, earlier };
	});
}

export interface ConversationBoardCounts {
	active: number;
	talkedToday: number;
	waiting: number;
	working: number;
}

export function countConversationCards(
	cards: readonly ConversationCard[],
): ConversationBoardCounts {
	return {
		active: cards.length,
		talkedToday: cards.filter((card) => card.talkedToday).length,
		waiting: cards.filter((card) => card.column === "waiting").length,
		working: cards.filter((card) => card.column === "working").length,
	};
}

export function startOfLocalDay(now: number): number {
	const day = new Date(now);
	day.setHours(0, 0, 0, 0);
	return day.getTime();
}
