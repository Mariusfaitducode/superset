import { expect, test } from "bun:test";
import { mergeSshHosts } from "./mergeSshHosts";

const roster = [
	{
		machineId: "tower",
		name: "Tour",
		organizationId: "org",
		version: "1.39.0",
		platform: "linux",
		installSource: "cli",
	},
];

test("adds the SSH hosts of this organization the roster lacks", () => {
	const hosts = mergeSshHosts(
		roster,
		[
			{ machineId: "mac", name: "MacBook", organizationId: "org" },
			{ machineId: "tower", name: "tower-ssh", organizationId: "org" },
			{ machineId: "other", name: "Other", organizationId: "org-2" },
		],
		"org",
	);
	expect(hosts.map(({ name, isRegistered }) => [name, isRegistered])).toEqual([
		["Tour", true],
		["MacBook", false],
	]);
});
