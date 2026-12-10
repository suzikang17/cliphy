import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
const { from, eq, send } = vi.hoisted(() => ({ from: vi.fn(), eq: vi.fn(), send: vi.fn() }));
vi.mock("../../lib/supabase.js", () => ({ supabase: { from } }));
vi.mock("../../lib/inngest.js", () => ({ inngest: { send } }));
vi.mock("../../middleware/auth.js", () => ({
  authMiddleware: async (c: { set(k: string, v: string): void }, next: () => Promise<void>) => {
    c.set("userId", "owner");
    await next();
  },
}));
import { creatorRoutes } from "../creators.js";
import { reviewRoutes } from "../review.js";
beforeEach(() => {
  vi.clearAllMocks();
  const chain: Record<string, unknown> = {};
  chain.select = vi.fn(() => chain);
  chain.eq = eq.mockReturnValue(chain);
  chain.is = vi.fn(() => chain);
  chain.maybeSingle = vi.fn().mockResolvedValue({ data: null });
  from.mockReturnValue(chain);
});
describe("research and review ownership", () => {
  it("never returns another person's creator sources", async () => {
    const app = new Hono().route("/creators", creatorRoutes);
    const r = await app.request("/creators/other-dossier");
    expect(r.status).toBe(404);
    expect(eq).toHaveBeenCalledWith("user_id", "owner");
    expect(from).not.toHaveBeenCalledWith("creator_sources");
  });
  it("never researches another person's dossier through chat", async () => {
    const app = new Hono().route("/creators", creatorRoutes);
    const r = await app.request("/creators/other-dossier/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question: "What should I try?" }),
    });
    expect(r.status).toBe(404);
    expect(eq).toHaveBeenCalledWith("user_id", "owner");
    expect(from).not.toHaveBeenCalledWith("creator_sources");
  });
  it("does not write a review for another person's clip", async () => {
    const app = new Hono().route("/review", reviewRoutes);
    const r = await app.request("/review/other-clip", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ state: "done", nextStep: "" }),
    });
    expect(r.status).toBe(404);
    expect(eq).toHaveBeenCalledWith("user_id", "owner");
    expect(from).not.toHaveBeenCalledWith("clip_reviews");
  });
  it("rejects a research input before any external work", async () => {
    const app = new Hono().route("/creators", creatorRoutes);
    const r = await app.request("/creators", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ platform: "x", handle: "https://internal.test/" }),
    });
    expect(r.status).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });
});
