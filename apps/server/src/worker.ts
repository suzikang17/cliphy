/**
 * Cloudflare Worker entry (ADR 0074): the same Hono app as on Vercel, plus
 * the runtime pieces Workers need. Node entries are src/index.ts (local dev)
 * and src/vercel.ts (Vercel, until the cutover).
 */
import * as SentryCF from "@sentry/cloudflare";
import { env } from "cloudflare:workers";
import htmx from "htmx.org/dist/htmx.min.js";
import app from "./app.js";
import { jobs, setJobRunner } from "./lib/jobs.js";
import { cloudflareRunner } from "./lib/job-runners/cloudflare.js";
import { setHtmxSource } from "./routes/admin/index.js";
import type { JobsEnv } from "./worker/jobs.js";

export { JobGate, JobWorkflow } from "./worker/jobs.js";

interface Env extends JobsEnv {
  SENTRY_DSN?: string;
}

const workerEnv = env as unknown as Env;

setHtmxSource(htmx);

// app.ts picks the Inngest runner for Vercel; on Cloudflare, jobs run as Workflows.
const runner = cloudflareRunner(
  { workflow: workerEnv.JOBS, gates: workerEnv.JOB_GATE as never },
  jobs.all,
);
setJobRunner(runner);

export default SentryCF.withSentry(
  (e: Env) => ({
    dsn: e.SENTRY_DSN,
    environment: "production",
    tracesSampleRate: 1.0,
  }),
  {
    fetch(request, e, ctx) {
      return app.fetch(request, e, ctx);
    },
    scheduled(controller, _e, ctx) {
      ctx.waitUntil(runner.runCron(controller.cron));
    },
  } satisfies ExportedHandler<Env>,
);
