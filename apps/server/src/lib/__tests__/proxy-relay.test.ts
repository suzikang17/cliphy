import { describe, it, expect, vi, afterEach } from "vitest";
import { fetchViaProxy, RELAY_CLIENT_UA } from "../proxy.js";

describe("fetchViaProxy through the relay", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("names the Worker to the relay and carries the caller's User-Agent to the target", async () => {
    vi.stubEnv("PROXY_RELAY_URL", "https://relay.example");
    vi.stubEnv("PROXY_RELAY_SECRET", "s3cret");
    const fetchMock = vi.fn().mockResolvedValue(new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);

    await fetchViaProxy("https://www.youtube.com/watch?v=x", {
      headers: { "User-Agent": "Mozilla/5.0 Test" },
    });

    const [url, init] = fetchMock.mock.calls[0];
    const headers = new Headers(init.headers);
    expect(url).toBe("https://relay.example");
    expect(headers.get("user-agent")).toBe(RELAY_CLIENT_UA);
    expect(headers.get("x-relay-user-agent")).toBe("Mozilla/5.0 Test");
    expect(headers.get("x-relay-target")).toBe("https://www.youtube.com/watch?v=x");
    expect(headers.get("x-relay-secret")).toBe("s3cret");
  });

  it("fetches directly when no relay is set", async () => {
    vi.stubEnv("PROXY_RELAY_URL", "");
    const fetchMock = vi.fn().mockResolvedValue(new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    await fetchViaProxy("https://example.com/");
    expect(fetchMock.mock.calls[0][0]).toBe("https://example.com/");
  });
});
