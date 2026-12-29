import { describe, expect, it, vi } from "vitest";
import type { HelperConfig } from "../config.js";
import { Controller, POLL_MS, type AppState, type ControllerDeps } from "../controller.js";
import { fetchPost } from "../pair.js";

// Connecting the Mac: checking a saved key, and pairing with the phone, with
// the server's pairing routes answered by a mocked fetch.

const API = "https://api.example.com";
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type Route = (body: { pollToken?: string }) => Response | Promise<Response>;

function setup(
  routes: { start?: Route; poll?: Route } = {},
  over: Partial<ControllerDeps> = {},
  config: HelperConfig | null = null,
) {
  const seen: AppState[] = [];
  const box = { config, cleared: 0, paired: 0, sleeps: [] as number[] };
  const calls: { route: string; body: { pollToken?: string } }[] = [];
  let codes = 0;
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const route = String(input).replace(API, "");
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    calls.push({ route, body });
    if (route === "/api/pair/start") {
      if (routes.start) return routes.start(body);
      codes++;
      return reply(201, {
        code: codes === 1 ? "ABCD-EFGH" : "JKLM-NPQR",
        pollToken: `token-${codes}`,
        expiresAt: "2026-12-29T12:10:00.000Z",
      });
    }
    if (route === "/api/pair/poll" && routes.poll) return routes.poll(body);
    return reply(404, { error: "Not found" });
  });
  const deps: ControllerDeps = {
    apiUrl: API,
    loadConfig: () => box.config,
    saveConfig: (c) => {
      box.config = c;
    },
    clearConfig: () => {
      box.config = null;
      box.cleared++;
    },
    post: fetchPost(fetchMock as unknown as typeof fetch),
    me: async () => ({ status: 200, account: "maren@example.com" }),
    sleep: async (ms) => {
      box.sleeps.push(ms);
    },
    now: () => Date.parse("2026-12-29T12:00:00.000Z"),
    onChange: (s) => seen.push(structuredClone(s)),
    onPaired: () => {
      box.paired++;
    },
    ...over,
  };
  return { c: new Controller(deps), seen, box, calls };
}

/** Poll answers in order; the last one repeats. */
const answers = (...list: (() => Response)[]): Route => {
  let i = 0;
  return () => list[Math.min(i++, list.length - 1)]();
};

const saved: HelperConfig = { apiUrl: API, apiKey: "cliphy_sk_old", account: "old@example.com" };

