/**
 * Requests that are not the API: PostHog's ingest proxy and the static site
 * (web app, terms, privacy). Static files come from the Worker's assets, with
 * the web app's index.html for any other path (wrangler.jsonc).
 */
const POSTHOG = "https://us.i.posthog.com";
const POSTHOG_ASSETS = "https://us-assets.i.posthog.com";

/** The PostHog address for an /ingest/... path, or null for any other path. */
export function posthogTarget(url: URL): string | null {
  if (!url.pathname.startsWith("/ingest/")) return null;
  const rest = url.pathname.slice("/ingest".length);
  const host = rest.startsWith("/static/") ? POSTHOG_ASSETS : POSTHOG;
  return host + rest + url.search;
}

export async function proxyPosthog(request: Request, target: string): Promise<Response> {
  const headers = new Headers(request.headers);
  headers.delete("cookie");
  headers.delete("host");
  return fetch(target, {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
    redirect: "manual",
  });
}
