import { describe, it, expect, beforeEach } from "vitest";
import { layer, epic, feature } from "allure-js-commons";
import type { InboxSuggestion, Summary } from "@cliphy/shared";
import {
  ago,
  badgeText,
  clipMeta,
  clipSource,
  getInboxCount,
  hasNoSources,
  inboxCount,
  isWorking,
  onInboxCount,
  putBack,
  setInboxCount,
  suggestionMeta,
  withoutId,
} from "../inbox";

const NOW = new Date("2026-12-30T12:00:00Z");

function clip(over: Partial<Summary> = {}): Summary {
  return {
    id: "c1",
    userId: "u",
    sourceType: "youtube",
    status: "completed",
    tags: [],
    createdAt: "2026-12-30T09:00:00Z",
    updatedAt: "2026-12-30T09:00:00Z",
    ...over,
  } as Summary;
}

const episode: InboxSuggestion = {
  kind: "episode",
  id: "e1",
  title: "Ep",
  channel: "The Show",
  url: "https://x/ep.mp3",
  artworkUrl: null,
  publishedAt: "2026-12-28T12:00:00Z",
  durationSeconds: 3900,
};

describe("inbox", () => {
  beforeEach(async () => {
    await layer("unit");
    await epic("Inbox");
    await feature("Inbox list");
  });

  it("counts unread clips plus suggestions", () => {
    expect(inboxCount(null)).toBe(0);
    expect(inboxCount({ unread: [clip(), clip({ id: "c2" })], suggestions: [episode] })).toBe(3);
  });

  it("shows nothing at zero and caps the badge at 99+", () => {
    expect(badgeText(0)).toBe("");
    expect(badgeText(7)).toBe("7");
    expect(badgeText(99)).toBe("99");
    expect(badgeText(100)).toBe("99+");
  });

  it("knows when no source can suggest anything", () => {
    expect(hasNoSources({ digest: false, podcasts: 0, youtube: 0 })).toBe(true);
    expect(hasNoSources({ digest: true, podcasts: 0, youtube: 0 })).toBe(false);
    expect(hasNoSources({ digest: false, podcasts: 2, youtube: 0 })).toBe(false);
    expect(hasNoSources({ digest: false, podcasts: 0, youtube: 1 })).toBe(false);
  });

  it("marks pending and processing clips as working", () => {
    expect(isWorking(clip({ status: "pending" }))).toBe(true);
    expect(isWorking(clip({ status: "processing" }))).toBe(true);
    expect(isWorking(clip())).toBe(false);
  });

  it("removes a row, and puts it back where it was", () => {
    const list = [clip({ id: "a" }), clip({ id: "b" }), clip({ id: "c" })];
    const without = withoutId(list, "b");
    expect(without.map((c) => c.id)).toEqual(["a", "c"]);
    expect(withoutId(list, "zzz")).toBe(list);
    expect(putBack(without, list[1], 1).map((c) => c.id)).toEqual(["a", "b", "c"]);
    expect(putBack(without, list[1], 99).map((c) => c.id)).toEqual(["a", "c", "b"]);
    // Already back (a reload brought it): not twice.
    expect(putBack(list, list[1], 0)).toBe(list);
  });

  it("says how long ago, briefly", () => {
    expect(ago(null, NOW)).toBe("");
    expect(ago("2026-12-30T11:59:40Z", NOW)).toBe("now");
    expect(ago("2026-12-30T11:55:00Z", NOW)).toBe("5m");
    expect(ago("2026-12-30T09:00:00Z", NOW)).toBe("3h");
    expect(ago("2026-12-28T12:00:00Z", NOW)).toBe("2d");
    expect(ago("2026-12-01T12:00:00Z", NOW)).toBe("Dec 1");
  });

  it("names where a clip is from", () => {
    expect(clipSource(clip({ videoChannel: "Veritasium" }))).toBe("Veritasium");
    expect(clipSource(clip({ sourceType: "tweet", author: "@jack" }))).toBe("@jack");
    expect(clipSource(clip({ sourceType: "web", sourceUrl: "https://www.example.com/a" }))).toBe(
      "example.com",
    );
    expect(clipSource(clip({ sourceType: "note" }))).toBe("");
    expect(clipMeta(clip({ videoChannel: "Veritasium" }), NOW)).toBe("Veritasium · 3h");
    expect(clipMeta(clip({ sourceType: "note" }), NOW)).toBe("3h");
  });

  it("describes a suggestion with its channel, length and age", () => {
    expect(suggestionMeta(episode, NOW)).toBe("The Show · 1 h 5 min · 2d");
    expect(
      suggestionMeta(
        {
          kind: "digest",
          id: "d1",
          title: "T",
          channel: null,
          url: "u",
          why: null,
          publishedAt: null,
        },
        NOW,
      ),
    ).toBe("");
  });

  it("tells the bottom bar the count when it changes", () => {
    const seen: number[] = [];
    const off = onInboxCount((n) => seen.push(n));
    setInboxCount(4);
    setInboxCount(4);
    setInboxCount(2);
    off();
    setInboxCount(9);
    expect(seen).toEqual([4, 2]);
    expect(getInboxCount()).toBe(9);
  });
});
