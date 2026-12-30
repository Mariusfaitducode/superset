import {
	SortableContext,
	useSortable,
	verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useLingui } from "@lingui/react/macro";
import { OverflowFadeContainer } from "@superset/ui/overflow-fade-container";
import { Tooltip, TooltipContent, TooltipTrigger } from "@superset/ui/tooltip";
import { cn } from "@superset/ui/utils";
import { useMatchRoute, useNavigate } from "@tanstack/react-router";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { HiOutlineCog6Tooth } from "react-icons/hi2";
import {
	SidebarCardSlot,
	useHiringCard,
	usePaymentFailedCard,
	useReleaseNotesCard,
	useStarNagCard,
} from "renderer/components/SidebarCardSlot";
import { UpdatesPill } from "renderer/components/UpdatesPill";
import { useConversationTodosOfHosts } from "renderer/hooks/host-service/useHostConversationTodos";
import { useActiveOrganizationId } from "renderer/hooks/useActiveOrganizationId";
import { useCloudWorkspaces } from "renderer/hooks/useCloudWorkspaces";
import { useV2UserPreferences } from "renderer/hooks/useV2UserPreferences";
import { useHotkeyDisplay } from "renderer/hotkeys";
import { authClient } from "renderer/lib/auth-client";
import { OrganizationDropdown } from "renderer/routes/_authenticated/_dashboard/components/TopBar/components/OrganizationDropdown";
import { useListedHosts } from "renderer/routes/_authenticated/_dashboard/hooks/useListedHosts";
import { SettingsNavPanel } from "renderer/routes/_authenticated/_dashboard/settings/components/SettingsNavPanel";
import {
	EMPTY_CLOUD_SIDEBAR,
	useCloudSidebarStore,
} from "renderer/routes/_authenticated/_dashboard/stores/cloudSidebarStore";
import { isInCloudSidebar } from "renderer/routes/_authenticated/_dashboard/utils/buildCloudSidebar";
import { useDashboardSidebarState } from "renderer/routes/_authenticated/hooks/useDashboardSidebarState";
import { useHostWorkspaces } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { useLocalHostService } from "renderer/routes/_authenticated/providers/LocalHostServiceProvider";
import { useReleaseNotesCardStore } from "renderer/stores/release-notes-card";
import { useSidebarHostSelectionStore } from "renderer/stores/sidebar-host-selection";
import { useSidebarPreference } from "renderer/stores/sidebar-preferences";
import { useSidebarSectionsCollapseStore } from "renderer/stores/sidebar-sections-collapse";
import { useV2NotificationStore } from "renderer/stores/v2-notifications";
import {
	useWorkspaceFocus,
	useWorkspaceFocusStore,
} from "renderer/stores/workspace-focus";
import { useWorkspaceLabelFilterStore } from "renderer/stores/workspace-label-filter";
import { DashboardSidebarActiveWorkspaceSwitcher } from "./components/DashboardSidebarActiveWorkspaceSwitcher";
import { DashboardSidebarBulkActions } from "./components/DashboardSidebarBulkActions";
import { DashboardSidebarBulkDeleteMount } from "./components/DashboardSidebarBulkDeleteMount";
import { DashboardSidebarCloudSection } from "./components/DashboardSidebarCloudSection";
import { DashboardSidebarGithubNotice } from "./components/DashboardSidebarGithubNotice";
import { DashboardSidebarHeader } from "./components/DashboardSidebarHeader";
import { DashboardSidebarHiddenProjects } from "./components/DashboardSidebarHiddenProjects";
import { DashboardSidebarHostSwitcher } from "./components/DashboardSidebarHostSwitcher";
import { DashboardSidebarHoverCardOverlay } from "./components/DashboardSidebarHoverCardOverlay";
import { DashboardSidebarNeedsYouRow } from "./components/DashboardSidebarNeedsYouRow";
import { DashboardSidebarPinnedSection } from "./components/DashboardSidebarPinnedSection";
import { DashboardSidebarProjectSection } from "./components/DashboardSidebarProjectSection";
import { DashboardSidebarRecentWorkspaceSwitcher } from "./components/DashboardSidebarRecentWorkspaceSwitcher";
import { DashboardSidebarSectionRenameProvider } from "./components/DashboardSidebarSectionRenameContext";
import { DashboardSidebarSessionsSection } from "./components/DashboardSidebarSessionsSection";
import { DashboardSidebarWorkspacesHeader } from "./components/DashboardSidebarWorkspacesHeader";
import { useGettingStartedCard } from "./components/GettingStartedCard";
import { useV2SetupScriptCard } from "./components/V2SetupScriptCard";
import {
	hasAllLabels,
	useLabelsByHost,
	type WorkspaceLabel,
	WorkspaceLabelFilterBar,
	workspaceLabels,
} from "./components/WorkspaceLabels";
import {
	getBlockedDragProps,
	useBlockedDragNotice,
} from "./hooks/useBlockedDragNotice";
import { useDashboardSidebarData } from "./hooks/useDashboardSidebarData";
import { useDashboardSidebarShortcuts } from "./hooks/useDashboardSidebarShortcuts";
import { useMigrateLegacySidebarFolders } from "./hooks/useMigrateLegacySidebarFolders";
import {
	NewDashboardSidebarContext,
	useNewDashboardSidebarEnabled,
} from "./hooks/useNewDashboardSidebarEnabled";
import { useDashboardSidebarDnd } from "./hooks/useSidebarDnd";
import { DashboardSidebarDndProvider } from "./providers/DashboardSidebarDndProvider";
import { DashboardSidebarHoverProvider } from "./providers/DashboardSidebarHoverProvider";
import { DashboardSidebarSelectionProvider } from "./providers/DashboardSidebarSelectionProvider";
import {
	DashboardSidebarWorkspaceStatusProvider,
	type SidebarStatusWorkspaceRef,
} from "./providers/DashboardSidebarWorkspaceStatusProvider";
import type {
	DashboardSidebarProject,
	DashboardSidebarWorkspace,
} from "./types";
import { buildWorkspaceSwitcherOptions } from "./utils/buildWorkspaceSwitcherOptions";
import { filterDashboardSidebarProjects } from "./utils/filterDashboardSidebarProjects";
import {
	filterDashboardSidebarProjectsByHost,
	filterDashboardSidebarProjectsByMachine,
	matchesHostFilter,
} from "./utils/filterDashboardSidebarProjectsByHost";
import { filterDashboardSidebarProjectsByWorkspace } from "./utils/filterDashboardSidebarProjectsByWorkspace";
import { getProjectChildrenWorkspaces } from "./utils/projectChildren";
import { sortDashboardSidebarProjects } from "./utils/sortDashboardSidebarProjects";

