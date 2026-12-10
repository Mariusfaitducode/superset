import { describe, expect, test } from "bun:test";
import {
	type BuildFocusGraphInput,
	buildFocusGraph,
	daysUntil,
	type GraphConversationInput,
	rankFocusItems,
} from "./buildFocusGraph";

const TODAY = new Date(2026, 11, 10).getTime();
const NOW = TODAY + 15 * 60 * 60_000;
const HOUR = 60 * 60_000;

function conversation(
	terminalId: string,
	overrides: Partial<GraphConversationInput> = {},
): GraphConversationInput {
	return {
		terminalId,
		workspaceId: "ws-1",
		title: terminalId,
		state: "working",
		column: "working",
		since: NOW - HOUR,
		talkedToday: true,
		why: null,
		...overrides,
	};
}

function build(overrides: Partial<BuildFocusGraphInput> = {}) {
	return buildFocusGraph({
		subjects: [
			{
				id: "fleet",
				name: "Fleet",
				status: "inProgress",
				notionUrl: "https://www.notion.so/fleet",
				deadline: null,
			},
		],
		otherSubject: { id: "other", name: "Other" },
		workspaces: [
			{ id: "ws-1", name: "Fleet app", subjectId: "fleet", labels: [] },
		],
		conversations: [],
		pullRequests: [],
		showIdle: false,
		now: NOW,
		startOfToday: TODAY,
		...overrides,
	});
}

describe("buildFocusGraph", () => {
	test("links subject, workspace, conversation, PR and ticket", () => {
		const graph = build({
			conversations: [conversation("t-1")],
			pullRequests: [
				{
					key: "org/hub#12",
					title: "Fleet page",
					number: 12,
					url: "https://github.com/org/hub/pull/12",
					subjectId: "fleet",
					workspaceId: "ws-1",
					waitingOnViewer: false,
					tickets: [
						{ url: "https://linear.app/x/T-1", title: "T-1", source: "linear" },
					],
				},
			],
		});
		expect(graph.edges).toEqual([
			{ source: "subject:fleet", target: "ticket:https://www.notion.so/fleet" },
			{ source: "subject:fleet", target: "workspace:ws-1" },
			{ source: "workspace:ws-1", target: "conversation:t-1" },
			{ source: "workspace:ws-1", target: "pr:org/hub#12" },
			{ source: "pr:org/hub#12", target: "ticket:https://linear.app/x/T-1" },
		]);
	});

	test("hides idle workspaces and unused subjects unless asked", () => {
		const graph = build({
			workspaces: [
				{ id: "ws-1", name: "Idle", subjectId: "fleet", labels: [] },
				{ id: "ws-2", name: "Today", subjectId: "other", labels: ["Today"] },
			],
		});
		const ids = graph.nodes.map((node) => node.id);
		expect(ids).toContain("workspace:ws-2");
		expect(ids).not.toContain("workspace:ws-1");
		expect(ids).not.toContain("subject:fleet");

		const all = build({
			showIdle: true,
			workspaces: [
				{ id: "ws-1", name: "Idle", subjectId: "fleet", labels: [] },
			],
		});
		expect(all.nodes.map((node) => node.id)).toContain("workspace:ws-1");
	});

	test("keeps a subject with a near deadline and no open work", () => {
		const graph = build({
			workspaces: [],
			subjects: [
				{
					id: "audit",
					name: "Audit",
					status: "planning",
					notionUrl: null,
					deadline: "2026-12-12",
				},
			],
		});
		const subject = graph.nodes.find((node) => node.id === "subject:audit");
		expect(subject?.daysLeft).toBe(2);
		expect(subject?.urgency).toBe(0.9);
	});

	test("a subject is as pressing as its most pressing conversation", () => {
		const graph = build({
			conversations: [
				conversation("t-wait", {
					state: "waiting",
					column: "waiting",
					since: NOW - 4 * HOUR,
				}),
				conversation("t-work"),
			],
		});
		const byId = new Map(graph.nodes.map((node) => [node.id, node]));
		const waiting = byId.get("conversation:t-wait")?.urgency ?? 0;
		expect(waiting).toBeCloseTo(1, 5);
		expect(byId.get("workspace:ws-1")?.urgency).toBe(waiting);
		expect(byId.get("subject:fleet")?.urgency).toBe(waiting);
	});
});

describe("rankFocusItems", () => {
	test("puts waits and near deadlines before calmer work", () => {
		const graph = build({
			subjects: [
				{
					id: "fleet",
					name: "Fleet",
					status: "inProgress",
					notionUrl: null,
					deadline: "2026-12-30",
				},
				{
					id: "audit",
					name: "Audit",
					status: "planning",
					notionUrl: null,
					deadline: "2026-12-09",
				},
			],
			conversations: [
				conversation("t-wait", {
					state: "waiting",
					column: "waiting",
					since: NOW - 2 * HOUR,
				}),
				conversation("t-work"),
			],
		});
		const items = rankFocusItems(graph);
		expect(items.map((item) => [item.reason, item.nodeId])).toEqual([
			["deadline", "subject:audit"],
			["waiting", "conversation:t-wait"],
		]);
		expect(items[1]?.subject).toBe("Fleet");
	});
});

test("daysUntil counts whole local days", () => {
	expect(daysUntil("2026-12-10", TODAY)).toBe(0);
	expect(daysUntil("2026-12-09", TODAY)).toBe(-1);
	expect(daysUntil("2027-01-01", TODAY)).toBe(22);
});
