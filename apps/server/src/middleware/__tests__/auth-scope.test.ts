import { describe, it, expect, vi, beforeEach } from "vitest";
import { layer, epic, feature } from "allure-js-commons";
import { Hono } from "hono";
import type { AppEnv } from "../../env.js";

const KEY = "cliphy_sk_testkey1234567890abcdef";

const maybeSingle = vi.fn();

vi.mock("../../lib/supabase.js", () => ({
  supabase: {
    auth: { getClaims: vi.fn() },
    rpc: vi.fn(() => Promise.resolve({ data: null, error: null })),
    from: vi.fn(() => {
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "update", "or", "eq"]) chain[m] = () => chain;
      chain.maybeSingle = (...a: unknown[]) => maybeSingle(...a);
      chain.then = (resolve: (v: unknown) => void) => resolve({ data: null, error: null });
      return chain;
    }),
  },
}));

const { authMiddleware, shareMayCall } = await import("../auth.js");

function call(method: string, path: string) {
  const app = new Hono<AppEnv>();
  app.use("*", authMiddleware);
  app.all("*", (c) => c.json({ scope: c.get("keyScope") }));
  return app.request(path, { method, headers: { Authorization: `Bearer ${KEY}` } });
}

describe("a key's scope", () => {
  beforeEach(() => {
    layer("unit");
    epic("Security");
    feature("API keys");
    vi.clearAllMocks();
  });

  it("a key without a scope goes everywhere", async () => {
    maybeSingle.mockResolvedValue({ data: { id: "k1", user_id: "u1", scope: null } });
    for (const [method, path] of [
      ["POST", "/clips"],
      ["GET", "/summaries"],
    ]) {
      const res = await call(method, path);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ scope: null });
    }
  });

  it("a key with a scope this server doesn't know may do nothing", async () => {
    maybeSingle.mockResolvedValue({ data: { id: "k1", user_id: "u1", scope: "runner" } });
    for (const [method, path] of [
      ["POST", "/clips"],
      ["GET", "/summaries"],
    ]) {
      const res = await call(method, path);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "This key cannot do that" });
    }
  });
});

describe("a key limited to the share sheet", () => {
  beforeEach(() => {
    layer("unit");
    epic("Ingest");
    feature("Share sheet");
    vi.clearAllMocks();
  });

  it("may save a link or an image, with or without the /api prefix", () => {
    for (const prefix of ["", "/api"]) {
      expect(shareMayCall("POST", `${prefix}/clips`)).toBe(true);
      expect(shareMayCall("POST", `${prefix}/clips/image`)).toBe(true);
    }
  });

  it("may not read the library or do anything else", () => {
    for (const [method, path] of [
      ["GET", "/clips"],
      ["GET", "/queue"],
      ["POST", "/clips/image-url"],
      ["POST", "/clips/page-images"],
      ["POST", "/clips/quick"],
      ["DELETE", "/clips"],
      ["POST", "/api-keys"],
      ["GET", "/summaries"],
    ] as const) {
      expect(shareMayCall(method, path), `${method} ${path}`).toBe(false);
    }
  });

  it("reaches a save, marked as a share key, and is refused elsewhere", async () => {
    maybeSingle.mockResolvedValue({ data: { id: "k1", user_id: "u1", scope: "share" } });
    const ok = await call("POST", "/api/clips");
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ scope: "share" });
    const refused = await call("GET", "/api/queue");
    expect(refused.status).toBe(403);
  });
});
