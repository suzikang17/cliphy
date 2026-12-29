import { afterEach, describe, expect, it, vi } from "vitest";
import { readTweetPhotos, tweetWords, MAX_PHOTOS_READ } from "../tweetPhotos.js";

const photo = (n: number) => ({ type: "photo" as const, url: `https://pbs.test/${n}.jpg` });

describe("reading a tweet's photos", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the words of photos that are mostly words, in order", async () => {
    vi.stubGlobal(
      "fetch",
      async () => new Response(new Uint8Array([1]), { headers: { "content-type": "image/jpeg" } }),
    );
    const read = vi
      .fn()
      .mockResolvedValueOnce({ kind: "text", extractedText: "Lesson 1", description: "" })
      .mockResolvedValueOnce({ kind: "visual", extractedText: "", description: "a dog" })
      .mockResolvedValueOnce({ kind: "text", extractedText: "Lesson 2", description: "" });
    expect(await readTweetPhotos([photo(1), photo(2), photo(3)], read)).toBe(
      "Lesson 1\n\nLesson 2",
    );
  });

  it("reads photos only, at most four, and skips one it cannot fetch", async () => {
    vi.stubGlobal("fetch", async (u: string) =>
      u.endsWith("2.jpg") ? new Response("no", { status: 404 }) : new Response(new Uint8Array([1])),
    );
    const read = vi.fn().mockResolvedValue({ kind: "text", extractedText: "x", description: "" });
    const media = [
      photo(1),
      photo(2),
      { type: "video" as const, url: "https://v.test/v.mp4" },
      photo(3),
      photo(4),
      photo(5),
    ];
    await readTweetPhotos(media, read);
    expect(read).toHaveBeenCalledTimes(MAX_PHOTOS_READ - 1);
  });

  it("adds the photos' words to what the post is summarized by", () => {
    expect(tweetWords("7 SEO lessons:", "1. Pick a niche")).toBe(
      "7 SEO lessons:\n\nIn the photos:\n1. Pick a niche",
    );
    expect(tweetWords("Just words", undefined)).toBe("Just words");
  });
});
