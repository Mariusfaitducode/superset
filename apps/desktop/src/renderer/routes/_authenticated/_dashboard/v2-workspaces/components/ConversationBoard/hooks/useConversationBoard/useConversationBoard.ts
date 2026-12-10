import { useLiveQuery } from "@tanstack/react-db";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { useHostAgentEventRefresh } from "renderer/hooks/host-service/useHostAgentEventRefresh";
import {
	hostAllAgentReportsQuery,
	hostConversationMarksQuery,
} from "renderer/hooks/host-service/useHostConversationMarks";
import {
	hostConversationTodosQueryOptions,
	hostKeepsTodos,
} from "renderer/hooks/host-service/useHostConversationTodos";
import {
	type HostStore,
	holdHostStoreRefresh,
} from "renderer/hooks/host-service/useHostStoreRefresh";
import type { TerminalAgentBinding } from "renderer/hooks/host-service/useTerminalAgentBindings";
import { useNow } from "renderer/hooks/useNow";
import { getHostServiceClientByUrl } from "renderer/lib/host-service-client";
import { hostTerminalTitlesQuery } from "renderer/routes/_authenticated/_dashboard/components/DashboardSidebar/components/DashboardSidebarWorkspaceItem/components/DashboardSidebarExpandedWorkspaceRow/components/DashboardSidebarConversationList/hooks/hostTerminalTitles";
import { terminalTabNames } from "renderer/routes/_authenticated/_dashboard/components/DashboardSidebar/components/DashboardSidebarWorkspaceItem/components/DashboardSidebarExpandedWorkspaceRow/components/DashboardSidebarConversationList/utils/terminal-tab-names";
import {
	hostKeepsLiveStats,
	liveSessionStatsQuery,
	liveSessionStatsQueryKey,
} from "renderer/routes/_authenticated/_dashboard/office/hooks/useOfficeSessionStats";
import { useCollections } from "renderer/routes/_authenticated/providers/CollectionsProvider";
import { useHostWorkspaces } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { useSidebarPreference } from "renderer/stores/sidebar-preferences";
import { useV2NotificationStore } from "renderer/stores/v2-notifications";
import {
	type BoardMark,
	type BoardReport,
	type BoardStats,
	type BoardTodo,
	type BoardWorkspace,
	buildConversationCards,
	type ConversationCard,
	startOfLocalDay,
} from "../../utils/buildConversationCards";

export function conversationBoardBindingsQueryKey(hostUrl: string) {
	return ["conversation-board-bindings", hostUrl] as const;
}

const HOST_STORES: readonly HostStore[] = [
	"conversation-states",
	"agent-reports",
	"conversation-todos",
];

/** A prompt after a stop or an error starts a turn; a permission answer does not. */
function startsTurn(previous: string | undefined, current: string): boolean {
	return (
		current === "Start" &&
		previous !== undefined &&
		previous !== "Start" &&
		previous !== "PermissionRequest"
	);
}

function flatten<T>(results: Array<{ data?: T[] | null }>): T[] {
	return results.flatMap((result) => result.data ?? []);
}

/** The fields the board reads from a workspace, whichever list it comes from. */
export interface BoardSourceWorkspace {
	id: string;
	name: string;
	hostId: string;
	archivedAt?: unknown;
	projectName?: string | null;
	projectIconUrl?: string | null;
}

export interface ConversationBoardData {
	cards: ConversationCard[];
	/** False until every host answered once: only then may the board say "empty". */
	isReady: boolean;
	hostUrlById: ReadonlyMap<string, string>;
}

/**
 * Every live conversation of the given workspaces, with the state all other
 * surfaces show. One read per host and source, refreshed by host events
 * rather than a poll: an agent's change reaches the board in ~150 ms.
 */
