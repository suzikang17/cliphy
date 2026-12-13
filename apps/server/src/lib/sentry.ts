// Runtime-neutral Sentry: capture, breadcrumbs and flush go to whichever
// client the entry point set up — @sentry/node (src/sentry-node.ts, Vercel and
// local dev) or @sentry/cloudflare (src/worker.ts). All Sentry packages are
// pinned to one version so they share the same scope.
import * as Sentry from "@sentry/core";

export { Sentry };
