import { Trans, useLingui } from "@lingui/react/macro";
import { formatCompactRelativeTime } from "@superset/i18n/format";
import { Label } from "@superset/ui/label";
import { Switch } from "@superset/ui/switch";
import { cn } from "@superset/ui/utils";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useMemo, useState } from "react";
import { LuNetwork } from "react-icons/lu";
import { useNow } from "renderer/hooks/useNow";
import { electronTrpc } from "renderer/lib/electron-trpc";
import { PageHeader } from "renderer/routes/_authenticated/_dashboard/components/PageHeader";
import { navigateToV2Workspace } from "renderer/routes/_authenticated/_dashboard/utils/workspace-navigation";
import { useFocusGraphData } from "../../hooks/useFocusGraphData";
import type { FocusItem, GraphNode } from "../../utils/buildFocusGraph";
import { FocusGraphCanvas } from "../FocusGraphCanvas";
import { FocusGraphPanel } from "../FocusGraphPanel";

/**
 * The map of everything on the user's plate: subjects, their workspaces,
 * conversations, PRs and tickets, sized by how much they need the user now.
 * The list on the left says where to look first.
 */
export function FocusGraphView() {
	const { t } = useLingui();
	const navigate = useNavigate();
	const openUrl = electronTrpc.external.openUrl.useMutation();
	const [showIdle, setShowIdle] = useState(false);
	const { graph, focus, cards } = useFocusGraphData({ showIdle });
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [centerOn, setCenterOn] = useState<{ id: string } | null>(null);
	const now = useNow(60_000).getTime();

	const byId = useMemo(
		() => new Map(graph.nodes.map((node) => [node.id, node])),
		[graph],
	);
	const selected = selectedId ? (byId.get(selectedId) ?? null) : null;

	const deadlineLabel = useCallback(
		(daysLeft: number) => {
			if (daysLeft < 0) {
				const late = -daysLeft;
				return t`${late}d late`;
			}
			if (daysLeft === 0) return t`Due today`;
			return t`D-${daysLeft}`;
		},
		[t],
	);

	const open = useCallback(
		(node: GraphNode) => {
			if (node.kind === "conversation" && node.workspaceId) {
				void navigateToV2Workspace(node.workspaceId, navigate, {
					search: {
						terminalId: node.terminalId,
						focusRequestId: crypto.randomUUID(),
					},
				});
			} else if (node.kind === "workspace" && node.workspaceId) {
				void navigateToV2Workspace(node.workspaceId, navigate);
			} else if (node.url) {
				openUrl.mutate(node.url);
			}
		},
		[navigate, openUrl],
	);

	const select = useCallback((id: string | null, center = false) => {
		setSelectedId(id);
		if (id && center) setCenterOn({ id });
	}, []);

	const counts = useMemo(() => {
		let waiting = 0;
		let working = 0;
		let subjects = 0;
		for (const node of graph.nodes) {
			if (node.kind === "subject") subjects += 1;
			if (node.kind === "conversation" && node.state === "waiting")
				waiting += 1;
			if (node.kind === "conversation" && node.state === "working")
				working += 1;
		}
		return { waiting, working, subjects };
	}, [graph]);

	return (
		<div className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden">
			<PageHeader
				className="border-b border-border"
				contentClassName="gap-3"
				start={
					<>
						<LuNetwork className="size-4 text-muted-foreground" />
						<h1 className="text-sm font-medium">
							<Trans>Graph</Trans>
						</h1>
						<span className="text-xs text-muted-foreground tabular-nums">
							<Trans>
								{counts.subjects} subjects · {counts.waiting} waiting on you ·{" "}
								{counts.working} working
							</Trans>
						</span>
					</>
				}
				end={
					<div className="flex items-center gap-2">
						<Switch
							id="graph-show-idle"
							checked={showIdle}
							onCheckedChange={setShowIdle}
						/>
						<Label htmlFor="graph-show-idle" className="text-xs font-normal">
							<Trans>Idle workspaces</Trans>
						</Label>
					</div>
				}
			/>
			<div className="flex min-h-0 flex-1">
				<FocusList
					items={focus}
					selectedId={selectedId}
					now={now}
					deadlineLabel={deadlineLabel}
					onPick={(id) => select(id, true)}
				/>
				<div className="relative min-w-0 flex-1">
					<FocusGraphCanvas
						graph={graph}
						selectedId={selectedId}
						onSelect={(id) => select(id)}
						onOpen={open}
						centerOn={centerOn}
						deadlineLabel={deadlineLabel}
					/>
					<GraphLegend />
				</div>
				{selected ? (
					<FocusGraphPanel
						node={selected}
						graph={graph}
						card={
							selected.terminalId
								? (cards.get(selected.terminalId) ?? null)
								: null
						}
						now={now}
						deadlineLabel={deadlineLabel}
						onOpen={open}
						onSelect={(id) => select(id, true)}
						onClose={() => select(null)}
					/>
				) : null}
			</div>
		</div>
	);
}

