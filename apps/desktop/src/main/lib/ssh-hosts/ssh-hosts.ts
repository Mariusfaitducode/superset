import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { getHostId } from "@superset/shared/host-info";
import { getProcessEnvWithShellPath } from "lib/trpc/routers/workspaces/utils/shell-env";
import {
	SUPERSET_HOME_DIR,
	SUPERSET_SENSITIVE_FILE_MODE,
} from "main/lib/app-environment";
import { z } from "zod";
import {
	findFreePort,
	isSafeSshTarget,
	openTunnel,
	readRemoteManifest,
} from "./ssh-tunnel";

const RETRY_MS = 10_000;
const CHECK_MS = 10_000;
const CHECK_TIMEOUT_MS = 5_000;
const OPEN_ATTEMPTS = 15;
const MAX_FAILED_CHECKS = 3;

const savedHostSchema = z.object({
	target: z.string().refine(isSafeSshTarget),
	/** Learned on the first connection, so an offline host is still listed. */
	machineId: z.string(),
	name: z.string(),
	organizationId: z.string(),
});
type SavedHost = z.infer<typeof savedHostSchema>;

export interface SshHost extends SavedHost {
	state: "connecting" | "online" | "offline";
	error: string | null;
	url: string;
	secret: string | null;
}

const hostInfoSchema = z.object({
	result: z.object({
		data: z.object({
			json: z.object({ hostId: z.string(), hostName: z.string() }),
		}),
	}),
});

export interface SshHostsDeps {
	filePath: string;
	localHostId: () => string;
	env: () => Promise<NodeJS.ProcessEnv>;
	readRemoteManifest: typeof readRemoteManifest;
	openTunnel: typeof openTunnel;
	retryMs: number;
	checkMs: number;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const messageOf = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

/** One remote host service, kept reachable on a stable loopback port. */
class SshLink {
	state: SshHost["state"] = "connecting";
	error: string | null = null;
	secret: string | null = null;
	saved: SavedHost | null;
	private child: ChildProcess | null = null;
	private closed = false;

	constructor(
		readonly target: string,
		readonly port: number,
		saved: SavedHost | null,
		private readonly deps: SshHostsDeps,
		private readonly onChange: () => void,
	) {
		this.saved = saved;
	}

	get url(): string {
		return `http://127.0.0.1:${this.port}`;
	}

	/** Reconnects until closed. */
	async keepOpen(): Promise<void> {
		while (!this.closed) {
			try {
				if (this.state !== "online") await this.connect();
				await this.watch();
			} catch (error) {
				this.fail(error);
			}
			if (!this.closed) await delay(this.deps.retryMs);
		}
	}

	/** Resolves to the id of the machine that answered. */
	async connect(): Promise<string> {
		this.update("connecting", this.error);
		const env = await this.deps.env();
		const manifest = await this.deps.readRemoteManifest(this.target, env);
		if (this.closed) throw new Error("Cancelled");
		const child = this.deps.openTunnel({
			target: this.target,
			localPort: this.port,
			remotePort: Number(new URL(manifest.endpoint).port),
			env,
		});
		this.child = child;
		let stderr = "";
		child.stderr?.on("data", (chunk) => {
			stderr = (stderr + chunk).slice(-2_000);
		});
		// An ssh that dies mid-write must not surface as an uncaught error.
		child.stdin?.on("error", () => {});
		const exited = new Promise<never>((_, reject) => {
			child.once("error", reject);
			child.once("exit", () =>
				reject(new Error(stderr.trim() || "The SSH connection closed")),
			);
		});
		exited.catch(() => {});
		const info = await Promise.race([
			this.waitForHost(manifest.authToken),
			exited,
		]);
		if (this.closed) throw new Error("Cancelled");
		if (info.hostId === this.deps.localHostId()) {
			throw new Error(`${this.target} is this device`);
		}
		this.saved = {
			target: this.target,
			machineId: info.hostId,
			name: info.hostName,
			organizationId: manifest.organizationId,
		};
		this.secret = manifest.authToken;
		this.update("online", null);
		return info.hostId;
	}

	fail(error: unknown): void {
		this.child?.kill();
		this.child = null;
		this.update("offline", messageOf(error));
	}

	close(): void {
		this.closed = true;
		this.child?.kill();
		this.child = null;
	}

	private update(state: SshHost["state"], error: string | null): void {
		if (this.closed || (this.state === state && this.error === error)) return;
		this.state = state;
		this.error = error;
		this.onChange();
	}

