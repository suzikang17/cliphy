import { describe, it, expect, beforeEach } from "vitest";
import { layer, epic, feature } from "allure-js-commons";
import type { Summary } from "../types";
import { clipByline, clipListTitle } from "../clipText";

const clip = (p: Partial<Summary>) => ({ sourceType: "web", ...p }) as Summary;

describe("clip list text", () => {
  beforeEach(() => {
    layer("unit");
    epic("Library");
    feature("List view");
  });

  it("a saved post's title is the start of what it says, by its @handle", () => {
    const post = clip({
      sourceType: "tweet",
      content: "A room feels finished when the lamps are on.\nEvery time.",
      sourceMetadata: { handle: "lenaplans" },
    });
    expect(clipListTitle(post)).toBe("A room feels finished when the lamps are on.");
    expect(clipByline(post)).toBe("@lenaplans");
  });

  it("other clips keep their title, then excerpt, then words, then address", () => {
    expect(clipListTitle(clip({ videoTitle: "Me at the zoo" }))).toBe("Me at the zoo");
    expect(clipListTitle(clip({ excerpt: "Porch at dusk" }))).toBe("Porch at dusk");
    expect(clipListTitle(clip({ content: "  Idea: gallery\nmore" }))).toBe("Idea: gallery");
    expect(clipListTitle(clip({ sourceUrl: "https://x.test/a" }))).toBe("https://x.test/a");
  });

  it("a video's byline is its channel; other clips have none", () => {
    expect(clipByline(clip({ sourceType: "youtube", videoChannel: "jawed" }))).toBe("jawed");
    expect(clipByline(clip({ sourceType: "web" }))).toBeUndefined();
  });
});