function FocusList({
	items,
	selectedId,
	now,
	deadlineLabel,
	onPick,
}: {
	items: FocusItem[];
	selectedId: string | null;
	now: number;
	deadlineLabel: (daysLeft: number) => string;
	onPick: (id: string) => void;
}) {
	const { t } = useLingui();
	const reasonText = (item: FocusItem): string => {
		switch (item.reason) {
			case "waiting":
				return item.since
					? t`Waiting on you for ${formatCompactRelativeTime(Math.min(item.since, now), now)}`
					: t`Waiting on you`;
			case "deadline":
				return deadlineLabel(item.daysLeft ?? 0);
			case "pullRequest":
				return t`PR waiting on you`;
			case "priorityLabel":
				return (item.labels ?? []).join(" · ");
		}
	};
	return (
		<aside className="flex w-72 shrink-0 flex-col border-r border-border">
			<div className="px-4 pt-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
				<Trans>Focus now</Trans>
			</div>
			<div className="flex-1 overflow-y-auto px-2 pb-3">
				{items.length === 0 ? (
					<p className="px-2 text-xs text-muted-foreground">
						<Trans>
							Nothing waits on you: no conversation waiting, no deadline within
							two weeks, no PR on you.
						</Trans>
					</p>
				) : (
					items.map((item) => (
						<button
							key={item.nodeId}
							type="button"
							onClick={() => onPick(item.nodeId)}
							className={cn(
								"mb-1 w-full rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent/50",
								item.nodeId === selectedId && "bg-accent",
							)}
						>
							<div className="line-clamp-2 text-[13px] leading-snug">
								{item.label}
							</div>
							<div className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
								<span
									className={cn(
										"truncate",
										(item.reason === "waiting" ||
											(item.reason === "deadline" &&
												(item.daysLeft ?? 99) <= 2)) &&
											"text-amber-500",
									)}
								>
									{reasonText(item)}
								</span>
								{item.subject ? (
									<span className="truncate">· {item.subject}</span>
								) : null}
							</div>
						</button>
					))
				)}
			</div>
		</aside>
	);
}

function GraphLegend() {
	const dot = "inline-block size-2.5 rounded-full";
	return (
		<div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border/60 bg-background/80 px-2.5 py-1.5 text-[11px] text-muted-foreground backdrop-blur">
			<span className="flex items-center gap-1">
				<span className={cn(dot, "size-3.5 bg-[#eab308]")} />
				<Trans>Subject</Trans>
			</span>
			<span className="flex items-center gap-1">
				<span className={cn(dot, "border-2 border-muted-foreground")} />
				<Trans>Workspace</Trans>
			</span>
			<span className="flex items-center gap-1">
				<span
					className={dot}
					style={{ background: "var(--sb-state-needsYou)" }}
				/>
				<Trans>Conversation</Trans>
			</span>
			<span className="flex items-center gap-1">
				<span className="inline-block size-2.5 rounded-[3px] bg-muted-foreground" />
				<Trans>PR</Trans>
			</span>
			<span className="flex items-center gap-1">
				<span
					className="inline-block size-2.5 rotate-45"
					style={{ background: "var(--focus-mark)" }}
				/>
				<Trans>Ticket</Trans>
			</span>
			<span className="flex items-center gap-1">
				<span
					className={cn(
						dot,
						"ring-1 ring-foreground ring-offset-1 ring-offset-background bg-muted-foreground",
					)}
				/>
				<Trans>Talked to today</Trans>
			</span>
		</div>
	);
}
