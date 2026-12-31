import { extractVideoId, redditId } from "@cliphy/shared";

const POST_LINK =
  /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/[^?#]*\/status(?:es)?\/(\d+)/i;

/**
 * The video's or post's own id, whatever form its link took. The same rule as
 * `clip_external_id` in migration 067, which writes `clips.external_id`; this
 * one is for finding a clip by a link.
 */
export function externalIdOf(sourceType: string, url: string): string | null {
  if (sourceType === "youtube") return extractVideoId(url);
  if (sourceType === "tweet") return POST_LINK.exec(url)?.[1] ?? null;
  if (sourceType === "web") return redditId(url);
  return null;
}
