import { Trans, useLingui } from "@lingui/react/macro";
import { formatCompactRelativeTime } from "@superset/i18n/format";
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuLabel,
	ContextMenuSeparator,
	ContextMenuTrigger,
} from "@superset/ui/context-menu";
import { cn } from "@superset/ui/utils";
import { useNavigate } from "@tanstack/react-router";
import { memo } from "react";
import { LuMessageSquare, LuUsers } from "react-icons/lu";
import {
	useWorkStateLabels,
	WorkStateIcon,
} from "renderer/components/WorkState";
import { useConversationMarkActions } from "renderer/hooks/host-service/useHostConversationMarks";
import {
	PINNABLE_WORK_STATES,
	workStateColorVar,
} from "renderer/lib/agent-state";
import { navigateToV2Workspace } from "renderer/routes/_authenticated/_dashboard/utils/workspace-navigation";
import { V2WorkspaceProjectIcon } from "renderer/routes/_authenticated/_dashboard/v2-workspaces/components/V2WorkspaceProjectIcon";
import type { ConversationCard } from "../../utils/buildConversationCards";

const PILL_CLASS =
	"inline-flex h-5 shrink-0 items-center gap-1 rounded-md border border-border/60 bg-background/40 px-1.5 text-[11px] tabular-nums leading-none text-muted-foreground";

/** Memoized: a host event re-renders the board, not every unchanged card. */
export const ConversationBoardCard = memo(function ConversationBoardCard({
	card,
	hostUrl,
	now,
}: {
	card: ConversationCard;
	hostUrl: string | null;
	now: number;
}) {
	const { t } = useLingui();
	const words = useWorkStateLabels();
	const navigate = useNavigate();
	const marks = useConversationMarkActions(hostUrl);
	const color = workStateColorVar(card.work);

	const open = () => {
		void navigateToV2Workspace(card.workspaceId, navigate, {
			search: {
				terminalId: card.terminalId,
				focusRequestId: crypto.randomUUID(),
			},
		});
	};

	const why = card.openReport?.summary ?? words.cause[card.work.cause];
	const since = formatCompactRelativeTime(Math.min(card.since, now), now);
	const lastPrompt =
		card.lastPromptAt !== null
			? formatCompactRelativeTime(Math.min(card.lastPromptAt, now), now)
			: null;

	return (
		<ContextMenu>
			<ContextMenuTrigger asChild>
				<button
					type="button"
					onClick={open}
					className={cn(
						"group/card w-full rounded-lg border border-border/50 bg-card px-3 py-2.5 text-left shadow-xs transition-colors",
						"cursor-pointer hover:border-border hover:bg-accent/30",
						!card.talkedToday && "opacity-75 hover:opacity-100",
					)}
					style={{ borderLeft: `3px solid ${color}` }}
				>
					<div className="mb-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
						<V2WorkspaceProjectIcon
							projectName={card.projectName ?? t`Session`}
							iconUrl={card.projectIconUrl}
							size="sm"
							className="size-3.5 rounded-sm text-[8px]"
						/>
						<span className="min-w-0 truncate">
							{card.projectName ? `${card.projectName} · ` : ""}
							{card.workspaceName}
						</span>
						<span className="ml-auto shrink-0 tabular-nums">{since}</span>
					</div>

					<div className="flex items-start gap-1.5">
						<WorkStateIcon
							state={card.work.state}
							cause={card.work.cause}
							className="mt-0.5 size-3.5 shrink-0"
						/>
						<span className="line-clamp-2 text-[13px] font-medium leading-snug">
							{card.title}
						</span>
					</div>

					<p
						className="mt-1 line-clamp-2 text-[12px] leading-snug text-muted-foreground"
						title={why}
					>
						{why}
					</p>
					{card.topTodo && card.work.state !== "waiting" ? (
						<p className="mt-0.5 truncate text-[11px] text-muted-foreground/80">
							☐ {card.topTodo}
							{card.openTodos > 1 ? ` (+${card.openTodos - 1})` : ""}
						</p>
					) : null}

					<div className="mt-2 flex flex-wrap items-center gap-1">
						<span
							className={cn(
								PILL_CLASS,
								card.talkedToday && "border-primary/40 text-foreground",
							)}
							title={t`Your last message to this conversation`}
						>
							<LuMessageSquare className="size-3" />
							{lastPrompt ?? <Trans>No message from you</Trans>}
						</span>
						{card.liveChildren > 0 ? (
							<span className={PILL_CLASS} title={t`Subagents still running`}>
								<LuUsers className="size-3" />
								{card.liveChildren}
							</span>
						) : null}
						{card.contextShare !== null ? (
							<span
								className={cn(
									PILL_CLASS,
									card.contextShare >= 0.8 && "text-amber-500",
								)}
								title={t`Context window used`}
							>
								{Math.round(card.contextShare * 100)}%
							</span>
						) : null}
						{card.work.mark ? (
							<span className={PILL_CLASS}>{words.cause.pinned}</span>
						) : null}
					</div>
				</button>
			</ContextMenuTrigger>
			<ContextMenuContent className="w-56">
				<ContextMenuItem onSelect={open}>
					<Trans>Open conversation</Trans>
				</ContextMenuItem>
				<ContextMenuSeparator />
				<ContextMenuLabel className="text-[11px] text-muted-foreground">
					<Trans>Set state</Trans>
				</ContextMenuLabel>
				{PINNABLE_WORK_STATES.map((state) => (
					<ContextMenuItem
						key={state}
						disabled={!hostUrl}
						onSelect={() => {
							void marks.set(card.workspaceId, card.terminalId, state);
						}}
					>
						<WorkStateIcon state={state} className="size-3.5" />
						{words.label[state]}
					</ContextMenuItem>
				))}
				{card.work.mark ? (
					<ContextMenuItem
						onSelect={() => {
							void marks.clear(card.terminalId);
						}}
					>
						<Trans>Back to automatic</Trans>
					</ContextMenuItem>
				) : null}
			</ContextMenuContent>
		</ContextMenu>
	);
});
