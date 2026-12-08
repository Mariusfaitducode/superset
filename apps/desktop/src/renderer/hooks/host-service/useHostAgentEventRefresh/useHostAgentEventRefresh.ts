import { type QueryKey, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { getHostEventBus } from "renderer/lib/host-event-bus";

/**
 * A working agent sends an event on every tool call. Events closer than
 * this make one refetch, not one each.
 */
export const AGENT_EVENT_COALESCE_MS = 150;

const AGENT_EVENTS = [
	"agent:lifecycle",
	"agent:bindings-changed",
	"terminal:lifecycle",
] as const;

/**
 * Refetches a host-wide query as soon as any agent or terminal of that host
 * changes, in every workspace. Use it in place of a short poll.
 */
export function useHostAgentEventRefresh({
	hostUrls,
	queryKeyFor,
	enabled = true,
}: {
	hostUrls: readonly string[];
	queryKeyFor: (hostUrl: string) => QueryKey;
	enabled?: boolean;
}): void {
	const queryClient = useQueryClient();
	const keyFor = useRef(queryKeyFor);
	keyFor.current = queryKeyFor;
	const hostsKey = [...hostUrls].sort().join("\n");

	useEffect(() => {
		if (!enabled || !hostsKey) return;
		const cleanups: Array<() => void> = [];
		for (const hostUrl of hostsKey.split("\n")) {
			const bus = getHostEventBus(hostUrl);
			cleanups.push(bus.retain());
			let timer: ReturnType<typeof setTimeout> | null = null;
			const refresh = () => {
				if (timer) return;
				timer = setTimeout(() => {
					timer = null;
					// Restart a read already under way: it began before this event.
					void queryClient.invalidateQueries({
						queryKey: keyFor.current(hostUrl),
					});
				}, AGENT_EVENT_COALESCE_MS);
			};
			for (const type of AGENT_EVENTS) {
				cleanups.push(bus.on(type, "*", refresh));
			}
			cleanups.push(() => {
				if (timer) clearTimeout(timer);
			});
		}
		return () => {
			for (const cleanup of cleanups) cleanup();
		};
	}, [enabled, hostsKey, queryClient]);
}
