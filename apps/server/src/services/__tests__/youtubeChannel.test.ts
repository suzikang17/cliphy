import { describe, expect, it } from "vitest";
import { channelAvatarIn } from "../youtubeChannel.js";

const page = (thumbs: unknown) =>
  `{"a":1,"videoOwnerRenderer":{"thumbnail":{"thumbnails":${JSON.stringify(thumbs)}},"title":{}}}`;

describe("a video's channel picture", () => {
  it("keeps the 88px picture", () => {
    expect(
      channelAvatarIn(
        page([
          { url: "https://yt3.test/a=s48", width: 48 },
          { url: "https://yt3.test/a=s88", width: 88 },
          { url: "https://yt3.test/a=s176", width: 176 },
        ]),
      ),
    ).toBe("https://yt3.test/a=s88");
  });

  it("takes the largest small one, and makes a schemeless address whole", () => {
    expect(channelAvatarIn(page([{ url: "//yt3.test/a=s48", width: 48 }]))).toBe(
      "https://yt3.test/a=s48",
    );
  });

  it("is null when the page has no channel", () => {
    expect(channelAvatarIn('{"contents":{}}')).toBeNull();
  });
});