export function useConversationBoard(
	workspaces: readonly BoardSourceWorkspace[],
): ConversationBoardData {
	const { cache } = useHostWorkspaces();
	const queryClient = useQueryClient();

	const { boardWorkspaces, hostUrlById } = useMemo(() => {
		const boardWorkspaces = new Map<string, BoardWorkspace>();
		const hostUrlById = new Map<string, string>();
		for (const workspace of workspaces) {
			if (workspace.archivedAt != null) continue;
			// A request would keep a sandbox VM awake, as in the sidebar.
			if (cache.isSandboxHost(workspace.hostId)) continue;
			const hostUrl = cache.resolveHostUrl(workspace.hostId);
			if (!hostUrl) continue;
			hostUrlById.set(workspace.hostId, hostUrl);
			boardWorkspaces.set(workspace.id, {
				id: workspace.id,
				name: workspace.name,
				hostId: workspace.hostId,
				projectName: workspace.projectName ?? null,
				projectIconUrl: workspace.projectIconUrl ?? null,
			});
		}
		return { boardWorkspaces, hostUrlById };
	}, [workspaces, cache]);
	const hostUrls = useMemo(
		() => [...new Set(hostUrlById.values())].sort(),
		[hostUrlById],
	);

	const bindingResults = useQueries({
		queries: hostUrls.map((hostUrl) => ({
			queryKey: conversationBoardBindingsQueryKey(hostUrl),
			queryFn: (): Promise<TerminalAgentBinding[]> =>
				getHostServiceClientByUrl(hostUrl).terminalAgents.list.query(),
			// Host events refresh it; the slow poll covers a missed event and
			// subagents the host expires on read.
			staleTime: 30_000,
			refetchInterval: 60_000,
			placeholderData: (previous: TerminalAgentBinding[] | undefined) =>
				previous,
		})),
	});
	useHostAgentEventRefresh({
		hostUrls,
		queryKeyFor: conversationBoardBindingsQueryKey,
	});

	const titleResults = useQueries({
		queries: hostUrls.map((hostUrl) => ({
			...hostTerminalTitlesQuery(hostUrl),
			// Agents retitle their terminal as the topic changes.
			refetchInterval: 15_000,
		})),
	});
	const markResults = useQueries({
		queries: hostUrls.map((hostUrl) => ({
			...hostConversationMarksQuery(hostUrl),
			placeholderData: (previous: unknown) => previous,
		})),
	});
	const reportResults = useQueries({
		queries: hostUrls.map((hostUrl) => ({
			...hostAllAgentReportsQuery(hostUrl),
			placeholderData: (previous: unknown) => previous,
		})),
	});
	const todoResults = useQueries({
		queries: hostUrls.map((hostUrl) => ({
			...hostConversationTodosQueryOptions(hostUrl),
			enabled: hostKeepsTodos(hostUrl),
		})),
	});
	const statsResults = useQueries({
		queries: hostUrls.map((hostUrl) => ({
			...liveSessionStatsQuery(hostUrl),
			enabled: hostKeepsLiveStats(hostUrl),
		})),
	});

	useEffect(() => {
		const releases = hostUrls.flatMap((hostUrl) =>
			HOST_STORES.map((store) => {
				const queryKey =
					store === "conversation-states"
						? hostConversationMarksQuery(hostUrl).queryKey
						: store === "agent-reports"
							? hostAllAgentReportsQuery(hostUrl).queryKey
							: hostConversationTodosQueryOptions(hostUrl).queryKey;
				return holdHostStoreRefresh(hostUrl, store, queryClient, queryKey);
			}),
		);
		return () => {
			for (const release of releases) release();
		};
	}, [hostUrls, queryClient]);

	// The last prompt lives in the transcript, read by the stats. Re-read
	// them when a turn starts, so "talked today" follows the user at once.
	const bindingsKey = bindingResults
		.map((result) => result.dataUpdatedAt)
		.join(",");
	const lastTypes = useRef(new Map<string, string>());
	// biome-ignore lint/correctness/useExhaustiveDependencies: bindingsKey tracks bindingResults
	useEffect(() => {
		hostUrls.forEach((hostUrl, index) => {
			let turnStarted = false;
			for (const binding of bindingResults[index]?.data ?? []) {
				const previous = lastTypes.current.get(binding.terminalId);
				lastTypes.current.set(binding.terminalId, binding.lastEventType);
				if (startsTurn(previous, binding.lastEventType)) turnStarted = true;
			}
			if (turnStarted) {
				void queryClient.invalidateQueries({
					queryKey: liveSessionStatsQueryKey(hostUrl),
				});
			}
		});
	}, [bindingsKey, hostUrls, queryClient]);

	const terminalSeenAt = useV2NotificationStore(
		(state) => state.terminalSeenAt,
	);
	const syncNames = useSidebarPreference("syncConversationNames");
	const showAgentTodos = useSidebarPreference("showAgentTodos");
	// A silent turn turns "to check", and midnight moves "today", with no event.
	const now = useNow(60_000).getTime();

	const collections = useCollections();
	const { data: localRows = [] } = useLiveQuery(
		(query) => query.from({ state: collections.v2WorkspaceLocalState }),
		[collections],
	);
	const tabNames = useMemo(
		() =>
			new Map(
				localRows.flatMap((row) => [...terminalTabNames(row.paneLayout)]),
			),
		[localRows],
	);

	const dataKey = [
		bindingResults,
		titleResults,
		markResults,
		reportResults,
		todoResults,
		statsResults,
	]
		.map((results) => results.map((result) => result.dataUpdatedAt).join(","))
		.join("|");

	// biome-ignore lint/correctness/useExhaustiveDependencies: dataKey tracks the query results
	const cards = useMemo(() => {
		const titles = new Map(
			titleResults.flatMap((result) => [...(result.data ?? new Map())]),
		);
		const marks = new Map<string, BoardMark>();
		for (const mark of flatten(
			markResults as Array<{ data?: BoardMark[] | null }>,
		)) {
			marks.set(mark.terminalId, mark);
		}
		const reports = new Map<string, BoardReport[]>();
		for (const report of flatten(
			reportResults as Array<{ data?: BoardReport[] | null }>,
		)) {
			const list = reports.get(report.terminalId) ?? [];
			list.push(report);
			reports.set(report.terminalId, list);
		}
		const todos = new Map<string, BoardTodo[]>();
		for (const todo of flatten(
			todoResults as Array<{ data?: BoardTodo[] | null }>,
		)) {
			const list = todos.get(todo.terminalId) ?? [];
			list.push(todo);
			todos.set(todo.terminalId, list);
		}
		const stats = new Map<string, BoardStats>();
		for (const row of flatten(statsResults)) {
			if (row.stats) stats.set(row.terminalId, row.stats);
		}
		return buildConversationCards({
			bindings: flatten(bindingResults),
			workspaces: boardWorkspaces,
			terminalSeenAt,
			titles,
			tabNames,
			syncNames,
			marks,
			reports,
			todos,
			showAgentTodos,
			stats,
			now,
			startOfToday: startOfLocalDay(now),
		});
	}, [
		dataKey,
		boardWorkspaces,
		terminalSeenAt,
		tabNames,
		syncNames,
		showAgentTodos,
		now,
	]);

	const isReady = bindingResults.every(
		(result) => result.isSuccess || result.isError,
	);
	return { cards, isReady, hostUrlById };
}
