import { useLingui } from "@lingui/react/macro";
import { useMemo } from "react";
import { useWorkStateLabels } from "renderer/components/WorkState";
import { useNow } from "renderer/hooks/useNow";
import {
	useLabelsByHost,
	workspaceLabels,
} from "renderer/routes/_authenticated/_dashboard/components/DashboardSidebar/components/WorkspaceLabels";
import { useCachedMyPullRequests } from "renderer/routes/_authenticated/_dashboard/hooks/useCachedMyPullRequests";
import { useOfficeProjectsStore } from "renderer/routes/_authenticated/_dashboard/office/stores/office-projects";
import {
	assignWorkspaceProject,
	indexPullRequestsByBranch,
	workspacePullRequests,
} from "renderer/routes/_authenticated/_dashboard/office/utils/officeProjects";
import { useMyPullRequestsStore } from "renderer/routes/_authenticated/_dashboard/pull-requests/stores/myPullRequestsStore";
import { describeMyPullRequest } from "renderer/routes/_authenticated/_dashboard/pull-requests/utils/describeMyPullRequest";
import { branchKey } from "renderer/routes/_authenticated/_dashboard/pull-requests/utils/matchPullRequestWorkspace";
import { myPullRequestKey } from "renderer/routes/_authenticated/_dashboard/pull-requests/utils/prioritizeMyPullRequests";
import {
	assignPullRequestProject,
	OTHER_PROJECT_ID,
} from "renderer/routes/_authenticated/_dashboard/pull-requests/utils/pullRequestProjects";
import { useConversationBoard } from "renderer/routes/_authenticated/_dashboard/v2-workspaces/components/ConversationBoard/hooks/useConversationBoard";
import {
	type ConversationCard,
	startOfLocalDay,
} from "renderer/routes/_authenticated/_dashboard/v2-workspaces/components/ConversationBoard/utils/buildConversationCards";
import { useHostWorkspaces } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { getV2WorkspaceDisplayName } from "renderer/utils/getV2WorkspaceDisplayName";
import {
	buildFocusGraph,
	type FocusGraph,
	type FocusItem,
	type GraphPullRequestInput,
	type GraphWorkspaceInput,
	rankFocusItems,
} from "../../utils/buildFocusGraph";

export interface FocusGraphData {
	graph: FocusGraph;
	focus: FocusItem[];
	cards: ReadonlyMap<string, ConversationCard>;
	hostUrlById: ReadonlyMap<string, string>;
	isReady: boolean;
}

/**
 * Everything the graph shows, from the sources the other views already read:
 * the host's workspaces and labels, the conversation board, the PR page's
 * projects (subjects) and the user's open PRs with their ticket links.
 */
export function useFocusGraphData({
	showIdle,
}: {
	showIdle: boolean;
}): FocusGraphData {
	const { t } = useLingui();
	const words = useWorkStateLabels();
	const { workspaces: hostWorkspaces } = useHostWorkspaces();
	const workspaces = useMemo(
		() => hostWorkspaces.filter((workspace) => workspace.archivedAt == null),
		[hostWorkspaces],
	);
	const board = useConversationBoard(workspaces);
	const hostIds = useMemo(
		() => workspaces.map((workspace) => workspace.hostId),
		[workspaces],
	);
	const labelsByHost = useLabelsByHost(hostIds, true);
	const projects = useMyPullRequestsStore((state) => state.projects);
	const pullRequestMoves = useMyPullRequestsStore(
		(state) => state.projectMoves,
	);
	const manualProjects = useOfficeProjectsStore(
		(state) => state.workspaceProjects,
	);
	const pullRequests = useCachedMyPullRequests();
	const now = useNow(60_000).getTime();
	const otherName = t`No subject`;

	const graph = useMemo(() => {
		const pullRequestIndex = indexPullRequestsByBranch(pullRequests);
		const workspaceByBranch = new Map<string, string>();
		const graphWorkspaces: GraphWorkspaceInput[] = [];
		for (const workspace of workspaces) {
			const name = getV2WorkspaceDisplayName(workspace);
			const labels = workspaceLabels(
				labelsByHost.get(workspace.hostId),
				workspace.id,
			).map((label) => label.name);
			const { projectId } = assignWorkspaceProject({
				workspace: {
					id: workspace.id,
					name,
					branch: workspace.branch,
					projectId: workspace.projectId,
					labels,
				},
				pullRequests: workspacePullRequests(workspace, pullRequestIndex),
				projects,
				pullRequestMoves,
				manual: manualProjects,
			});
			graphWorkspaces.push({
				id: workspace.id,
				name,
				subjectId: projectId,
				labels,
			});
			if (workspace.projectId && workspace.branch) {
				workspaceByBranch.set(
					branchKey(workspace.projectId, workspace.branch),
					workspace.id,
				);
			}
		}

		const graphPullRequests: GraphPullRequestInput[] = pullRequests.map(
			(pr) => {
				const head = pr.details?.headRefName;
				return {
					key: myPullRequestKey(pr),
					title: pr.title,
					number: pr.prNumber,
					url: pr.url,
					subjectId: assignPullRequestProject(pr, projects, pullRequestMoves),
					workspaceId: head
						? (workspaceByBranch.get(branchKey(pr.projectId, head)) ?? null)
						: null,
					waitingOnViewer: describeMyPullRequest(pr).waitingOnViewer,
					tickets: pr.ticketLinks ?? [],
				};
			},
		);

		return buildFocusGraph({
			subjects: projects.map((project) => ({
				id: project.id,
				name: project.name,
				status: project.status ?? null,
				notionUrl: project.notionUrl ?? null,
				deadline: project.deadline ?? null,
			})),
			otherSubject: { id: OTHER_PROJECT_ID, name: otherName },
			workspaces: graphWorkspaces,
			conversations: board.cards.map((card) => ({
				terminalId: card.terminalId,
				workspaceId: card.workspaceId,
				title: card.title,
				state: card.work.state,
				column: card.column,
				since: card.since,
				talkedToday: card.talkedToday,
				why: card.openReport?.summary ?? words.cause[card.work.cause],
			})),
			pullRequests: graphPullRequests,
			showIdle,
			now,
			startOfToday: startOfLocalDay(now),
		});
	}, [
		workspaces,
		labelsByHost,
		projects,
		pullRequestMoves,
		manualProjects,
		pullRequests,
		board.cards,
		words,
		otherName,
		showIdle,
		now,
	]);

	const focus = useMemo(() => rankFocusItems(graph), [graph]);
	const cards = useMemo(
		() => new Map(board.cards.map((card) => [card.terminalId, card])),
		[board.cards],
	);
	return {
		graph,
		focus,
		cards,
		hostUrlById: board.hostUrlById,
		isReady: board.isReady,
	};
}
