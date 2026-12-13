import type { Summary, TweetClipMetadata } from "./types";

const firstLine = (text?: string | null) => text?.trim().split("\n")[0]?.trim() || undefined;

/**
 * A clip's one-line title for a list row. Saved posts have no title of their
 * own, so theirs is the start of what they say.
 */
export function clipListTitle(
  clip: Pick<
    Summary,
    "sourceType" | "videoTitle" | "excerpt" | "content" | "sourceUrl" | "videoId"
  >,
): string {
  if (clip.sourceType === "tweet") {
    return firstLine(clip.content) ?? clip.videoTitle ?? clip.sourceUrl ?? "";
  }
  return (
    clip.videoTitle ||
    clip.excerpt ||
    firstLine(clip.content) ||
    clip.sourceUrl ||
    clip.videoId ||
    ""
  );
}

/** Who a clip is by, for the line under its title: the channel, or a post's @handle. */
export function clipByline(
  clip: Pick<Summary, "sourceType" | "videoChannel" | "author" | "sourceMetadata">,
): string | undefined {
  if (clip.videoChannel) return clip.videoChannel;
  if (clip.sourceType !== "tweet") return undefined;
  const handle =
    (clip.sourceMetadata as Partial<TweetClipMetadata> | undefined)?.handle || clip.author;
  return handle ? `@${handle}` : undefined;
}
