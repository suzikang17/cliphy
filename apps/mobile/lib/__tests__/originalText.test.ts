import { describe, it, expect } from "vitest";
import { layer, epic, feature } from "allure-js-commons";
import type { Summary } from "@cliphy/shared";
import { originalText } from "../originalText";

const clip = (over: Partial<Summary>) => ({ id: "1", sourceType: "web", ...over }) as Summary;

describe("the Original tab", () => {
  it("holds a video's transcript", () => {
    layer("unit");
    epic("Library");
    feature("Clip page");
    expect(originalText(clip({ sourceType: "youtube", transcript: "Hello" }))).toEqual({
      title: "Transcript",
      text: "Hello",
    });
    expect(originalText(clip({ sourceType: "youtube" }))).toBeNull();
  });

  it("holds a post with the words in its photos", () => {
    expect(
      originalText(
        clip({
          sourceType: "tweet",
          content: "7 lessons",
          sourceMetadata: { mediaText: "1. Niche" },
        }),
      ),
    ).toEqual({ title: "Post", text: "7 lessons\n\nIn the photos:\n\n1. Niche" });
  });

  it("holds a Reddit thread, and calls it one", () => {
    const sourceUrl = "https://www.reddit.com/r/a/comments/b1/c/";
    expect(originalText(clip({ sourceUrl, content: "Q" }))).toEqual({ title: "Thread", text: "Q" });
    expect(originalText(clip({ content: "Q" }))?.title).toBe("Article");
  });

  it("is not there for a note, whose text is the clip itself", () => {
    expect(originalText(clip({ sourceType: "note", content: "Buy milk" }))).toBeNull();
  });
});
