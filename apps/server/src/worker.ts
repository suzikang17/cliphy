/**
 * Cloudflare Worker entry (ADR 0074): the same Hono app as on Vercel, plus
 * the runtime pieces Workers need. Node entries are src/index.ts (local dev)
 * and src/vercel.ts (Vercel, until the cutover).
 */
import * as SentryCF from "@sentry/cloudflare";
import htmx from "htmx.org/dist/htmx.min.js";
import app from "./app.js";
import { setHtmxSource } from "./routes/admin/index.js";

setHtmxSource(htmx);

interface Env {
  SENTRY_DSN?: string;
}

export default SentryCF.withSentry(
  (env: Env) => ({
    dsn: env.SENTRY_DSN,
    environment: "production",
    tracesSampleRate: 1.0,
  }),
  {
    fetch(request, env, ctx) {
      return app.fetch(request, env, ctx);
    },
  } satisfies ExportedHandler<Env>,
);
