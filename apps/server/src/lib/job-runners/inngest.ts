/**
 * TEMPORARY (ADR 0074): runs the jobs on Inngest, as production did before
 * the jobs module existed, so main keeps deploying to Vercel unchanged until
 * the move to Cloudflare is cut over. Delete with the `inngest` dependency.
 */
import { Inngest } from "inngest";
import type { Job, JobRunner } from "../jobs.js";

export const inngestClient = new Inngest({ id: "cliphy" });

export const inngestRunner: JobRunner = {
  async send(events) {
    await inngestClient.send(events);
  },
};

/** The jobs as Inngest functions, for `serve()`. Config is passed as written. */
export function inngestFunctions(all: Job[]) {
  return all.map((job) =>
    inngestClient.createFunction(
      job.config as never,
      (async ({
        event,
        step,
        attempt,
        runId,
      }: {
        event: never;
        step: {
          run: (n: string, f: () => unknown) => Promise<unknown>;
          sleep: (n: string, d: string | number) => Promise<void>;
        };
        attempt: number;
        runId: string;
      }) =>
        job.handler({
          event,
          step: {
            run: (name, fn) => step.run(name, fn) as never,
            sleep: (name, d) => step.sleep(name, d),
          },
          attempt,
          runId,
        })) as never,
    ),
  );
}
