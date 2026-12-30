export interface ListedHost {
	machineId: string;
	name: string;
	isOnline: boolean;
	/** False for this device while it is missing from the cloud roster. */
	isRegistered: boolean;
}

/**
 * The roster as seen from this device. A machine joins the roster only once
 * remote access is on, and roster presence means "reachable through the
 * relay". The app reaches its own host directly, so this device is always
 * listed and online.
 */
export function withThisDevice({
	hosts,
	localMachineId,
	fallbackName,
	settled,
}: {
	hosts: ReadonlyArray<{ machineId: string; name: string; isOnline: boolean }>;
	localMachineId: string | null;
	/** Names this device while the roster has no name for it. */
	fallbackName: string;
	/** False until the roster is known: this device may still be in it. */
	settled: boolean;
}): ListedHost[] {
	const listed = hosts.map(
		({ machineId, name, isOnline }): ListedHost => ({
			machineId,
			name,
			isOnline: isOnline || machineId === localMachineId,
			isRegistered: true,
		}),
	);
	if (
		!settled ||
		!localMachineId ||
		listed.some((host) => host.machineId === localMachineId)
	) {
		return listed;
	}
	return [
		{
			machineId: localMachineId,
			name: fallbackName,
			isOnline: true,
			isRegistered: false,
		},
		...listed,
	];
}