describe("pairing", () => {
  it("shows the code, polls every 3 s until the phone confirms, then keeps the key", async () => {
    const { c, seen, box, calls } = setup({
      poll: answers(
        () => reply(200, { status: "waiting" }),
        () => reply(200, { status: "waiting" }),
        () =>
          reply(200, { status: "paired", apiKey: "cliphy_sk_new", account: "maren@example.com" }),
      ),
    });
    await c.start();
    expect(seen.some((s) => s.step === "pair" && s.code === "ABCD-EFGH")).toBe(true);
    expect(calls.map((x) => x.route)).toEqual([
      "/api/pair/start",
      "/api/pair/poll",
      "/api/pair/poll",
      "/api/pair/poll",
    ]);
    expect(calls[1].body).toEqual({ pollToken: "token-1" });
    expect(box.sleeps).toEqual([POLL_MS, POLL_MS, POLL_MS]);
    expect(POLL_MS).toBe(3_000);
    expect(box.config).toEqual({
      apiUrl: API,
      apiKey: "cliphy_sk_new",
      account: "maren@example.com",
    });
    expect(box.paired).toBe(1);
    expect(c.state).toMatchObject({ step: "ready", code: null, account: "maren@example.com" });
  });

  it("keeps polling through a dropped connection", async () => {
    let n = 0;
    const { c, box } = setup({
      poll: () => {
        n++;
        if (n === 1) throw new TypeError("fetch failed");
        if (n === 2) return reply(502, { error: "Bad gateway" });
        return reply(200, { status: "paired", apiKey: "k", account: null });
      },
    });
    await c.start();
    expect(box.config).toEqual({ apiUrl: API, apiKey: "k" });
    expect(c.state.step).toBe("ready");
  });

  it("offers a new code with the server's message when the code expires", async () => {
    const { c, box } = setup({
      poll: () => reply(410, { error: "This code has expired. Start again." }),
    });
    await c.start();
    expect(c.state).toMatchObject({
      step: "pair",
      code: null,
      needsNewCode: true,
      error: "This code has expired. Start again.",
    });
    expect(box.config).toBeNull();
  });

  it("gets a new code when asked", async () => {
    let paired = false;
    const { c, calls } = setup({
      poll: (body) =>
        body.pollToken === "token-1" || !paired
          ? reply(410, { error: "This code has already been used." })
          : reply(200, { status: "paired", apiKey: "k2", account: "a@b.c" }),
    });
    await c.start();
    expect(c.state.needsNewCode).toBe(true);
    paired = true;
    await c.newCode();
    expect(calls.filter((x) => x.route === "/api/pair/start")).toHaveLength(2);
    expect(c.state).toMatchObject({ step: "ready", error: null, needsNewCode: false });
  });

  it("stops polling the old code once a new one is asked for", async () => {
    let next: Promise<void> | null = null;
    const { c, calls } = setup({
      poll: (body) => {
        if (body.pollToken === "token-1") {
          next ??= c.newCode();
          return reply(200, { status: "waiting" });
        }
        return reply(200, { status: "paired", apiKey: "k", account: null });
      },
    });
    await c.start();
    await next;
    const polled = calls.filter((x) => x.route === "/api/pair/poll").map((x) => x.body.pollToken);
    expect(polled).toEqual(["token-1", "token-2"]);
    expect(c.state.step).toBe("ready");
  });

  it("shows the server's message when no code can be had", async () => {
    const { c, calls } = setup({
      start: () => reply(429, { error: "Try again in a few minutes" }),
    });
    await c.start();
    expect(c.state).toMatchObject({
      step: "pair",
      code: null,
      needsNewCode: true,
      error: "Try again in a few minutes",
    });
    expect(calls.some((x) => x.route === "/api/pair/poll")).toBe(false);
  });

  it("shows the system's message when the server cannot be reached", async () => {
    const { c } = setup({
      start: () => {
        throw new TypeError("fetch failed");
      },
    });
    await c.start();
    expect(c.state.error).toBe("fetch failed");
  });
});

describe("a saved key", () => {
  it("is checked at launch and shows the account it belongs to", async () => {
    const { c, box, calls } = setup({}, {}, saved);
    await c.start();
    expect(c.state).toMatchObject({ step: "ready", account: "maren@example.com", offline: false });
    expect(box.config?.account).toBe("maren@example.com");
    expect(box.config?.apiKey).toBe("cliphy_sk_old");
    expect(calls).toHaveLength(0);
  });

  it("that the server refuses (an old install's key) means pairing again", async () => {
    const { c, box, calls } = setup(
      { poll: () => reply(200, { status: "waiting" }) },
      { me: async () => ({ status: 401, account: null }), sleep: () => new Promise(() => {}) },
      saved,
    );
    void c.start();
    await vi.waitFor(() => expect(c.state.code).toBe("ABCD-EFGH"));
    expect(box.cleared).toBe(1);
    expect(box.config).toBeNull();
    expect(c.state).toMatchObject({ step: "pair", account: null });
    expect(calls[0].route).toBe("/api/pair/start");
    c.stop();
  });

  it("is kept when the server cannot be reached", async () => {
    const { c, box } = setup(
      {},
      {
        me: async () => {
          throw new TypeError("fetch failed");
        },
      },
      saved,
    );
    await c.start();
    expect(box.cleared).toBe(0);
    expect(c.state).toMatchObject({ step: "ready", offline: true, account: "old@example.com" });
  });

  it("is forgotten on Disconnect, and a new code is shown", async () => {
    const { c, box } = setup(
      { poll: () => reply(200, { status: "waiting" }) },
      { sleep: () => new Promise(() => {}) },
      saved,
    );
    await c.start();
    void c.disconnect();
    await vi.waitFor(() => expect(c.state.code).toBe("ABCD-EFGH"));
    expect(box.config).toBeNull();
    expect(c.state).toMatchObject({ step: "pair", account: null });
    c.stop();
  });

  it("refused during a save sends the Mac back to pairing", async () => {
    const { c, box } = setup({}, { sleep: () => new Promise(() => {}) }, saved);
    await c.start();
    c.saved("Saved");
    void c.keyRejected();
    await vi.waitFor(() => expect(c.state.code).toBe("ABCD-EFGH"));
    expect(box.config).toBeNull();
    expect(c.state.lastSave).toBeNull();
    c.stop();
  });
});
