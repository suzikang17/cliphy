import type { Summary } from "@cliphy/shared";
import { isReddit, isRedditComment } from "@cliphy/shared";

/**
 * What a clip was made from, in full: a video's or episode's transcript, a
 * post's or article's text (and the words in a post's photos). Null when
 * there is none, or when the text is the clip itself (a note, a voice note).
 */
export function originalText(summary: Summary): { title: string; text: string } | null {
  const t = summary.sourceType;
  if (t === "youtube" || t === "podcast") {
    const text = summary.transcript?.trim();
    return text ? { title: "Transcript", text } : null;
  }
  if (t === "tweet" || t === "web" || t === "image") {
    const text = summary.content?.trim();
    if (!text) return null;
    const inPhotos =
      t === "tweet" && typeof summary.sourceMetadata?.mediaText === "string"
        ? summary.sourceMetadata.mediaText.trim()
        : "";
    return {
      title: isRedditComment(summary)
        ? "Comment"
        : isReddit(summary)
          ? "Thread"
          : t === "tweet"
            ? "Post"
            : t === "image"
              ? "Text in the picture"
              : "Article",
      text: inPhotos ? `${text}\n\nIn the photos:\n\n${inPhotos}` : text,
    };
  }
  return null;
}
