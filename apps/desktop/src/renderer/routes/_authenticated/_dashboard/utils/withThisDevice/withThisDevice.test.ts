import { describe, expect, test } from "bun:test";
import { withThisDevice } from "./withThisDevice";

const hosts = [
	{ machineId: "tower", name: "Tour", isOnline: true, isRegistered: true },
	{ machineId: "pro", name: "Pro", isOnline: false, isRegistered: true },
];
const input = { hosts, fallbackName: "This device", settled: true };

describe("withThisDevice", () => {
	test("adds this device when the roster doesn't have it", () => {
		const listed = withThisDevice({ ...input, localMachineId: "perso" });
		expect(listed).toHaveLength(3);
		expect(listed[0]).toEqual({
			machineId: "perso",
			name: "This device",
			isOnline: true,
			isRegistered: false,
		});
	});

	test("keeps a registered device once, online without the relay", () => {
		const listed = withThisDevice({ ...input, localMachineId: "pro" });
		expect(listed.map((host) => host.machineId)).toEqual(["tower", "pro"]);
		expect(listed[1]).toEqual({
			machineId: "pro",
			name: "Pro",
			isOnline: true,
			isRegistered: true,
		});
	});

	test("leaves another machine offline", () => {
		const listed = withThisDevice({ ...input, localMachineId: "tower" });
		expect(listed[1]?.isOnline).toBe(false);
	});

	test("adds nothing before the roster or this device's id is known", () => {
		expect(
			withThisDevice({ ...input, localMachineId: "perso", settled: false }),
		).toHaveLength(2);
		expect(withThisDevice({ ...input, localMachineId: null })).toHaveLength(2);
	});
});
