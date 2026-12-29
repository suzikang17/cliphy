import { clipListTitle } from "@cliphy/shared";
import type { ClipLesson, LibraryTopic, SourceType, Summary } from "@cliphy/shared";

/** The clips that teach something, with their lesson, in the clips' order. */
export function topicLessons(clips: Summary[]): { clip: Summary; lesson: ClipLesson }[] {
  return clips.flatMap((clip) => {
    const lesson = clip.summaryJson?.lesson;
    return lesson?.lesson ? [{ clip, lesson }] : [];
  });
}

/** A small picture for a clip: a video's thumbnail or the page's image; null with none. */
export function clipThumb(clip: Summary): string | null {
  if (clip.videoId) return `https://i.ytimg.com/vi/${clip.videoId}/mqdefault.jpg`;
  if (clip.heroImageUrl && /^https?:/.test(clip.heroImageUrl)) return clip.heroImageUrl;
  return null;
}

/** Up to `max` pictures of a topic's clips, from clips already on the phone. */
export function topicThumbs(
  topic: Pick<LibraryTopic, "clipIds">,
  loaded: Summary[],
  max = 3,
): string[] {
  const byId = new Map(loaded.map((c) => [c.id, c]));
  const out: string[] = [];
  for (const id of topic.clipIds) {
    const clip = byId.get(id);
    const uri = clip ? clipThumb(clip) : null;
    if (uri) out.push(uri);
    if (out.length >= max) break;
  }
  return out;
}

/** "14 clips · 5 new"; "1 clip" with nothing new. */
export function topicCountLine(topic: Pick<LibraryTopic, "clipCount" | "newCount">): string {
  const clips = `${topic.clipCount} ${topic.clipCount === 1 ? "clip" : "clips"}`;
  return topic.newCount > 0 ? `${clips} · ${topic.newCount} new` : clips;
}

const KIND: Record<SourceType, [string, string]> = {
  youtube: ["video", "videos"],
  tweet: ["tweet", "tweets"],
  web: ["article", "articles"],
  podcast: ["episode", "episodes"],
  image: ["image", "images"],
  note: ["note", "notes"],
  voice: ["voice note", "voice notes"],
};

/** "6 videos, 5 tweets, 3 articles": most first. */
export function clipKindsLine(clips: Pick<Summary, "sourceType">[]): string {
  const counts = new Map<SourceType, number>();
  for (const c of clips) counts.set(c.sourceType, (counts.get(c.sourceType) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([type, n]) => `${n} ${KIND[type]?.[n === 1 ? 0 : 1] ?? type}`)
    .join(", ");
}

/** A clip's name in a list. */
export function clipTitle(clip: Summary): string {
  return clipListTitle(clip) || clip.summaryJson?.summary?.split("\n")[0] || "Untitled";
}