	/** Returns by throwing: the tunnel or the host behind it is gone. */
	private async watch(): Promise<void> {
		let failures = 0;
		while (!this.closed) {
			await delay(this.deps.checkMs);
			if (this.closed) return;
			if (!this.child || this.child.exitCode !== null) {
				throw new Error("The SSH connection closed");
			}
			try {
				await this.request("health.check", this.secret ?? "");
				failures = 0;
			} catch (error) {
				failures += 1;
				if (failures >= MAX_FAILED_CHECKS) throw error;
			}
		}
	}

	private async waitForHost(secret: string) {
		for (let attempt = 1; ; attempt++) {
			try {
				const body = await this.request("host.info", secret);
				return hostInfoSchema.parse(body).result.data.json;
			} catch (error) {
				if (attempt >= OPEN_ATTEMPTS || this.closed) {
					throw new Error(
						`Superset isn't answering on ${this.target}: ${messageOf(error)}`,
					);
				}
				await delay(1_000);
			}
		}
	}

	private async request(procedure: string, secret: string): Promise<unknown> {
		const response = await fetch(`${this.url}/trpc/${procedure}`, {
			headers: { Authorization: `Bearer ${secret}` },
			signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
		});
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		return response.json();
	}
}

/**
 * The machines this app reaches over the user's own SSH. Each one's host
 * service appears on a loopback port, so the app talks to it as it does to
 * its own.
 */
export class SshHosts extends EventEmitter {
	private readonly links = new Map<string, SshLink>();

	constructor(private readonly deps: SshHostsDeps) {
		super();
	}

	async start(): Promise<void> {
		for (const saved of this.read()) {
			if (this.links.has(saved.target)) continue;
			const link = await this.createLink(saved.target, saved);
			void link.keepOpen();
		}
		this.emit("changed");
	}

	list(): SshHost[] {
		return [...this.links.values()].flatMap((link) =>
			link.saved
				? [
						{
							...link.saved,
							state: link.state,
							error: link.error,
							url: link.url,
							secret: link.secret,
						},
					]
				: [],
		);
	}

	/** Saves the host only once it has answered. */
	async add(target: string): Promise<{ machineId: string }> {
		if (!isSafeSshTarget(target)) throw new Error("Invalid SSH destination");
		if (this.links.has(target)) throw new Error(`${target} is already listed`);
		const link = await this.createLink(target, null);
		let machineId: string;
		try {
			machineId = await link.connect();
			for (const other of this.links.values()) {
				if (other !== link && other.saved?.machineId === machineId) {
					throw new Error(`${target} is already listed as ${other.target}`);
				}
			}
		} catch (error) {
			link.close();
			this.links.delete(target);
			this.emit("changed");
			throw error;
		}
		this.write();
		void link.keepOpen();
		return { machineId };
	}

	remove(target: string): void {
		this.links.get(target)?.close();
		this.links.delete(target);
		this.write();
		this.emit("changed");
	}

	stop(): void {
		for (const link of this.links.values()) link.close();
		this.links.clear();
	}

	private async createLink(
		target: string,
		saved: SavedHost | null,
	): Promise<SshLink> {
		const port = await findFreePort();
		const link = new SshLink(target, port, saved, this.deps, () =>
			this.emit("changed"),
		);
		this.links.set(target, link);
		return link;
	}

	private read(): SavedHost[] {
		let raw: string;
		try {
			raw = readFileSync(this.deps.filePath, "utf8");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
			throw error;
		}
		return z.array(savedHostSchema).parse(JSON.parse(raw));
	}

	private write(): void {
		const hosts = [...this.links.values()].flatMap((link) => link.saved ?? []);
		mkdirSync(dirname(this.deps.filePath), { recursive: true });
		const temp = `${this.deps.filePath}.${process.pid}.tmp`;
		writeFileSync(temp, JSON.stringify(hosts, null, "\t"), {
			mode: SUPERSET_SENSITIVE_FILE_MODE,
		});
		renameSync(temp, this.deps.filePath);
	}
}

let instance: SshHosts | null = null;

export function getSshHosts(): SshHosts {
	instance ??= new SshHosts({
		filePath: join(SUPERSET_HOME_DIR, "state", "ssh-hosts.json"),
		localHostId: getHostId,
		env: () => getProcessEnvWithShellPath(),
		readRemoteManifest,
		openTunnel,
		retryMs: RETRY_MS,
		checkMs: CHECK_MS,
	});
	return instance;
}
