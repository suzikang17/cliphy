/**
 * Cloudflare Worker entry (ADR 0074): the API (/api/*), PostHog's ingest
 * proxy (/ingest/*), and the static site from the Worker's assets. Every
 * background job runs as a Workflow. Local Node dev entry: src/index.ts.
 */
import * as SentryCF from "@sentry/cloudflare";
import { env, waitUntil } from "cloudflare:workers";
import htmx from "htmx.org/dist/htmx.min.js";
import app from "./app.js";
import { setWaitUntil } from "./lib/analytics.js";
import { jobs, setJobRunner } from "./lib/jobs.js";
import { cloudflareRunner } from "./lib/job-runners/cloudflare.js";
import { setHtmxSource } from "./routes/admin/index.js";
import type { JobsEnv } from "./worker/jobs.js";
import { posthogTarget, proxyPosthog } from "./worker/site.js";

import { setCoachTimer } from "./lib/coachTimer.js";
import { durableCoachTimer, type CoachTimerObject } from "./worker/coachTimer.js";

export { JobGate, JobWorkflow } from "./worker/jobs.js";
export { CoachTimerObject } from "./worker/coachTimer.js";

interface Env extends JobsEnv {
  ASSETS: Fetcher;
  COACH_TIMER: DurableObjectNamespace<CoachTimerObject>;
  SENTRY_DSN?: string;
}

const workerEnv = env as unknown as Env;

setHtmxSource(htmx);
setWaitUntil(waitUntil);

const runner = cloudflareRunner(
  { workflow: workerEnv.JOBS, gates: workerEnv.JOB_GATE as never },
  jobs.all,
);
setJobRunner(runner);
setCoachTimer(durableCoachTimer(workerEnv.COACH_TIMER));

export default SentryCF.withSentry(
  (e: Env) => ({
    dsn: e.SENTRY_DSN,
    environment: "production",
    tracesSampleRate: 1.0,
  }),
  {
    fetch(request, e, ctx) {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/api/") || url.pathname === "/api") {
        return app.fetch(request, e, ctx);
      }
      const posthog = posthogTarget(url);
      if (posthog) return proxyPosthog(request, posthog);
      return e.ASSETS.fetch(request);
    },
    scheduled(controller, _e, ctx) {
      ctx.waitUntil(runner.runCron(controller.cron));
    },
  } satisfies ExportedHandler<Env>,
);
