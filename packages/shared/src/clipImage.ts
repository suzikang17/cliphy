import type { Summary, TweetClipMetadata } from "./types";

/** Image candidates in display order. Never use a video URL as an image. */
export function tweetImages(item: Pick<Summary, "sourceMetadata" | "heroImageUrl">): string[] {
  const media = (item.sourceMetadata as Partial<TweetClipMetadata> | undefined)?.media ?? [];
  const candidates = media.flatMap((m) => [m.previewUrl, m.type === "photo" ? m.url : undefined]);
  candidates.push(item.heroImageUrl);
  return [
    ...new Set(
      candidates.filter(
        (url): url is string =>
          typeof url === "string" &&
          /^https?:\/\//i.test(url) &&
          !/\.(mp4|webm|mov|m3u8)(?:[?#]|$)/i.test(url),
      ),
    ),
  ];
}

export function clipImage(
  item: Pick<Summary, "sourceType" | "sourceMetadata" | "heroImageUrl" | "videoId">,
): string | null {
  if (item.sourceType === "tweet") return tweetImages(item)[0] ?? null;
  if (item.heroImageUrl) return item.heroImageUrl;
  if ((!item.sourceType || item.sourceType === "youtube") && item.videoId)
    return `https://i.ytimg.com/vi/${encodeURIComponent(item.videoId)}/mqdefault.jpg`;
  return null;
}
