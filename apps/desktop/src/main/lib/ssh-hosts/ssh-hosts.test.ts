import { afterEach, describe, expect, test } from "bun:test";
import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import {
	createServer as createHttpServer,
	type Server as HttpServer,
} from "node:http";
import { type AddressInfo, connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SshHosts, type SshHostsDeps } from "./ssh-hosts";
import { isSafeSshTarget, pickManifest } from "./ssh-tunnel";

const cleanups: Array<() => void> = [];
afterEach(() => {
	for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

function portOf(server: { address(): unknown }): number {
	return (server.address() as AddressInfo).port;
}

/** Stands in for ssh: a child process handle over an in-process forward. */
const openFakeTunnel: SshHostsDeps["openTunnel"] = ({
	localPort,
	remotePort,
}) => {
	const child = Object.assign(new EventEmitter(), {
		exitCode: null as number | null,
		kill: () => {
			if (child.exitCode !== null) return true;
			child.exitCode = 0;
			server.close();
			child.emit("exit");
			return true;
		},
	});
	const server = createServer((socket) => {
		const remote = connect(remotePort, "127.0.0.1");
		socket.on("error", () => remote.destroy());
		remote.on("error", () => socket.destroy());
		socket.pipe(remote).pipe(socket);
	}).listen(localPort, "127.0.0.1");
	return child as unknown as ChildProcess;
};

async function setup({ hostId = "mac-b" } = {}) {
	const dir = mkdtempSync(join(tmpdir(), "ssh-hosts-"));
	cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
	const host: HttpServer = createHttpServer((req, res) => {
		const ok = req.headers.authorization === "Bearer s3cret";
		res.writeHead(ok ? 200 : 401, { "content-type": "application/json" });
		res.end(
			JSON.stringify({
				result: { data: { json: { hostId, hostName: "MacBook" } } },
			}),
		);
	});
	await new Promise<void>((resolve) => host.listen(0, "127.0.0.1", resolve));
	cleanups.push(() => host.close());
	const tunnels: ChildProcess[] = [];
	const deps: SshHostsDeps = {
		filePath: join(dir, "state", "ssh-hosts.json"),
		localHostId: () => "mac-a",
		env: async () => ({}),
		readRemoteManifest: async () => ({
			endpoint: `http://127.0.0.1:${portOf(host)}`,
			authToken: "s3cret",
			startedAt: 1,
			organizationId: "org",
		}),
		openTunnel: (options) => {
			const tunnel = openFakeTunnel(options);
			tunnels.push(tunnel);
			return tunnel;
		},
		retryMs: 10,
		checkMs: 10,
	};
	const create = () => {
		const hosts = new SshHosts(deps);
		cleanups.push(() => hosts.stop());
		return hosts;
	};
	return { create, deps, tunnels };
}

async function until(condition: () => boolean): Promise<void> {
	const deadline = Date.now() + 3_000;
	while (!condition()) {
		if (Date.now() > deadline) throw new Error("Timed out");
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
}

describe("SshHosts", () => {
	test("reaches the host through the tunnel and never saves its secret", async () => {
		const { create, deps } = await setup();
		const hosts = create();
		await hosts.add("me@mac-b");
		const [host] = hosts.list();
		expect(host).toMatchObject({
			machineId: "mac-b",
			name: "MacBook",
			state: "online",
			secret: "s3cret",
		});
		const response = await fetch(`${host?.url}/trpc/host.info`, {
			headers: { Authorization: "Bearer s3cret" },
		});
		expect(response.status).toBe(200);
		expect(readFileSync(deps.filePath, "utf8")).not.toContain("s3cret");
	});

	test("reopens a dropped tunnel on the same URL", async () => {
		const { create, tunnels } = await setup();
		const hosts = create();
		await hosts.add("me@mac-b");
		const url = hosts.list()[0]?.url;
		tunnels[0]?.kill();
		await until(
			() => tunnels.length > 1 && hosts.list()[0]?.state === "online",
		);
		expect(hosts.list()[0]?.url).toBe(url as string);
	});

	test("lists a saved host as offline, with the reason, after a restart", async () => {
		const { create, deps } = await setup();
		const first = create();
		await first.add("me@mac-b");
		first.stop();
		deps.readRemoteManifest = async () => {
			throw new Error("Connection refused");
		};
		const second = create();
		await second.start();
		await until(() => second.list()[0]?.state === "offline");
		expect(second.list()[0]).toMatchObject({
			machineId: "mac-b",
			error: "Connection refused",
		});
	});

	test("refuses this device and doesn't keep it", async () => {
		const { create } = await setup({ hostId: "mac-a" });
		const hosts = create();
		await expect(hosts.add("me@localhost")).rejects.toThrow("is this device");
		expect(hosts.list()).toEqual([]);
	});

	test("forgets a removed host", async () => {
		const { create } = await setup();
		const hosts = create();
		await hosts.add("me@mac-b");
		hosts.remove("me@mac-b");
		const next = create();
		await next.start();
		expect(next.list()).toEqual([]);
	});
});

test("isSafeSshTarget refuses options and extra arguments", () => {
	expect(isSafeSshTarget("me@100.85.15.85")).toBe(true);
	expect(isSafeSshTarget("ssh://me@mac:2222")).toBe(true);
	expect(isSafeSshTarget("-oProxyCommand=evil")).toBe(false);
	expect(isSafeSshTarget("mac evil")).toBe(false);
});

test("pickManifest takes the latest start and skips noise", () => {
	const line = (startedAt: number) =>
		JSON.stringify({
			endpoint: `http://127.0.0.1:${startedAt}`,
			authToken: "t",
			startedAt,
			organizationId: "org",
		});
	expect(
		pickManifest(`motd\n${line(1)}\n${line(3)}\nnull\n${line(2)}\n`)?.startedAt,
	).toBe(3);
	expect(pickManifest("")).toBeNull();
});
