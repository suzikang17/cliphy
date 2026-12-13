/**
 * undici throws `TypeError: fetch failed` for any network-level failure and hides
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

/**
 * On Cloudflare, fetch cannot go through an HTTP proxy, so requests go to a
 * small relay on the devbox that forwards them through the proxy (ADR 0074).
 * The relay gets the target in `x-relay-target` and checks `x-relay-secret`.
 */
async function fetchViaRelay(relayUrl: string, url: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  headers.set("x-relay-target", url);
  headers.set("x-relay-secret", process.env.PROXY_RELAY_SECRET ?? "");
  return fetch(relayUrl, { ...init, headers });
}

export async function fetchViaProxy(url: string, init?: RequestInit): Promise<Response> {
  const relayUrl = process.env.PROXY_RELAY_URL;
  const proxyUrl = process.env.PROXY_URL;

  try {
    if (relayUrl) return await fetchViaRelay(relayUrl, url, init);

    if (!proxyUrl) {
      // Fall back to direct fetch if proxy not configured (local dev)
      return await fetch(url, init);
    }

    // Node only (Vercel, local dev): loaded lazily so the Worker bundle never runs it.
    const { ProxyAgent } = await import("undici");
    const agent = new ProxyAgent(proxyUrl);

    return await fetch(url, {
      ...init,
      // @ts-expect-error -- dispatcher is a Node.js/undici extension to Fetch API
      dispatcher: agent,
    });
  } catch (err) {
    const hostname = (() => {
      try {
        return new URL(url).hostname;
      } catch {
        return url;
      }
    })();
    const via = relayUrl ? " via relay" : proxyUrl ? " via proxy" : "";
    throw new Error(`Network request to ${hostname} failed${via}: ${describeFetchError(err)}`, {
      cause: err,
    });
  }
}
