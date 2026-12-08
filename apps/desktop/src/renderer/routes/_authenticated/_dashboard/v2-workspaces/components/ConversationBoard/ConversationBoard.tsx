import { Trans } from "@lingui/react/macro";
import { i18n } from "@superset/i18n";
import { useMemo } from "react";
import { WorkStateIcon } from "renderer/components/WorkState";
import { useNow } from "renderer/hooks/useNow";
import type { WorkState } from "renderer/lib/agent-state";
import type { AccessibleV2Workspace } from "renderer/routes/_authenticated/_dashboard/v2-workspaces/hooks/useAccessibleV2Workspaces";
import { ConversationBoardCard } from "./components/ConversationBoardCard";
import { useConversationBoard } from "./hooks/useConversationBoard";
import {
	CONVERSATION_COLUMN_LABELS,
	type ConversationCard,
	type ConversationColumn,
	countConversationCards,
	groupConversationCards,
} from "./utils/buildConversationCards";

const COLUMN_ICON_STATE: Record<ConversationColumn, WorkState> = {
	waiting: "waiting",
	working: "working",
	todo: "todos",
	done: "done",
};

/**
 * The kanban by conversation: one card per live agent conversation, in
 * columns by what it needs from the user. Within a column, the ones the
 * user wrote to today come first.
 */
export function ConversationBoard({
	workspaces,
	isReady: workspacesReady,
}: {
	workspaces: AccessibleV2Workspace[];
	isReady: boolean;
}) {
	const { cards, isReady, hostUrlById } = useConversationBoard(workspaces);
	const now = useNow(60_000).getTime();
	const groups = useMemo(() => groupConversationCards(cards), [cards]);
	const counts = useMemo(() => countConversationCards(cards), [cards]);

	if (cards.length === 0) {
		// Cache-first rule: only a settled source may claim emptiness.
		if (!workspacesReady || !isReady) return null;
		return (
			<div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
				<Trans>No agent conversation is open in these workspaces.</Trans>
			</div>
		);
	}

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="flex items-center gap-4 px-6 pt-3 text-xs text-muted-foreground">
				<span>
					<Trans>
						<span className="font-medium text-foreground tabular-nums">
							{counts.active}
						</span>{" "}
						open
					</Trans>
				</span>
				<span>
					<Trans>
						<span className="font-medium text-foreground tabular-nums">
							{counts.talkedToday}
						</span>{" "}
						talked to today
					</Trans>
				</span>
				<span>
					<Trans>
						<span className="font-medium text-foreground tabular-nums">
							{counts.waiting}
						</span>{" "}
						waiting on you
					</Trans>
				</span>
				<span>
					<Trans>
						<span className="font-medium text-foreground tabular-nums">
							{counts.working}
						</span>{" "}
						working
					</Trans>
				</span>
			</div>
			<div className="flex-1 overflow-x-auto overflow-y-hidden">
				<div className="flex h-full min-w-max gap-3 px-6 py-3">
					{groups.map((group) => (
						<div
							key={group.column}
							className="flex w-[300px] min-w-[300px] shrink-0 flex-col rounded-lg bg-muted/30"
						>
							<div className="flex items-center gap-2 px-3 pt-2.5 pb-2">
								<WorkStateIcon
									state={COLUMN_ICON_STATE[group.column]}
									className="size-3.5"
								/>
								<span className="truncate text-[13px] font-medium">
									{i18n._(CONVERSATION_COLUMN_LABELS[group.column])}
								</span>
								<span className="text-xs tabular-nums text-muted-foreground">
									{group.today.length + group.earlier.length}
								</span>
							</div>
							<div className="flex min-h-[60px] flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
								{group.today.length > 0 ? (
									<div className="flex items-center gap-2 px-1 text-[10px] font-semibold uppercase tracking-wider text-primary/80">
										<Trans>Today</Trans>
										<span className="h-px flex-1 bg-primary/30" />
									</div>
								) : null}
								<CardList
									cards={group.today}
									hostUrlById={hostUrlById}
									now={now}
								/>
								{group.earlier.length > 0 ? (
									<>
										{group.today.length > 0 ? (
											<div className="mt-1 flex items-center gap-2 px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
												<Trans>Not yet today</Trans>
												<span className="h-px flex-1 bg-border/60" />
											</div>
										) : null}
										<CardList
											cards={group.earlier}
											hostUrlById={hostUrlById}
											now={now}
										/>
									</>
								) : null}
							</div>
						</div>
					))}
				</div>
			</div>
		</div>
	);
}

function CardList({
	cards,
	hostUrlById,
	now,
}: {
	cards: ConversationCard[];
	hostUrlById: ReadonlyMap<string, string>;
	now: number;
}) {
	return cards.map((card) => (
		<ConversationBoardCard
			key={card.terminalId}
			card={card}
			hostUrl={hostUrlById.get(card.hostId) ?? null}
			now={now}
		/>
	));
}
