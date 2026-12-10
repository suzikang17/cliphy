import { describe, it, expect, vi, afterEach } from "vitest";
import { creatorHandle, creatorPage, resolveCreator } from "../creator-research.js";
afterEach(() => vi.unstubAllGlobals());
describe("creator import", () => {
  it("accepts handles and channels but rejects arbitrary hosts and post URLs", () => {
    expect(creatorHandle("https://x.com/alex", "x")).toBe("alex");
    expect(creatorHandle("https://youtube.com/@alex", "youtube")).toBe("alex");
    expect(() => creatorHandle("https://evil.test/alex", "x")).toThrow();
    expect(() => creatorHandle("https://x.com/alex/status/123", "x")).toThrow();
  });
  it("retains X pagination, long posts, expanded links and popularity", async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            {
              id: "123",
              text: "short",
              note_tweet: { text: "complete post" },
              public_metrics: { like_count: 20, retweet_count: 3 },
              entities: { urls: [{ expanded_url: "https://example.org/course" }] },
            },
          ],
          meta: { next_token: "next" },
        }),
      ),
    );
    vi.stubGlobal("fetch", fetch);
    const page = await creatorPage(
      "x",
      { id: "42", name: "Alex", description: "", url: "https://x.com/alex" },
      "prior",
    );
    expect(page.next).toBe("next");
    expect(page.sources[0]).toMatchObject({
      text: "complete post",
      popularity: 23,
      links: ["https://example.org/course"],
    });
    expect(fetch.mock.calls[0][0]).toContain("pagination_token=prior");
  });
  it("resolves the uploads playlist, not just a recent RSS feed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            items: [
              {
                id: "UCtest",
                snippet: { title: "Channel", description: "Bio" },
                contentDetails: { relatedPlaylists: { uploads: "UUtest" } },
              },
            ],
          }),
        ),
      ),
    );
    expect(await resolveCreator("youtube", "alex")).toMatchObject({ uploads: "UUtest" });
  });
  it("surfaces access failures without reporting an empty history", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 403 })));
    await expect(resolveCreator("x", "alex")).rejects.toThrow("403");
  });
});
