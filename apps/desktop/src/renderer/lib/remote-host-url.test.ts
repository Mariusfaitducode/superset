import { afterEach, expect, test } from "bun:test";
import {
	getHostServiceWsToken,
	removeHostServiceSecret,
} from "./host-service-auth";
import { remoteHostUrl, setSshHostUrls } from "./remote-host-url";

const url = "http://127.0.0.1:50001";
afterEach(() => {
	setSshHostUrls([]);
	removeHostServiceSecret(url);
});

test("uses the SSH tunnel with the host's own secret, and the relay for others", () => {
	setSshHostUrls([{ machineId: "mac", url, secret: "s3cret" }]);
	expect(remoteHostUrl("https://relay", "org", "mac")).toBe(url);
	expect(getHostServiceWsToken(url)).toBe("s3cret");
	expect(remoteHostUrl("https://relay", "org", "tower")).toBe(
		"https://relay/hosts/org:tower",
	);
});

test("goes back to the relay once the SSH host is removed", () => {
	setSshHostUrls([{ machineId: "mac", url, secret: "s3cret" }]);
	setSshHostUrls([]);
	expect(remoteHostUrl("https://relay", "org", "mac")).toBe(
		"https://relay/hosts/org:mac",
	);
});
