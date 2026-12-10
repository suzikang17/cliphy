import { describe, it, expect } from "vitest";
import { tweetImages, clipImage } from "../clipImage";
describe("clip images", () => {
  it("finds photos after unplayable video entries and keeps fallbacks", () => {
    expect(
      tweetImages({
        sourceMetadata: {
          media: [
            { type: "video", url: "https://x.test/a.mp4" },
            {
              type: "photo",
              url: "https://x.test/photo.jpg",
              previewUrl: "https://x.test/preview.jpg",
            },
          ],
        },
        heroImageUrl: "https://x.test/hero.jpg",
      }),
    ).toEqual([
      "https://x.test/preview.jpg",
      "https://x.test/photo.jpg",
      "https://x.test/hero.jpg",
    ]);
  });
  it("does not render video files or empty links as images", () => {
    expect(
      tweetImages({
        heroImageUrl: "https://x.test/a.mp4?token=1",
        sourceMetadata: { media: [{ type: "photo", url: "" }] },
      }),
    ).toEqual([]);
  });
  it("never manufactures a YouTube thumbnail for tweets", () => {
    expect(clipImage({ sourceType: "tweet", videoId: "not-a-video" })).toBeNull();
  });
});
