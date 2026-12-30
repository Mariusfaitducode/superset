import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@superset/ui/dialog";
import { Input } from "@superset/ui/input";
import { cn } from "@superset/ui/utils";
import { useState } from "react";
import { electronTrpc } from "renderer/lib/electron-trpc";

interface ConnectOverSshDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

/** Adds and removes the machines this app reaches through the user's own SSH. */
export function ConnectOverSshDialog({
	open,
	onOpenChange,
}: ConnectOverSshDialogProps) {
	const { t } = useLingui();
	const [target, setTarget] = useState("");
	const { data: hosts = [] } = electronTrpc.sshHosts.list.useQuery();
	const add = electronTrpc.sshHosts.add.useMutation({
		onSuccess: () => setTarget(""),
	});
	const remove = electronTrpc.sshHosts.remove.useMutation();
	const trimmed = target.trim();

	return (
		<Dialog open={open} modal onOpenChange={onOpenChange}>
			<DialogContent className="gap-3 sm:max-w-[560px]">
				<DialogHeader>
					<DialogTitle>
						<Trans>Connect over SSH</Trans>
					</DialogTitle>
					<DialogDescription>
						<Trans>
							Shows a computer where Superset is already open. It needs SSH
							access with a key: on a Mac, turn on Remote Login in System
							Settings.
						</Trans>
					</DialogDescription>
				</DialogHeader>
				<form
					className="flex items-center gap-2"
					onSubmit={(event) => {
						event.preventDefault();
						if (trimmed && !add.isPending) add.mutate({ target: trimmed });
					}}
				>
					<Input
						autoFocus
						value={target}
						onChange={(event) => setTarget(event.target.value)}
						placeholder="user@host"
						aria-label={t({ message: "SSH destination" })}
						disabled={add.isPending}
						className="font-mono"
					/>
					<Button type="submit" disabled={!trimmed || add.isPending}>
						{add.isPending ? (
							<Trans>Connecting…</Trans>
						) : (
							<Trans>Connect</Trans>
						)}
					</Button>
				</form>
				{add.error && (
					<p className="select-text cursor-text whitespace-pre-wrap text-destructive text-xs">
						{add.error.message}
					</p>
				)}
				{hosts.map((host) => (
					<div
						key={host.target}
						className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
					>
						<span
							className={cn(
								"size-1.5 shrink-0 rounded-full",
								host.state === "online"
									? "bg-emerald-500"
									: "bg-muted-foreground/50",
							)}
						/>
						<div className="min-w-0 flex-1">
							<div className="truncate">
								{host.name}{" "}
								<span className="font-mono text-muted-foreground text-xs">
									{host.target}
								</span>
							</div>
							{host.error && (
								<div className="select-text cursor-text text-muted-foreground text-xs">
									{host.error}
								</div>
							)}
						</div>
						<Button
							size="sm"
							variant="ghost"
							onClick={() => remove.mutate({ target: host.target })}
						>
							<Trans>Remove</Trans>
						</Button>
					</div>
				))}
			</DialogContent>
		</Dialog>
	);
}
