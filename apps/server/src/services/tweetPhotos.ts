import type { TweetMedia } from "@cliphy/shared";
import { analyzeImage } from "./vision.js";
import { logger } from "../lib/logger.js";

const log = logger.child({ svc: "tweet-photos" });

/** A post carries up to four photos; read at most this many. */
export const MAX_PHOTOS_READ = 4;

/**
 * The words in a post's photos, when they are mostly words: a list, a
 * screenshot, a slide. A photo of a thing gives nothing. A photo that cannot
 * be fetched or read is left out; the rest still count.
 */
export async function readTweetPhotos(
  media: TweetMedia[],
  read: (bytes: Buffer, type: string) => ReturnType<typeof analyzeImage> = analyzeImage,
): Promise<string> {
  const photos = media.filter((m) => m.type === "photo" && m.url).slice(0, MAX_PHOTOS_READ);
  const texts = await Promise.all(
    photos.map(async (p) => {
      try {
        const res = await fetch(p.url);
        if (!res.ok) return "";
        const type = res.headers.get("content-type")?.split(";")[0] || "image/jpeg";
        const v = await read(Buffer.from(await res.arrayBuffer()), type);
        return v.kind === "text" ? v.extractedText.trim() : "";
      } catch (err) {
        log.warn("Could not read a tweet photo", { url: p.url, error: String(err) });
        return "";
      }
    }),
  );
  return texts.filter(Boolean).join("\n\n");
}

/** What a post says, its photos' words included: what it is summarized and searched by. */
export function tweetWords(content: string | null, mediaText: unknown): string {
  const words = (content ?? "").trim();
  const inPhotos = typeof mediaText === "string" ? mediaText.trim() : "";
  return inPhotos ? `${words}\n\nIn the photos:\n${inPhotos}`.trim() : words;
}
