import { supabase } from "./supabase.js";

const BUCKET = "clip-images";

function mediaTypeFor(path: string): string {
  if (path.endsWith(".png")) return "image/png";
  if (path.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

export async function downloadImage(path: string): Promise<{ bytes: Buffer; mediaType: string }> {
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error || !data) throw new Error(`Failed to download image ${path}: ${error?.message}`);
  const bytes = Buffer.from(await data.arrayBuffer());
  return { bytes, mediaType: mediaTypeFor(path) };
}

export async function signImageUrl(path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60 * 60);
  if (error || !data) return null;
  return data.signedUrl;
}

/** Resolve an image clip's storage path to a short-lived signed URL for display. */
export async function resolveClipImage<T extends { sourceType: string; heroImageUrl?: string }>(
  clip: T,
): Promise<T> {
  if (clip.sourceType === "image" && clip.heroImageUrl) {
    clip.heroImageUrl = (await signImageUrl(clip.heroImageUrl)) ?? clip.heroImageUrl;
  }
  return clip;
}

/**
 * The same for a whole list, in one storage call instead of one per image
 * (a library with many images otherwise waits on each signing in turn).
 */
export async function resolveClipImages<T extends { sourceType: string; heroImageUrl?: string }>(
  clips: T[],
): Promise<T[]> {
  const paths = [
    ...new Set(
      clips
        .filter(
          (c) => c.sourceType === "image" && c.heroImageUrl && !/^https?:/.test(c.heroImageUrl),
        )
        .map((c) => c.heroImageUrl as string),
    ),
  ];
  if (paths.length === 0) return clips;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 60 * 60);
  if (error || !data) return clips;
  const signed = new Map(
    data.filter((d) => d.signedUrl && d.path).map((d) => [d.path as string, d.signedUrl]),
  );
  for (const c of clips) {
    if (c.sourceType === "image" && c.heroImageUrl) {
      c.heroImageUrl = signed.get(c.heroImageUrl) ?? c.heroImageUrl;
    }
  }
  return clips;
}

/** Give a voice note a short-lived address its recording can be played from. */
export async function resolveClipAudio<
  T extends { sourceType: string; sourceMetadata?: Record<string, unknown> },
>(clip: T): Promise<T> {
  const path = clip.sourceMetadata?.storagePath;
  if (clip.sourceType !== "voice" || typeof path !== "string") return clip;
  const audioUrl = await signImageUrl(path);
  if (audioUrl) clip.sourceMetadata = { ...clip.sourceMetadata, audioUrl };
  return clip;
}
