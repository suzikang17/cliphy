import { describe, it, expect, beforeEach } from "vitest";
import { layer, epic, feature } from "allure-js-commons";
import type { Summary } from "@cliphy/shared";
import {
  clipKindsLine,
  clipThumb,
  clipTitle,
  topicCountLine,
  topicLessons,
  topicThumbs,
} from "../topics";

function clip(over: Partial<Summary> = {}): Summary {
  return {
    id: "c1",
    userId: "u",
    sourceType: "youtube",
    status: "completed",
    tags: [],
    ...over,
  } as Summary;
}

describe("topics", () => {
  beforeEach(async () => {
    await layer("unit");
    await epic("Library");
    await feature("Topics");
  });

  it("finds the clips that teach something", () => {
    const lesson = { lesson: "Sell the result", prompt: "Help me…" };
    const clips = [
      clip({ id: "a" }),
      clip({ id: "b", summaryJson: { summary: "", keyPoints: [], timestamps: [], lesson } }),
      clip({ id: "c", summaryJson: { summary: "", keyPoints: [], timestamps: [] } }),
    ];
    expect(topicLessons(clips).map((l) => [l.clip.id, l.lesson.lesson])).toEqual([
      ["b", "Sell the result"],
    ]);
  });

  it("takes up to three pictures from clips already loaded", () => {
    const loaded = [
      clip({ id: "a", videoId: "va" }),
      clip({ id: "b", sourceType: "web", heroImageUrl: "https://x/img.png" }),
      clip({ id: "c", sourceType: "note" }),
      clip({ id: "d", videoId: "vd" }),
      clip({ id: "e", videoId: "ve" }),
    ];
    expect(clipThumb(loaded[2])).toBeNull();
    expect(topicThumbs({ clipIds: ["c", "a", "missing", "b", "d", "e"] }, loaded)).toEqual([
      "https://i.ytimg.com/vi/va/mqdefault.jpg",
      "https://x/img.png",
      "https://i.ytimg.com/vi/vd/mqdefault.jpg",
    ]);
  });

  it("counts clips and kinds", () => {
    expect(topicCountLine({ clipCount: 14, newCount: 5 })).toBe("14 clips · 5 new");
    expect(topicCountLine({ clipCount: 1, newCount: 0 })).toBe("1 clip");
    expect(
      clipKindsLine([
        clip({ sourceType: "tweet" }),
        clip({ sourceType: "youtube" }),
        clip({ sourceType: "youtube" }),
        clip({ sourceType: "web" }),
      ]),
    ).toBe("2 videos, 1 tweet, 1 article");
    expect(clipTitle(clip({ videoTitle: "He Makes $25K" }))).toBe("He Makes $25K");
  });
});
