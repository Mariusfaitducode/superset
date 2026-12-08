import { describe, expect, test } from "bun:test";
import {
	type BoardBinding,
	type BoardReport,
	type BuildConversationCardsInput,
	buildConversationCards,
	countConversationCards,
	groupConversationCards,
	startOfLocalDay,
} from "./buildConversationCards";

const NOW = new Date(2026, 11, 8, 15, 0).getTime();
const TODAY = startOfLocalDay(NOW);
const HOUR = 60 * 60_000;

function binding(
	terminalId: string,
	overrides: Partial<BoardBinding> = {},
): BoardBinding {
	return {
		terminalId,
		workspaceId: "ws-1",
		agentId: "claude",
		lastEventType: "Stop",
		lastEventAt: NOW - HOUR,
		startedAt: NOW - 5 * HOUR,
		...overrides,
	};
}

function build(overrides: Partial<BuildConversationCardsInput> = {}) {
	return buildConversationCards({
		bindings: [],
		workspaces: new Map([
			[
				"ws-1",
				{
					id: "ws-1",
					name: "Workspace one",
					hostId: "host-1",
					projectName: "hub",
					projectIconUrl: null,
				},
			],
		]),
		terminalSeenAt: {},
		titles: new Map(),
		tabNames: new Map(),
		syncNames: false,
		marks: new Map(),
		reports: new Map(),
		todos: new Map(),
		showAgentTodos: true,
		stats: new Map(),
		now: NOW,
		startOfToday: TODAY,
		...overrides,
	});
}

describe("buildConversationCards", () => {
	test("gives each conversation of a workspace its own card and column", () => {
		const cards = build({
			bindings: [
				binding("t-working", { lastEventType: "Start" }),
				binding("t-permission", { lastEventType: "PermissionRequest" }),
				binding("t-read", { lastEventType: "Stop" }),
			],
			terminalSeenAt: { "t-read": NOW },
		});
		expect(
			Object.fromEntries(cards.map((card) => [card.terminalId, card.column])),
		).toEqual({
			"t-working": "working",
			"t-permission": "waiting",
			"t-read": "todo",
		});
	});

	test("keeps a conversation whose subagents still run in Working", () => {
		const [card] = build({
			bindings: [
				binding("t-1", {
					lastEventType: "Stop",
					subagents: [{ lastEventAt: NOW - HOUR + 1_000 }],
				}),
			],
			terminalSeenAt: { "t-1": NOW },
		});
		expect(card?.column).toBe("working");
		expect(card?.liveChildren).toBe(1);
	});

	test("puts an open decision in Waiting and shows its summary", () => {
		const report: BoardReport = {
			terminalId: "t-1",
			kind: "decision",
			status: "open",
			createdAt: NOW - HOUR - 60_000,
			summary: "Pick the column names",
		};
		const [card] = build({
			bindings: [binding("t-1")],
			terminalSeenAt: { "t-1": NOW },
			reports: new Map([["t-1", [report]]]),
		});
		expect(card?.column).toBe("waiting");
		expect(card?.openReport).toEqual({
			kind: "decision",
			summary: "Pick the column names",
		});
	});

	test("puts a reported DONE in Done", () => {
		const [card] = build({
			bindings: [binding("t-1")],
			terminalSeenAt: { "t-1": NOW },
			reports: new Map([
				[
					"t-1",
					[
						{
							terminalId: "t-1",
							kind: "done",
							status: "answered",
							createdAt: NOW - HOUR,
							summary: "Shipped",
						},
					],
				],
			]),
		});
		expect(card?.column).toBe("done");
		expect(card?.openReport).toBeNull();
	});

	test("follows a pin while the agent is not running", () => {
		const [card] = build({
			bindings: [binding("t-1")],
			terminalSeenAt: { "t-1": NOW },
			marks: new Map([
				[
					"t-1",
					{ terminalId: "t-1", state: "done", setBy: "user", setAt: NOW },
				],
			]),
		});
		expect(card?.column).toBe("done");
	});

	test("tells whether the user wrote to it today", () => {
		const cards = build({
			bindings: [binding("t-today"), binding("t-yesterday"), binding("t-old")],
			stats: new Map([
				[
					"t-today",
					{
						model: null,
						contextUsed: 0,
						contextMax: null,
						lastPromptAt: TODAY,
					},
				],
				[
					"t-yesterday",
					{
						model: null,
						contextUsed: 50,
						contextMax: 200,
						lastPromptAt: TODAY - 1,
					},
				],
			]),
		});
		const byId = new Map(cards.map((card) => [card.terminalId, card]));
		expect(byId.get("t-today")?.talkedToday).toBe(true);
		expect(byId.get("t-yesterday")?.talkedToday).toBe(false);
		expect(byId.get("t-yesterday")?.contextShare).toBe(0.25);
		expect(byId.get("t-old")?.lastPromptAt).toBeNull();
	});

	test("skips conversations of workspaces not shown", () => {
		expect(
			build({ bindings: [binding("t-1", { workspaceId: "elsewhere" })] }),
		).toEqual([]);
	});
});

describe("groupConversationCards", () => {
	test("lists today's conversations first, then the longest wait", () => {
		const cards = build({
			bindings: [
				binding("t-early", {
					lastEventType: "PermissionRequest",
					lastEventAt: NOW - 3 * HOUR,
				}),
				binding("t-late", {
					lastEventType: "PermissionRequest",
					lastEventAt: NOW - HOUR,
				}),
				binding("t-talked", { lastEventType: "PermissionRequest" }),
			],
			stats: new Map([
				[
					"t-talked",
					{
						model: null,
						contextUsed: 0,
						contextMax: null,
						lastPromptAt: NOW - 10_000,
					},
				],
			]),
		});
		const waiting = groupConversationCards(cards).find(
			(group) => group.column === "waiting",
		);
		expect(waiting?.today.map((card) => card.terminalId)).toEqual(["t-talked"]);
		expect(waiting?.earlier.map((card) => card.terminalId)).toEqual([
			"t-early",
			"t-late",
		]);
		expect(countConversationCards(cards)).toEqual({
			active: 3,
			talkedToday: 1,
			waiting: 3,
			working: 0,
		});
	});
});