interface DashboardSidebarProps {
	isCollapsed?: boolean;
}

interface SortableProjectWrapperProps {
	project: DashboardSidebarProject;
	isCollapsed: boolean;
	isDragDisabled: boolean;
	workspaceShortcutLabels: Map<string, string>;
	onWorkspaceHover: (workspaceId: string) => void | Promise<void>;
	onToggleCollapse: (projectId: string) => void;
}

const SortableProjectWrapper = memo(function SortableProjectWrapper({
	project,
	isCollapsed,
	isDragDisabled,
	workspaceShortcutLabels,
	onWorkspaceHover,
	onToggleCollapse,
}: SortableProjectWrapperProps) {
	const { activeType } = useDashboardSidebarDnd();
	const {
		attributes,
		listeners,
		setNodeRef,
		transform,
		transition,
		isDragging,
	} = useSortable({ id: project.id, disabled: isDragDisabled });
	const isDraggingProject = activeType === "project";

	// useSortable re-renders this wrapper on every pointer move of any drag in
	// the sidebar's DndContext; the project section subtree is expensive, so
	// keep it referentially stable while only the wrapper transform changes.
	const section = useMemo(
		() => (
			<DashboardSidebarProjectSection
				project={project}
				isSidebarCollapsed={isCollapsed}
				isDraggingProject={isDraggingProject}
				workspaceShortcutLabels={workspaceShortcutLabels}
				onWorkspaceHover={onWorkspaceHover}
				onToggleCollapse={onToggleCollapse}
				dragHandleListeners={listeners}
				dragHandleAttributes={attributes}
			/>
		),
		[
			project,
			isCollapsed,
			isDraggingProject,
			workspaceShortcutLabels,
			onWorkspaceHover,
			onToggleCollapse,
			listeners,
			attributes,
		],
	);

	return (
		<div
			ref={setNodeRef}
			style={{
				transform: CSS.Translate.toString(transform),
				transition,
				opacity: isDragging ? 0.5 : undefined,
			}}
			{...getBlockedDragProps(isDragDisabled)}
		>
			{section}
		</div>
	);
});

