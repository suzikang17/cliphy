import * as SentryNode from "@sentry/node";

/** Node runtimes only (Vercel, local dev). The Worker sets up Sentry in worker.ts. */
export function initSentry() {
  if (!process.env.SENTRY_DSN) return;

  SentryNode.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.VERCEL_ENV ?? "development",
    // Capture 100% of transactions. httpIntegration (on by default) auto-creates
    // a transaction per incoming request; initSentry() runs before any http import
    // so the instrumentation hooks correctly. sendDefaultPii stays off (default).
    tracesSampleRate: 1.0,
  });
}
