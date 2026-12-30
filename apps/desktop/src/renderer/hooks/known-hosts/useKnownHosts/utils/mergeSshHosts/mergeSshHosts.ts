interface RosterHost {
	machineId: string;
	name: string;
	organizationId: string;
	version: string | null;
	platform: string | null;
	installSource: string | null;
}

/** The roster, plus the organization's SSH hosts the cloud doesn't know. */
export function mergeSshHosts<Row extends RosterHost>(
	roster: readonly Row[],
	sshHosts: ReadonlyArray<
		Pick<RosterHost, "machineId" | "name" | "organizationId">
	>,
	organizationId: string | null,
): Array<(Row | RosterHost) & { isRegistered: boolean }> {
	const registered = new Set(roster.map((host) => host.machineId));
	return [
		...roster.map((host) => ({ ...host, isRegistered: true })),
		...sshHosts
			.filter(
				(host) =>
					host.organizationId === organizationId &&
					!registered.has(host.machineId),
			)
			.map((host) => ({
				machineId: host.machineId,
				name: host.name,
				organizationId: host.organizationId,
				version: null,
				platform: null,
				installSource: null,
				isRegistered: false,
			})),
	];
}
