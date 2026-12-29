import { describe, expect, it, vi } from "vitest";
import { fetchPost, pollPairing, startPairing } from "../pair.js";

// The open pairing routes, called with a mocked fetch.

const API = "https://api.test/";
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function mockFetch(handler: (url: string, body: unknown) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init: init ?? {} });
    return handler(url, init?.body ? JSON.parse(String(init.body)) : undefined);
  });
  return { post: fetchPost(fn as unknown as typeof fetch), calls };
}

describe("startPairing", () => {
  it("asks for a code without a key", async () => {
    const { post, calls } = mockFetch(() =>
      reply(201, { code: "ABCD-EFGH", pollToken: "secret", expiresAt: "2026-12-29T12:10:00Z" }),
    );
    expect(await startPairing(API, post)).toEqual({
      code: "ABCD-EFGH",
      pollToken: "secret",
      expiresAt: "2026-12-29T12:10:00Z",
    });
    expect(calls[0].url).toBe("https://api.test/api/pair/start");
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].init.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(String(calls[0].init.body))).toEqual({});
  });

  it("throws the server's message when it refuses", async () => {
    const { post } = mockFetch(() => reply(429, { error: "Try again in a few minutes" }));
    await expect(startPairing(API, post)).rejects.toThrow("Try again in a few minutes");
  });

  it("throws plain Error when the server says nothing", async () => {
    const { post } = mockFetch(() => new Response("oops", { status: 500 }));
    await expect(startPairing(API, post)).rejects.toThrow(/^Error$/);
  });
});

describe("pollPairing", () => {
  it("sends the poll token and reads each answer", async () => {
    const answers = [
      reply(200, { status: "waiting" }),
      reply(200, { status: "paired", apiKey: "cliphy_sk_new", account: "me@example.com" }),
      reply(410, { error: "This code has expired. Start again." }),
    ];
    const { post, calls } = mockFetch(() => answers.shift()!);
    expect(await pollPairing(API, "secret", post)).toEqual({ kind: "waiting" });
    expect(await pollPairing(API, "secret", post)).toEqual({
      kind: "paired",
      apiKey: "cliphy_sk_new",
      account: "me@example.com",
    });
    expect(await pollPairing(API, "secret", post)).toEqual({
      kind: "expired",
      error: "This code has expired. Start again.",
    });
    expect(calls.map((c) => c.url)).toEqual(Array(3).fill("https://api.test/api/pair/poll"));
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ pollToken: "secret" });
  });

  it("throws on anything that is not an answer, so it is asked again", async () => {
    const { post } = mockFetch(() => reply(500, { error: "boom" }));
    await expect(pollPairing(API, "secret", post)).rejects.toThrow("boom");
  });
});