export function DashboardSidebar({
	isCollapsed = false,
}: DashboardSidebarProps) {
	const { t } = useLingui();
	const sidebarContrast = useSidebarPreference("contrast");
	const inlineCloudWorkspaces = useNewDashboardSidebarEnabled();
	const {
		groups,
		hiddenProjects,
		pinnedWorkspaces,
		sessionWorkspaces,
		sessionChildren,
		githubStatus,
		refreshWorkspacePullRequest,
		toggleProjectCollapsed,
	} = useDashboardSidebarData({ inlineCloudWorkspaces });
	const {
		deleteSection,
		reorderProjects,
		renameSection,
		setProjectHidden,
		toggleSectionCollapsed,
	} = useDashboardSidebarState();
	const showHiddenProject = useCallback(
		(projectId: string) => setProjectHidden(projectId, false),
		[setProjectHidden],
	);
	// Converts legacy uuid-keyed folders to tag-backed folders in the
	// background; retries whenever the workspace cache changes.
	useMigrateLegacySidebarFolders();
	const navigate = useNavigate();
	const matchRoute = useMatchRoute();
	const settingsHotkey = useHotkeyDisplay("OPEN_SETTINGS").text;
	const isSettingsOpen = !!matchRoute({ to: "/settings", fuzzy: true });
	const { activeHostUrl, machineId: localMachineId } = useLocalHostService();
	const v2RouteMatch = matchRoute({ to: "/v2-workspace/$workspaceId" });
	const activeV2WorkspaceId = v2RouteMatch ? v2RouteMatch.workspaceId : null;
	const workspacesListCollapsed = useSidebarSectionsCollapseStore(
		(s) => s.collapsed.workspaces,
	);
	const {
		preferences,
		setSidebarProjectSortMode,
		setSidebarProjectHostFilter,
	} = useV2UserPreferences();
	const sortMode = preferences.sidebarProjectSortMode;
	// Only meaningful once cloud rows sit inside projects; with them in their
	// own section a stored "cloud" filter would empty every project. The icon
	// rail has no control for it either, so it rests there too.
	const hostFilter =
		inlineCloudWorkspaces && !isCollapsed
			? preferences.sidebarProjectHostFilter
			: "all";
	const storedMachineId = useSidebarHostSelectionStore(
		(state) => state.machineId,
	);
	const selectHost = useSidebarHostSelectionStore((state) => state.select);
	const { hosts: listedHosts } = useListedHosts();
	// The switcher shows only with two hosts or more and not in the icon rail;
	// a host it can't show, or one no longer listed, must not hide rows.
	const selectedHost =
		!isCollapsed && listedHosts.length > 1
			? (listedHosts.find((host) => host.machineId === storedMachineId) ?? null)
			: null;
	const selectedMachineId = selectedHost?.machineId ?? null;
	const selectedHostName = selectedHost?.name ?? "";
	const matchesSelectedHost = useCallback(
		(workspace: Pick<DashboardSidebarWorkspace, "hostId">) =>
			selectedMachineId === null || workspace.hostId === selectedMachineId,
		[selectedMachineId],
	);
	const [projectFilterQuery, setProjectFilterQuery] = useState("");
	// The icon rail hides the Projects header (and its filter input); a
	// filter left active there would invisibly hide projects.
	useEffect(() => {
		if (isCollapsed) setProjectFilterQuery("");
	}, [isCollapsed]);

	// Local project order — syncs from groups, updated on drag end
	const [projectOrder, setProjectOrder] = useState(() =>
		groups.map((p) => p.id),
	);
	useEffect(() => {
		setProjectOrder(groups.map((p) => p.id));
	}, [groups]);

	const orderedGroups = useMemo(() => {
		const byId = new Map(groups.map((g) => [g.id, g]));
		return projectOrder
			.map((id) => byId.get(id))
			.filter((g): g is DashboardSidebarProject => g != null);
	}, [groups, projectOrder]);

	// Sort, then filter, as derived views: `orderedGroups` and the persisted
	// tabOrder stay untouched, so Manual restores the drag order exactly.
	const sortedGroups = useMemo(
		() =>
			sortMode === "manual"
				? orderedGroups
				: sortDashboardSidebarProjects(orderedGroups, sortMode),
		[sortMode, orderedGroups],
	);
	const hostFilteredGroups = useMemo(
		() =>
			filterDashboardSidebarProjectsByMachine(
				filterDashboardSidebarProjectsByHost(sortedGroups, hostFilter),
				selectedMachineId,
				localMachineId,
			),
		[sortedGroups, hostFilter, selectedMachineId, localMachineId],
	);
	const selectedLabels = useWorkspaceLabelFilterStore(
		(state) => state.selected,
	);
	const clearLabelFilter = useWorkspaceLabelFilterStore((state) => state.clear);
	const labelsByHost = useLabelsByHost(
		useMemo(
			() =>
				[
					...groups.flatMap((group) =>
						getProjectChildrenWorkspaces(group.children),
					),
					...pinnedWorkspaces,
					...sessionWorkspaces,
				].map((workspace) => workspace.hostId),
			[groups, pinnedWorkspaces, sessionWorkspaces],
		),
		// The workspace switchers show labels in the icon rail too.
		true,
	);
	const filterLabels = useMemo(() => {
		const byName = new Map<string, WorkspaceLabel>();
		for (const state of labelsByHost.values()) {
			for (const label of state.labels) {
				const key = label.name.toLowerCase();
				if (!byName.has(key)) byName.set(key, label);
			}
		}
		return [...byName.values()];
	}, [labelsByHost]);
	// Only labels some host still has, so a deleted label can't hide everything.
	const activeLabels = useMemo(
		() =>
			isCollapsed
				? []
				: selectedLabels.filter((name) =>
						filterLabels.some(
							(label) => label.name.toLowerCase() === name.toLowerCase(),
						),
					),
		[isCollapsed, selectedLabels, filterLabels],
	);
	const { focused: focusedIds, filterOn: focusFilterSetting } =
		useWorkspaceFocus();
	const setFocusOnly = useWorkspaceFocusStore((state) => state.setFocusOnly);
	// Same rule as the labels: the icon rail has no control to undo it.
	const focusFilterOn = focusFilterSetting && !isCollapsed;
	const keepFiltered = useCallback(
		(workspace: DashboardSidebarWorkspace) =>
			(activeLabels.length === 0 ||
				hasAllLabels(
					workspaceLabels(labelsByHost.get(workspace.hostId), workspace.id),
					activeLabels,
				)) &&
			(!focusFilterOn || focusedIds.has(workspace.id)),
		[labelsByHost, activeLabels, focusFilterOn, focusedIds],
	);
	const labelOrFocusFilterOn = activeLabels.length > 0 || focusFilterOn;
	const displayedPinnedWorkspaces = useMemo(
		() =>
			pinnedWorkspaces.filter(
				(workspace) =>
					(hostFilter === "all" || matchesHostFilter(workspace, hostFilter)) &&
					matchesSelectedHost(workspace) &&
					keepFiltered(workspace),
			),
		[pinnedWorkspaces, hostFilter, matchesSelectedHost, keepFiltered],
	);
	const displayedSessionWorkspaces = useMemo(
		() =>
			sessionWorkspaces.filter(
				(workspace) =>
					(hostFilter === "all" || matchesHostFilter(workspace, hostFilter)) &&
					matchesSelectedHost(workspace) &&
					keepFiltered(workspace),
			),
		[sessionWorkspaces, hostFilter, matchesSelectedHost, keepFiltered],
	);
	const displayedGroups = useMemo(() => {
		const labelFiltered = !labelOrFocusFilterOn
			? hostFilteredGroups
			: filterDashboardSidebarProjectsByWorkspace(
					hostFilteredGroups,
					keepFiltered,
				);
		return filterDashboardSidebarProjects(labelFiltered, projectFilterQuery);
	}, [
		hostFilteredGroups,
		projectFilterQuery,
		labelOrFocusFilterOn,
		keepFiltered,
	]);
	// Pinned and session rows sit above the projects; when the label or host
	// filter keeps some of them, an empty-state line below would contradict them.
	const filterMatchesShownAbove =
		(labelOrFocusFilterOn || selectedMachineId !== null) &&
		displayedPinnedWorkspaces.length + displayedSessionWorkspaces.length > 0;
	const displayedProjectIds = useMemo(
		() => displayedGroups.map((project) => project.id),
		[displayedGroups],
	);
	const trimmedFilterQuery = projectFilterQuery.trim();
	const isFilterActive =
		trimmedFilterQuery !== "" ||
		hostFilter !== "all" ||
		selectedMachineId !== null ||
		labelOrFocusFilterOn;
	// The sort modes only reorder rows inside a project, so the project list
	// is still the manual order and stays draggable; only a filter, which
	// hides projects outright, makes a project drop unsafe to commit.
	const isProjectDragDisabled = isFilterActive;
	const isChildDragDisabled = sortMode !== "manual" || isFilterActive;
	useBlockedDragNotice({
		reason: isFilterActive ? "filter" : sortMode !== "manual" ? "sort" : null,
		onSwitchToManualOrder: () => setSidebarProjectSortMode("manual"),
		onClearFilter: () => {
			setProjectFilterQuery("");
			setSidebarProjectHostFilter("all");
			selectHost(null);
			clearLabelFilter();
			setFocusOnly(false);
		},
	});

	// Sorted but unfiltered, so ⌘1–⌘9 targets stay put while typing a query.
	// The filtered view expands matches through derived objects, so a jump
	// must not toggle the persisted collapse state while it is active.
	const workspaceShortcutLabels = useDashboardSidebarShortcuts(
		sortedGroups,
		sessionWorkspaces,
		sessionChildren,
		{ revealCollapsed: !isFilterActive, pinnedWorkspaces },
	);
	// Scoped to what the filter actually shows — select-all and range-select
	// must not reach rows the filter is hiding.
	const selectableWorkspaceIds = useMemo(() => {
		const ids = new Set<string>();
		const addWorkspace = (workspace: DashboardSidebarWorkspace) => {
			if (
				workspace.type === "worktree" &&
				workspace.pendingTransaction?.type !== "insert"
			) {
				ids.add(workspace.id);
			}
		};
		for (const project of displayedGroups) {
			for (const child of project.children) {
				if (child.type === "workspace") {
					addWorkspace(child.workspace);
					continue;
				}
				// Members of collapsed groups are hidden and unclickable; keeping
				// them selected would leave invisible rows armed for bulk actions
				// (including Delete), so collapsing prunes them from the selection.
				if (child.section.isCollapsed) continue;
				for (const workspace of child.section.workspaces) {
					addWorkspace(workspace);
				}
			}
		}
		return ids;
	}, [displayedGroups]);

	// Every workspace the sidebar can render (pinned, sessions, project rows) —
	// the status provider fans out bindings queries and event subscriptions for
	// these once, instead of per row. Deliberately unfiltered so subscriptions
	// don't churn per keystroke.
	const { workspaces: cloudWorkspaces, isFresh: isCloudListFresh } =
		useCloudWorkspaces();
	const pruneWorkspaceSeen = useV2NotificationStore(
		(state) => state.pruneWorkspaceSeen,
	);
	useEffect(() => {
		if (!cloudWorkspaces || !isCloudListFresh) return;
		const live = new Set(cloudWorkspaces.map((cloud) => cloud.id));
		for (const id of Object.keys(
			useV2NotificationStore.getState().workspaceSeenAt,
		)) {
			if (!live.has(id)) pruneWorkspaceSeen(id);
		}
	}, [cloudWorkspaces, isCloudListFresh, pruneWorkspaceSeen]);

	const statusWorkspaces = useMemo<SidebarStatusWorkspaceRef[]>(() => {
		const byId = new Map<string, SidebarStatusWorkspaceRef>();
		for (const workspace of pinnedWorkspaces) {
			byId.set(workspace.id, { id: workspace.id, hostId: workspace.hostId });
		}
		for (const workspace of sessionWorkspaces) {
			byId.set(workspace.id, { id: workspace.id, hostId: workspace.hostId });
		}
		for (const project of orderedGroups) {
			for (const workspace of getProjectChildrenWorkspaces(project.children)) {
				byId.set(workspace.id, { id: workspace.id, hostId: workspace.hostId });
			}
		}
		for (const cloud of cloudWorkspaces ?? []) {
			byId.set(cloud.id, {
				id: cloud.id,
				hostId: cloud.id,
				reportedStatus: cloud.agentStatus ?? null,
				reportedAt: cloud.agentStatusAt?.getTime() ?? null,
			});
		}
		return [...byId.values()];
	}, [pinnedWorkspaces, sessionWorkspaces, orderedGroups, cloudWorkspaces]);

	const { data: session } = authClient.useSession();
	const userId = session?.user?.id ?? null;
	const organizationId = useActiveOrganizationId();
	const cloudSidebarEntries = useCloudSidebarStore((state) =>
		organizationId
			? (state.byOrganization[organizationId] ?? EMPTY_CLOUD_SIDEBAR).entries
			: EMPTY_CLOUD_SIDEBAR.entries,
	);
	const { cache: hostCache } = useHostWorkspaces();
	const todoHostUrls = useMemo(() => {
		const urls: string[] = [];
		for (const { hostId } of statusWorkspaces) {
			if (hostCache.isSandboxHost(hostId)) continue;
			const url = hostCache.resolveHostUrl(hostId);
			if (url) urls.push(url);
		}
		return urls;
	}, [statusWorkspaces, hostCache]);
	const switcherTodos = useConversationTodosOfHosts(todoHostUrls);
	const switcherWorkspaces = useMemo(
		() =>
			buildWorkspaceSwitcherOptions({
				pinnedWorkspaces,
				sessionChildren,
				projects: sortedGroups,
				cloudWorkspaces: (cloudWorkspaces ?? []).filter((cloud) =>
					isInCloudSidebar(cloud, cloudSidebarEntries[cloud.id], userId),
				),
				labelsByHost,
				todos: switcherTodos,
			}),
		[
			pinnedWorkspaces,
			sessionChildren,
			sortedGroups,
			cloudWorkspaces,
			userId,
			cloudSidebarEntries,
			labelsByHost,
			switcherTodos,
		],
	);

	const activeV2Project = useMemo(() => {
		if (!activeV2WorkspaceId) return null;
		// A pinned active workspace renders outside its project group, so
		// resolve its project by id instead.
		const pinned = pinnedWorkspaces.find(
			(workspace) => workspace.id === activeV2WorkspaceId,
		);
		if (pinned) {
			return groups.find((project) => project.id === pinned.projectId) ?? null;
		}
		for (const project of groups) {
			for (const child of project.children) {
				if (
					child.type === "workspace" &&
					child.workspace.id === activeV2WorkspaceId
				) {
					return project;
				}
				if (child.type === "section") {
					for (const ws of child.section.workspaces) {
						if (ws.id === activeV2WorkspaceId) return project;
					}
				}
			}
		}
		return null;
	}, [groups, pinnedWorkspaces, activeV2WorkspaceId]);

	// Ordered by priority for the single card slot below — blocking first,
	// then actionable, then nags.
	const paymentFailedCard = usePaymentFailedCard({ surface: "v2" });
	const setupScriptCard = useV2SetupScriptCard({
		hostUrl: activeHostUrl,
		projectId: activeV2Project?.id ?? null,
		projectName: activeV2Project?.name ?? null,
	});
	const gettingStartedCard = useGettingStartedCard();
	const releaseNotesCard = useReleaseNotesCard();
	const isPreviewingReleaseNotes = useReleaseNotesCardStore(
		(s) => s.isPreviewing,
	);
	const starNagCard = useStarNagCard({ isCollapsed });
	const hiringCard = useHiringCard({ surface: "v2" });

	const handleReorderProjects = useCallback(
		(reordered: string[]) => {
			setProjectOrder(reordered);
			reorderProjects(reordered);
		},
		[reorderProjects],
	);

	return (
		<DashboardSidebarSelectionProvider
			availableWorkspaceIds={selectableWorkspaceIds}
			activeWorkspaceId={activeV2WorkspaceId}
		>
			<DashboardSidebarBulkDeleteMount />
			<DashboardSidebarSectionRenameProvider>
				<DashboardSidebarHoverProvider>
					<DashboardSidebarWorkspaceStatusProvider
						workspaces={statusWorkspaces}
						activeWorkspaceId={activeV2WorkspaceId}
					>
						<DashboardSidebarActiveWorkspaceSwitcher
							workspaces={switcherWorkspaces}
							activeWorkspaceId={activeV2WorkspaceId}
						/>
						<DashboardSidebarRecentWorkspaceSwitcher
							workspaces={switcherWorkspaces}
							activeWorkspaceId={activeV2WorkspaceId}
						/>
						{/* Port data comes from the single DashboardSidebarPortsProvider in the
						    dashboard layout, which wraps this sidebar. */}
						<NewDashboardSidebarContext.Provider value={inlineCloudWorkspaces}>
							<DashboardSidebarHoverCardOverlay>
								<DashboardSidebarDndProvider
									projects={displayedGroups}
									pinnedWorkspaces={pinnedWorkspaces}
									sessionChildren={sessionChildren}
									isSidebarCollapsed={isCollapsed}
									workspaceShortcutLabels={workspaceShortcutLabels}
									onReorderProjects={handleReorderProjects}
									isProjectDragDisabled={isProjectDragDisabled}
									isChildDragDisabled={isChildDragDisabled}
								>
									<div
										data-sb-contrast={sidebarContrast}
										className="flex h-full flex-col border-r border-border bg-sidebar dark:bg-muted/35"
									>
										<DashboardSidebarHeader
											isCollapsed={isCollapsed}
											chromeOnly={isSettingsOpen}
										/>

										{!isSettingsOpen && !isCollapsed && (
											<DashboardSidebarHostSwitcher
												workspaces={statusWorkspaces}
												selectedMachineId={selectedMachineId}
												onSelect={selectHost}
											/>
										)}

										{isSettingsOpen ? (
											<SettingsNavPanel />
										) : (
											<OverflowFadeContainer
												fadeEdges={["top", "bottom"]}
												className="flex-1 overflow-y-auto hide-scrollbar"
											>
												<DashboardSidebarGithubNotice
													status={githubStatus}
													isCollapsed={isCollapsed}
												/>
												{!isCollapsed && (
													<DashboardSidebarNeedsYouRow
														workspaces={statusWorkspaces}
													/>
												)}
												{(isCollapsed || !workspacesListCollapsed) && (
													<DashboardSidebarPinnedSection
														pinnedWorkspaces={displayedPinnedWorkspaces}
														isCollapsed={isCollapsed}
														onWorkspaceHover={refreshWorkspacePullRequest}
													/>
												)}
												{!inlineCloudWorkspaces && (
													<DashboardSidebarCloudSection
														isCollapsed={isCollapsed}
														onWorkspaceHover={refreshWorkspacePullRequest}
													/>
												)}
												<DashboardSidebarSessionsSection
													sessionWorkspaces={displayedSessionWorkspaces}
													isCollapsed={isCollapsed}
													workspaceShortcutLabels={workspaceShortcutLabels}
													onWorkspaceHover={refreshWorkspacePullRequest}
													onDeleteSection={deleteSection}
													onRenameSection={renameSection}
													onToggleSectionCollapse={toggleSectionCollapsed}
												/>
												{!isCollapsed && (
													<div className="mt-3 first:mt-0">
														<DashboardSidebarBulkActions
															projects={orderedGroups}
														>
															<DashboardSidebarWorkspacesHeader
																sortMode={sortMode}
																onSortModeChange={setSidebarProjectSortMode}
																hostFilter={
																	inlineCloudWorkspaces ? hostFilter : null
																}
																onHostFilterChange={setSidebarProjectHostFilter}
																filterQuery={projectFilterQuery}
																onFilterQueryChange={setProjectFilterQuery}
															/>
														</DashboardSidebarBulkActions>
														<WorkspaceLabelFilterBar labels={filterLabels} />
													</div>
												)}
												{(isCollapsed || !workspacesListCollapsed) && (
													<SortableContext
														items={displayedProjectIds}
														strategy={verticalListSortingStrategy}
													>
														{displayedGroups.map((project) => (
															<SortableProjectWrapper
																key={project.id}
																project={project}
																isCollapsed={isCollapsed}
																isDragDisabled={isProjectDragDisabled}
																workspaceShortcutLabels={
																	workspaceShortcutLabels
																}
																onWorkspaceHover={refreshWorkspacePullRequest}
																onToggleCollapse={toggleProjectCollapsed}
															/>
														))}
													</SortableContext>
												)}
												{!isCollapsed && !workspacesListCollapsed && (
													<DashboardSidebarHiddenProjects
														projects={hiddenProjects}
														onShow={showHiddenProject}
													/>
												)}
												{!isCollapsed &&
													isFilterActive &&
													displayedGroups.length === 0 &&
													!filterMatchesShownAbove && (
														<div className="select-text cursor-text px-4 py-2 text-xs text-muted-foreground">
															{trimmedFilterQuery !== ""
																? t({
																		message: `No projects match "${trimmedFilterQuery}"`,
																	})
																: activeLabels.length > 0
																	? t({
																			message: "No workspace has these labels",
																		})
																	: focusFilterOn
																		? t({
																				message: "No workspace in focus here",
																			})
																		: selectedHost
																			? t({
																					message: `No workspaces on ${selectedHostName}`,
																				})
																			: hostFilter === "cloud"
																				? t({ message: "No cloud workspaces" })
																				: t({ message: "No local workspaces" })}
														</div>
													)}
											</OverflowFadeContainer>
										)}
										{!isSettingsOpen && (
											<SidebarCardSlot
												isCollapsed={isCollapsed}
												entries={[
													isPreviewingReleaseNotes ? releaseNotesCard : null,
													paymentFailedCard,
													setupScriptCard,
													gettingStartedCard,
													releaseNotesCard,
													starNagCard,
													hiringCard,
												]}
											/>
										)}
										<div
											className={cn(
												isCollapsed
													? "flex flex-col items-center gap-2 py-2"
													: "flex items-center gap-1 p-2",
											)}
										>
											{isCollapsed ? (
												<OrganizationDropdown variant="collapsed" />
											) : (
												<div className="min-w-0 flex-1">
													<OrganizationDropdown variant="expanded" />
												</div>
											)}

											<UpdatesPill isCollapsed={isCollapsed} />
											<Tooltip delayDuration={300}>
												<TooltipTrigger asChild>
													<button
														type="button"
														aria-label={t({
															message: "Settings",
														})}
														onClick={() =>
															navigate({ to: "/settings/account" })
														}
														className={cn(
															"flex size-8 shrink-0 items-center justify-center rounded-md transition-colors",
															isSettingsOpen
																? "bg-fill-selected text-muted-foreground"
																: "text-muted-foreground hover:bg-fill-hover",
														)}
													>
														<HiOutlineCog6Tooth className="size-3.5" />
													</button>
												</TooltipTrigger>
												<TooltipContent side={isCollapsed ? "right" : "top"}>
													{settingsHotkey !== "Unassigned"
														? t({
																message: `Settings (${settingsHotkey})`,
															})
														: t({
																message: "Settings",
															})}
												</TooltipContent>
											</Tooltip>
										</div>
									</div>
								</DashboardSidebarDndProvider>
							</DashboardSidebarHoverCardOverlay>
						</NewDashboardSidebarContext.Provider>
					</DashboardSidebarWorkspaceStatusProvider>
				</DashboardSidebarHoverProvider>
			</DashboardSidebarSectionRenameProvider>
		</DashboardSidebarSelectionProvider>
	);
}
