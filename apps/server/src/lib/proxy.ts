/**
 * fetch throws `TypeError: fetch failed` for any network-level failure and hides
 * the real reason on `.cause` (e.g. ECONNREFUSED, ENOTFOUND, ConnectTimeoutError).
 * Pull that out into a readable string so it survives error propagation and shows
 * up in logs / Sentry / the admin error panel instead of a bare "fetch failed".
 */
function describeFetchError(err: unknown): string {
  const cause = (err as { cause?: unknown })?.cause;
  if (cause && typeof cause === "object") {
    const code = (cause as { code?: string }).code;
    const message = (cause as { message?: string }).message;
    return [code, message].filter(Boolean).join(": ") || String(cause);
  }
  return err instanceof Error ? err.message : String(err);
}

/** How the Worker names itself to the relay: Cloudflare challenges tool-like names. */
export const RELAY_CLIENT_UA = "Cliphy-Relay-Client/1.0";

/**
 * On Cloudflare, fetch cannot go through an HTTP proxy, so requests go to a
 * small relay on the devbox that forwards them through the proxy (ADR 0074).
 * The relay gets the target in `x-relay-target`, checks `x-relay-secret`, and
 * sends the caller's own User-Agent (`x-relay-user-agent`) on to the target.
 */
async function fetchViaRelay(relayUrl: string, url: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  const userAgent = headers.get("user-agent");
  if (userAgent) headers.set("x-relay-user-agent", userAgent);
  headers.set("user-agent", RELAY_CLIENT_UA);
  headers.set("x-relay-target", url);
  headers.set("x-relay-secret", process.env.PROXY_RELAY_SECRET ?? "");
  return fetch(relayUrl, { ...init, headers });
}

export async function fetchViaProxy(url: string, init?: RequestInit): Promise<Response> {
  const relayUrl = process.env.PROXY_RELAY_URL;

  try {
    // No relay configured (local dev): fetch directly.
    return relayUrl ? await fetchViaRelay(relayUrl, url, init) : await fetch(url, init);
  } catch (err) {
    const hostname = (() => {
      try {
        return new URL(url).hostname;
      } catch {
        return url;
      }
    })();
    const via = relayUrl ? " via relay" : "";
    throw new Error(`Network request to ${hostname} failed${via}: ${describeFetchError(err)}`, {
      cause: err,
    });
  }
}
