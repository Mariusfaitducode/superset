import { Trans, useLingui } from "@lingui/react/macro";
import { formatCompactRelativeTime } from "@superset/i18n/format";
import { Button } from "@superset/ui/button";
import { Input } from "@superset/ui/input";
import { useMemo } from "react";
import { LuExternalLink, LuX } from "react-icons/lu";
import {
	useWorkStateLabels,
	WorkStateIcon,
} from "renderer/components/WorkState";
import { useProjectStatusLabels } from "renderer/routes/_authenticated/_dashboard/office/hooks/useProjectStatusLabels";
import { useMyPullRequestsStore } from "renderer/routes/_authenticated/_dashboard/pull-requests/stores/myPullRequestsStore";
import {
	isProjectStatus,
	OTHER_PROJECT_ID,
} from "renderer/routes/_authenticated/_dashboard/pull-requests/utils/pullRequestProjects";
import type { ConversationCard } from "renderer/routes/_authenticated/_dashboard/v2-workspaces/components/ConversationBoard/utils/buildConversationCards";
import type {
	FocusGraph,
	GraphNode,
	GraphNodeKind,
} from "../../utils/buildFocusGraph";

const KIND_ORDER: GraphNodeKind[] = [
	"subject",
	"workspace",
	"conversation",
	"pullRequest",
	"ticket",
];

/** The selected node: what it is, why it matters, and what it links to. */
export function FocusGraphPanel({
	node,
	graph,
	card,
	now,
	deadlineLabel,
	onOpen,
	onSelect,
	onClose,
}: {
	node: GraphNode;
	graph: FocusGraph;
	card: ConversationCard | null;
	now: number;
	deadlineLabel: (daysLeft: number) => string;
	onOpen: (node: GraphNode) => void;
	onSelect: (id: string) => void;
	onClose: () => void;
}) {
	const { t } = useLingui();
	const words = useWorkStateLabels();
	const statusLabels = useProjectStatusLabels();
	const setDeadline = useMyPullRequestsStore(
		(state) => state.setProjectDeadline,
	);
	const deadline = useMyPullRequestsStore(
		(state) =>
			state.projects.find((project) => project.id === node.subjectId)
				?.deadline ?? null,
	);

	const kindLabel: Record<GraphNodeKind, string> = {
		subject: t`Subject`,
		workspace: t`Workspace`,
		conversation: t`Conversation`,
		pullRequest: t`Pull request`,
		ticket: t`Ticket`,
	};

	const linked = useMemo(() => {
		const byId = new Map(graph.nodes.map((other) => [other.id, other]));
		const ids = new Set<string>();
		for (const edge of graph.edges) {
			if (edge.source === node.id) ids.add(edge.target);
			if (edge.target === node.id) ids.add(edge.source);
		}
		return [...ids]
			.map((id) => byId.get(id))
			.filter((other): other is GraphNode => other !== undefined)
			.sort(
				(a, b) =>
					KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
					b.urgency - a.urgency,
			);
	}, [graph, node.id]);

	const openText =
		node.kind === "conversation"
			? t`Open conversation`
			: node.kind === "workspace"
				? t`Open workspace`
				: node.kind === "pullRequest"
					? t`Open on GitHub`
					: node.url
						? t`Open page`
						: null;

	return (
		<aside className="flex w-80 shrink-0 flex-col border-l border-border">
			<div className="flex items-start gap-2 px-4 pt-3">
				<div className="min-w-0 flex-1">
					<div className="text-[11px] uppercase tracking-wider text-muted-foreground">
						{kindLabel[node.kind]}
					</div>
					<h2 className="mt-0.5 text-sm font-medium leading-snug">
						{node.label}
					</h2>
				</div>
				<Button
					variant="ghost"
					size="icon"
					className="size-6"
					onClick={onClose}
					aria-label={t`Close`}
				>
					<LuX className="size-3.5" />
				</Button>
			</div>

			<div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-[13px]">
				{node.kind === "conversation" && node.state ? (
					<div className="space-y-1">
						<div className="flex items-center gap-1.5">
							<WorkStateIcon state={node.state} className="size-3.5" />
							<span>{words.label[node.state]}</span>
							{node.since ? (
								<span className="text-xs text-muted-foreground">
									· {formatCompactRelativeTime(Math.min(node.since, now), now)}
								</span>
							) : null}
						</div>
						{node.why ? (
							<p className="text-muted-foreground">{node.why}</p>
						) : null}
						{card?.topTodo ? (
							<p className="text-xs text-muted-foreground">☐ {card.topTodo}</p>
						) : null}
						<p className="text-xs text-muted-foreground">
							{card?.lastPromptAt ? (
								<Trans>
									Your last message:{" "}
									{formatCompactRelativeTime(
										Math.min(card.lastPromptAt, now),
										now,
									)}
								</Trans>
							) : (
								<Trans>No message from you</Trans>
							)}
						</p>
					</div>
				) : null}

				{node.kind === "subject" ? (
					<div className="space-y-2">
						<p className="text-muted-foreground">
							{node.status && isProjectStatus(node.status)
								? statusLabels[node.status]
								: statusLabels.none}
							{node.daysLeft != null
								? ` · ${deadlineLabel(node.daysLeft)}`
								: ""}
						</p>
						{node.subjectId && node.subjectId !== OTHER_PROJECT_ID ? (
							<div className="space-y-1">
								<label
									htmlFor="graph-deadline"
									className="text-xs text-muted-foreground"
								>
									<Trans>Deadline</Trans>
								</label>
								<div className="flex gap-1.5">
									<Input
										id="graph-deadline"
										type="date"
										className="h-7 text-xs"
										value={deadline ?? ""}
										onChange={(event) =>
											setDeadline(
												node.subjectId as string,
												event.target.value || null,
											)
										}
									/>
									{deadline ? (
										<Button
											variant="ghost"
											size="sm"
											className="h-7 text-xs"
											onClick={() =>
												setDeadline(node.subjectId as string, null)
											}
										>
											<Trans>Clear</Trans>
										</Button>
									) : null}
								</div>
							</div>
						) : null}
					</div>
				) : null}

				{node.kind === "workspace" && (node.labels?.length ?? 0) > 0 ? (
					<p className="text-xs text-muted-foreground">
						{node.labels?.join(" · ")}
					</p>
				) : null}

				{node.kind === "pullRequest" ? (
					<p className="text-muted-foreground">
						{node.waitingOnViewer ? (
							<Trans>Waiting on you</Trans>
						) : (
							<Trans>Waiting on others</Trans>
						)}
					</p>
				) : null}

				{openText ? (
					<Button
						size="sm"
						variant="secondary"
						className="h-7 gap-1.5 text-xs"
						onClick={() => onOpen(node)}
					>
						{openText}
						{node.kind === "pullRequest" || node.kind === "ticket" ? (
							<LuExternalLink className="size-3" />
						) : null}
					</Button>
				) : null}

				{linked.length > 0 ? (
					<div>
						<div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
							<Trans>Linked</Trans>
						</div>
						{linked.map((other) => (
							<button
								key={other.id}
								type="button"
								onClick={() => onSelect(other.id)}
								className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left hover:bg-accent/50"
							>
								{other.kind === "conversation" && other.state ? (
									<WorkStateIcon
										state={other.state}
										className="size-3 shrink-0"
									/>
								) : (
									<span className="w-16 shrink-0 truncate text-[10px] uppercase text-muted-foreground">
										{kindLabel[other.kind]}
									</span>
								)}
								<span className="truncate text-xs">{other.label}</span>
							</button>
						))}
					</div>
				) : null}
			</div>
		</aside>
	);
}
