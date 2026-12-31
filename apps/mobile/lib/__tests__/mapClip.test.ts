import { describe, it, expect, beforeEach } from "vitest";
import { layer, epic, feature } from "allure-js-commons";
import type { MapItem, Summary } from "@cliphy/shared";
import {
  clipTab,
  inProgress,
  isUnsaved,
  itemTarget,
  keepNote,
  markSaved,
  needsFull,
  noteFor,
  readingStatus,
  withAnswer,
} from "../mapClip";

function clip(over: Partial<Summary> = {}): Summary {
  return {
    id: "c1",
    userId: "u1",
    sourceType: "youtube",
    status: "completed",
    tags: [],
    createdAt: "2026-12-31T10:00:00Z",
    updatedAt: "2026-12-31T10:00:00Z",
    ...over,
  };
}

function item(over: Partial<MapItem> = {}): MapItem {
  return {
    id: "v1",
    kind: "video",
    url: "https://youtube.com/watch?v=v1",
    title: "A video",
    text: "What it says, in short.",
    publishedAt: null,
    likes: null,
    views: null,
    durationSeconds: null,
    thumbnailUrl: null,
    ideaKey: "i1",
    ...over,
  };
}

const summaryJson = { summary: "s" } as Summary["summaryJson"];

describe("a map's clips", () => {
  beforeEach(async () => {
    await layer("unit");
    await epic("Maps");
    await feature("Map items as clips");
  });

  it("opens an item's clip, or its link when it has none", () => {
    expect(itemTarget(item({ clipId: "c1" }))).toEqual({ clip: "c1" });
    expect(itemTarget(item())).toEqual({ url: "https://youtube.com/watch?v=v1" });
  });

  it("is unsaved only when the server says so", () => {
    expect(isUnsaved(clip({ unsaved: true }))).toBe(true);
    // An older server sends neither field: everything it has is saved.
    expect(isUnsaved(clip())).toBe(false);
  });

  it("asks for the full summary only for an unsaved clip without one", () => {
    expect(needsFull(clip({ unsaved: true }))).toBe(true);
    expect(needsFull(clip({ unsaved: true, status: "failed" }))).toBe(false);
    expect(needsFull(clip({ unsaved: true, summaryJson }))).toBe(false);
    expect(needsFull(clip())).toBe(false);
  });

  it("is in progress until completed or failed", () => {
    expect(inProgress(clip({ status: "pending" }))).toBe(true);
    expect(inProgress(clip({ status: "processing" }))).toBe(true);
    expect(inProgress(clip({ status: "completed" }))).toBe(false);
    expect(inProgress(clip({ status: "failed" }))).toBe(false);
  });

  it("keeps a video's short note for its page, not a post's or an empty one", () => {
    keepNote(item({ clipId: "n1" }));
    keepNote(item({ clipId: "n2", kind: "tweet", text: "A post" }));
    keepNote(item({ clipId: "n3", text: "  " }));
    keepNote(item());
    expect(noteFor("n1")).toBe("What it says, in short.");
    expect(noteFor("n2")).toBeNull();
    expect(noteFor("n3")).toBeNull();
    expect(noteFor("other")).toBeNull();
  });

  it("shows the summary tab when it has something to show", () => {
    expect(clipTab("summary", clip({ summaryJson }), null)).toBe("summary");
    expect(clipTab("original", clip({ summaryJson }), null)).toBe("original");
    // The note stands in until there is a summary.
    expect(clipTab("summary", clip(), "note")).toBe("summary");
    expect(clipTab("original", clip(), "note")).toBe("original");
    expect(clipTab("summary", clip(), null)).toBe("original");
  });

  describe("where the full summary is", () => {
    const quiet = { asking: false, problem: null, gaveUp: false };
    it("says it is working while asking and while it runs", () => {
      const working = { text: "Summarizing", working: true, retry: false };
      expect(readingStatus(clip(), { ...quiet, asking: true })).toEqual(working);
      expect(readingStatus(clip({ status: "failed" }), { ...quiet, asking: true })).toEqual(
        working,
      );
      expect(readingStatus(clip({ status: "pending" }), quiet)).toEqual(working);
    });
    it("gives the server's own reason, or Error", () => {
      expect(
        readingStatus(clip({ status: "failed", errorMessage: "No transcript available" }), quiet),
      ).toEqual({ text: "No transcript available", working: false, retry: false });
      expect(readingStatus(clip({ status: "failed" }), quiet)?.text).toBe("Error");
      expect(readingStatus(clip({ status: "failed", unsaved: true }), quiet)?.retry).toBe(true);
    });
    it("offers Retry when asking failed or the wait ran out", () => {
      expect(readingStatus(clip(), { ...quiet, problem: "API error 500" })).toEqual({
        text: "API error 500",
        working: false,
        retry: true,
      });
      expect(readingStatus(clip({ status: "processing" }), { ...quiet, gaveUp: true })).toEqual({
        text: null,
        working: false,
        retry: true,
      });
    });
    it("says nothing once the summary is there, or there is nothing to wait for", () => {
      expect(
        readingStatus(clip({ summaryJson }), { ...quiet, problem: "late", gaveUp: true }),
      ).toBeNull();
      expect(readingStatus(clip(), quiet)).toBeNull();
    });
  });

  describe("a newer answer over what is shown", () => {
    it("keeps the words and the read mark a lighter answer leaves out", () => {
      const shown = clip({ transcript: "[0:00] Hi", content: "text", readAt: "r", unsaved: true });
      const next = withAnswer(shown, clip({ status: "pending", unsaved: true }), false);
      expect(next).toMatchObject({
        status: "pending",
        transcript: "[0:00] Hi",
        content: "text",
        readAt: "r",
        unsaved: true,
      });
    });
    it("drops unsaved once the server does", () => {
      expect(isUnsaved(withAnswer(clip({ unsaved: true }), clip(), false))).toBe(false);
    });
    it("stays saved when an answer from before Save arrives late", () => {
      expect(isUnsaved(withAnswer(clip(), clip({ unsaved: true }), true))).toBe(false);
    });
    it("ignores another clip's answer", () => {
      const shown = clip();
      expect(withAnswer(shown, clip({ id: "c2" }), false)).toBe(shown);
    });
  });

  it("marks a clip's items saved, and leaves the list alone otherwise", () => {
    const items = [item({ id: "a", clipId: "c1", saved: false }), item({ id: "b", clipId: "c2" })];
    expect(markSaved(items, "c1").map((i) => !!i.saved)).toEqual([true, false]);
    expect(markSaved(items, "nope")).toBe(items);
  });
});
