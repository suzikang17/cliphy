import type { MapItem, Summary } from "@cliphy/shared";
import { errorText } from "./errorText";

// A map's videos and posts are clips (ADR 0080): they open on the clip page,
// and are "unsaved" until Save puts them in the Library.

/** Where an item opens: its clip, or its link on a map made before items were clips. */
export function itemTarget(
  item: Pick<MapItem, "clipId" | "url">,
): { clip: string } | { url: string } {
  return item.clipId ? { clip: item.clipId } : { url: item.url };
}

/** Only a map holds it. Only when the server says so: an older one sends nothing. */
export function isUnsaved(clip: Pick<Summary, "unsaved">): boolean {
  return clip.unsaved === true;
}

/** Nothing has summarized it in full yet: opening it asks for that. One that failed waits for Retry. */
export function needsFull(clip: Pick<Summary, "unsaved" | "summaryJson" | "status">): boolean {
  return isUnsaved(clip) && !clip.summaryJson && clip.status !== "failed";
}

/** Being worked on: worth reading again in a moment. */
export function inProgress(clip: Pick<Summary, "status">): boolean {
  return clip.status === "pending" || clip.status === "processing";
}

// A video's short note, handed from the map to the clip page it opens.
const notes = new Map<string, string>();

export function keepNote(item: Pick<MapItem, "clipId" | "kind" | "text">): void {
  const text = item.text.trim();
  // A post's text is its clip's own text.
  if (item.clipId && item.kind === "video" && text) notes.set(item.clipId, text);
}

export function noteFor(clipId: string): string | null {
  return notes.get(clipId) ?? null;
}

export type ClipTab = "summary" | "original";

/** The tab on show: with no summary, nor a note standing in for it, the original. */
export function clipTab(
  picked: ClipTab,
  clip: Pick<Summary, "summaryJson">,
  note: string | null,
): ClipTab {
  return clip.summaryJson || note ? picked : "original";
}

export interface ReadingStatus {
  /** A word on where it is, or the system's own reason; null with only Retry to show. */
  text: string | null;
  working: boolean;
  retry: boolean;
}

/** Where the full summary asked for on this visit is. Null: nothing to say. */
export function readingStatus(
  clip: Pick<Summary, "status" | "summaryJson" | "errorMessage" | "unsaved">,
  ask: { asking: boolean; problem: string | null; gaveUp: boolean },
): ReadingStatus | null {
  if (clip.summaryJson) return null;
  if (ask.asking) return { text: "Summarizing", working: true, retry: false };
  if (ask.problem) return { text: ask.problem, working: false, retry: true };
  if (clip.status === "failed") {
    return {
      text: errorText(new Error(clip.errorMessage?.trim())),
      working: false,
      // A saved one has Re-summarize in its menu.
      retry: isUnsaved(clip),
    };
  }
  if (!inProgress(clip)) return null;
  return ask.gaveUp
    ? { text: null, working: false, retry: true }
    : { text: "Summarizing", working: true, retry: false };
}

/**
 * A newer answer for the clip on show. Its words and read mark stay when the
 * answer leaves them out, and once Save has gone through (`saved`), an answer
 * sent before it can't make the clip unsaved again.
 */
export function withAnswer(shown: Summary, next: Summary, saved: boolean): Summary {
  if (shown.id !== next.id) return shown;
  return {
    ...next,
    transcript: next.transcript ?? shown.transcript,
    content: next.content ?? shown.content,
    readAt: next.readAt ?? shown.readAt,
    unsaved: saved ? undefined : next.unsaved,
  };
}

/** The items with one clip marked saved; the same list when it isn't there. */
export function markSaved(items: MapItem[], clipId: string): MapItem[] {
  if (!items.some((i) => i.clipId === clipId && !i.saved)) return items;
  return items.map((i) => (i.clipId === clipId ? { ...i, saved: true } : i));
}
