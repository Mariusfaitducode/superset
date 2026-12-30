import { buildHostRoutingKey } from "@superset/shared/host-routing";
import { setHostServiceSecret } from "./host-service-auth";

/** `machineId → loopback URL` of the hosts reached over SSH. */
let sshUrls = new Map<string, string>();

export function setSshHostUrls(
	hosts: ReadonlyArray<{
		machineId: string;
		url: string;
		secret: string | null;
	}>,
): void {
	sshUrls = new Map(hosts.map((host) => [host.machineId, host.url]));
	for (const { url, secret } of hosts) {
		if (secret) setHostServiceSecret(url, secret);
	}
}

/** Where to reach another machine: its SSH tunnel if it has one, else the relay. */
export function remoteHostUrl(
	relayUrl: string,
	organizationId: string,
	machineId: string,
): string {
	return (
		sshUrls.get(machineId) ??
		`${relayUrl}/hosts/${buildHostRoutingKey(organizationId, machineId)}`
	);
}
