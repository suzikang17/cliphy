// Runtime-neutral Sentry: capture, breadcrumbs and flush go to the client
// src/worker.ts sets up with @sentry/cloudflare. With no client (local dev,
// tests) they do nothing. @sentry/core and @sentry/cloudflare are pinned to
// one version so they share the same scope.
import * as Sentry from "@sentry/core";

export { Sentry };
