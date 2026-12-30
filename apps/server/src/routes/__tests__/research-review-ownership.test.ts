import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
const { from, eq, send } = vi.hoisted(() => ({ from: vi.fn(), eq: vi.fn(), send: vi.fn() }));
vi.mock("../../lib/supabase.js", () => ({ supabase: { from } }));
vi.mock("../../lib/jobs.js", () => ({ jobs: { send } }));
vi.mock("../../middleware/auth.js", () => ({
  authMiddleware: async (c: { set(k: string, v: string): void }, next: () => Promise<void>) => {
    c.set("userId", "owner");
    await next();
  },
}));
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
describe("review ownership", () => {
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
});
