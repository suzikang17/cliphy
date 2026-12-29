import { fetchViaProxy } from "../lib/proxy.js";

/** The size of channel picture kept: crisp at the Library's 32pt avatar on a 3x screen. */
const AVATAR_SIZE = 88;

/**
 * A video's channel picture, read from YouTube's watch-page details (the
 * caption request does not carry it). Null when it cannot be found.
 */
export function channelAvatarIn(nextResponse: string): string | null {
  const m = nextResponse.match(/"videoOwnerRenderer":\{"thumbnail":\{"thumbnails":(\[.*?\])/);
  if (!m) return null;
  let thumbs: { url?: string; width?: number }[];
  try {
    thumbs = JSON.parse(m[1]);
  } catch {
    return null;
  }
  const best =
    thumbs.find((t) => t.width === AVATAR_SIZE) ??
    thumbs.filter((t) => (t.width ?? 0) <= AVATAR_SIZE).at(-1) ??
    thumbs[0];
  const url = best?.url;
  if (!url) return null;
  return url.startsWith("//") ? `https:${url}` : url;
}

export async function fetchChannelAvatar(videoId: string): Promise<string | null> {
  const res = await fetchViaProxy("https://www.youtube.com/youtubei/v1/next?prettyPrint=false", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      context: { client: { clientName: "WEB", clientVersion: "2.20250101.00.00", hl: "en" } },
      videoId,
    }),
  });
  if (!res.ok) return null;
  return channelAvatarIn(await res.text());
}
