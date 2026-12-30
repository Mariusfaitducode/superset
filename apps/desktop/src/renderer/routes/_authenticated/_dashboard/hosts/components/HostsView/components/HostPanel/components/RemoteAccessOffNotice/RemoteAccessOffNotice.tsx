import { Trans } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import { Link } from "@tanstack/react-router";
import { LuEyeOff } from "react-icons/lu";
import { electronTrpc } from "renderer/lib/electron-trpc";

/** On this device's panel: why the user's other machines can't see it. */
export function RemoteAccessOffNotice() {
	const { data: isExposed } =
		electronTrpc.settings.getExposeHostServiceViaRelay.useQuery();
	if (isExposed !== false) return null;

	return (
		<div className="flex items-center gap-3 rounded-md border bg-muted/40 px-3.5 py-2.5 text-sm">
			<LuEyeOff className="size-4 shrink-0 text-muted-foreground" />
			<span className="flex-1 text-muted-foreground">
				<Trans>
					Your other devices can't reach this one: remote access is off. Being
					on the same Wi-Fi or VPN doesn't change that.
				</Trans>
			</span>
			<Button asChild size="sm" variant="outline">
				<Link to="/settings/security">
					<Trans>Remote access settings</Trans>
				</Link>
			</Button>
		</div>
	);
}
