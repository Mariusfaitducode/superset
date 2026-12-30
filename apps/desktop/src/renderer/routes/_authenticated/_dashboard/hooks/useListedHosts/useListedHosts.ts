import { useLingui } from "@lingui/react/macro";
import { useMemo } from "react";
import { useKnownHosts } from "renderer/hooks/known-hosts/useKnownHosts";
import {
	type ListedHost,
	withThisDevice,
} from "renderer/routes/_authenticated/_dashboard/utils/withThisDevice";
import { useLocalHostService } from "renderer/routes/_authenticated/providers/LocalHostServiceProvider";

/** The hosts to show the user: the roster, and always this device. */
export function useListedHosts(): { hosts: ListedHost[]; settled: boolean } {
	const { t } = useLingui();
	const { hosts: knownHosts, settled } = useKnownHosts();
	const { machineId: localMachineId } = useLocalHostService();
	const fallbackName = t({ message: "This device" });
	const hosts = useMemo(
		() =>
			withThisDevice({
				hosts: knownHosts,
				localMachineId,
				fallbackName,
				settled,
			}),
		[knownHosts, localMachineId, fallbackName, settled],
	);
	return { hosts, settled };
}
