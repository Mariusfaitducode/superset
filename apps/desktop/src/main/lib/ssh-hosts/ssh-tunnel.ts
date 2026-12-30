import { type ChildProcess, execFile, spawn } from "node:child_process";
import { createServer } from "node:net";

export interface RemoteManifest {
	endpoint: string;
	authToken: string;
	startedAt: number;
	organizationId: string;
}

const SSH_OPTIONS = [
	// The app has no terminal to answer a prompt in: fail instead of hanging.
	"BatchMode=yes",
	"StrictHostKeyChecking=accept-new",
	"ConnectTimeout=10",
	"ServerAliveInterval=15",
	"ServerAliveCountMax=3",
	// A shared connection would outlive this process and keep the port.
	"ControlMaster=no",
	"ControlPath=none",
].flatMap((option) => ["-o", option]);

const READ_MANIFESTS =
	'for f in "$HOME"/.superset/host/*/manifest.json; do [ -f "$f" ] && cat "$f" && echo; done; true';

/** Rejects what ssh would read as an option or as several arguments. */
export function isSafeSshTarget(target: string): boolean {
	return /^[^\s-]\S*$/.test(target);
}

/** The most recently started host service among one manifest per line. */
export function pickManifest(output: string): RemoteManifest | null {
	let latest: RemoteManifest | null = null;
	for (const line of output.split("\n")) {
		let data: Partial<RemoteManifest> | null;
		try {
			data = JSON.parse(line);
		} catch {
			continue;
		}
		if (
			typeof data?.endpoint !== "string" ||
			typeof data.authToken !== "string" ||
			typeof data.startedAt !== "number" ||
			typeof data.organizationId !== "string"
		) {
			continue;
		}
		if (!latest || data.startedAt > latest.startedAt) {
			latest = data as RemoteManifest;
		}
	}
	return latest;
}

export function readRemoteManifest(
	target: string,
	env: NodeJS.ProcessEnv,
): Promise<RemoteManifest> {
	return new Promise((resolve, reject) => {
		execFile(
			"ssh",
			[...SSH_OPTIONS, "-T", "--", target, `sh -c '${READ_MANIFESTS}'`],
			{ env, timeout: 30_000 },
			(error, stdout, stderr) => {
				if (error) {
					reject(new Error(stderr.trim() || error.message));
					return;
				}
				const manifest = pickManifest(stdout);
				if (manifest) resolve(manifest);
				else reject(new Error(`Superset has never run on ${target}`));
			},
		);
	});
}

/**
 * Forwards `localPort` to the remote host service. The remote command is `cat`
 * on a pipe this process holds: when the app dies, even from a crash, the pipe
 * closes and ssh ends with it.
 */
export function openTunnel({
	target,
	localPort,
	remotePort,
	env,
}: {
	target: string;
	localPort: number;
	remotePort: number;
	env: NodeJS.ProcessEnv;
}): ChildProcess {
	return spawn(
		"ssh",
		[
			...SSH_OPTIONS,
			"-o",
			"ExitOnForwardFailure=yes",
			"-T",
			"-L",
			`127.0.0.1:${localPort}:127.0.0.1:${remotePort}`,
			"--",
			target,
			"cat",
		],
		{ env, stdio: ["pipe", "ignore", "pipe"] },
	);
}

export function findFreePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			server.close(() => {
				if (address && typeof address === "object") resolve(address.port);
				else reject(new Error("No free local port"));
			});
		});
	});
}
