import { TRPCError } from "@trpc/server";
import { observable } from "@trpc/server/observable";
import { getSshHosts } from "main/lib/ssh-hosts";
import { z } from "zod";
import { publicProcedure, router } from "../..";

const targetInput = z.object({ target: z.string().trim().min(1) });

export const createSshHostsRouter = () => {
	return router({
		list: publicProcedure.query(() => getSshHosts().list()),

		add: publicProcedure.input(targetInput).mutation(async ({ input }) => {
			try {
				return await getSshHosts().add(input.target);
			} catch (error) {
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message: error instanceof Error ? error.message : String(error),
					cause: error,
				});
			}
		}),

		remove: publicProcedure.input(targetInput).mutation(({ input }) => {
			getSshHosts().remove(input.target);
		}),

		onChange: publicProcedure.subscription(() =>
			observable<void>((emit) => {
				const hosts = getSshHosts();
				const handler = () => emit.next();
				hosts.on("changed", handler);
				return () => hosts.off("changed", handler);
			}),
		),
	});
};
