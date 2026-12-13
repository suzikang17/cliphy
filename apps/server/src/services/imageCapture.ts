import { randomUUID } from "node:crypto";
import { parseHTML } from "linkedom";
import { supabase } from "../lib/supabase.js";
import { fetchViaProxy } from "../lib/proxy.js";
import { createImageClip, type ImageOrigin } from "./imageClip.js";

// Images saved by bytes (dropped files) or by address (dropped from a page,
// every image of a gallery). Both land as ordinary image clips.

const BUCKET = "clip-images";

/** What vision accepts, and the extension the stored file gets (storage.ts reads it back). */
export const IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** Claude vision's per-image limit. Uploads stay under the host's 4.5 MB request cap. */
export const MAX_FETCHED_BYTES = 5 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

const USER_AGENT = "Mozilla/5.0 (compatible; CliphyBot/1.0)";
const MAX_REDIRECTS = 5;

export class ImageCaptureError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 413 | 415 | 502,
  ) {
    super(message);
  }
}

/**
 * The address, if the server may fetch it: http(s) to a named public host.
 * Refuses IP literals and local names, so a caller can't point the server at
 * itself or the cloud's metadata address.
 */
export function publicHttpUrl(raw: unknown): URL | null {
  if (typeof raw !== "string" || raw.length > 4096) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host.includes(".")) return null;
  if (/^[\d.]+$/.test(host) || host.startsWith("[")) return null;
  if (/(^|\.)(localhost|local|internal|home\.arpa)$/.test(host)) return null;
  return u;
}

/** Fetch a public address, following redirects only to other public addresses; retries 403/429 via the proxy. */
export async function fetchPublic(url: URL, accept: string): Promise<Response> {
  const init = { headers: { "user-agent": USER_AGENT, accept }, redirect: "manual" as const };
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let res = await fetch(current, init);
    if (res.status === 403 || res.status === 429) {
      res = await fetchViaProxy(current.href, init);
    }
    if (res.status < 300 || res.status >= 400) return res;
    const next = publicHttpUrl(new URL(res.headers.get("location") ?? "", current).href);
    if (!next) throw new ImageCaptureError("Redirected to an address that can't be fetched", 400);
    current = next;
  }
  throw new ImageCaptureError("Too many redirects", 502);
}

/** The media type of an image response or upload, if vision can read it. */
export function imageTypeOf(contentType: string | null | undefined): string | null {
  const t = (contentType ?? "").split(";")[0].trim().toLowerCase();
  return IMAGE_TYPES[t] ? t : null;
}

/** Store image bytes for `userId` and save them as an image clip. */
export async function saveImageBytes(
  userId: string,
  bytes: Uint8Array,
  mediaType: string,
  origin: ImageOrigin = {},
): Promise<{ row: Record<string, unknown>; path: string }> {
  const ext = IMAGE_TYPES[mediaType];
  if (!ext) throw new ImageCaptureError("Not a supported image (JPEG, PNG or WebP)", 415);
  const path = `${userId}/${randomUUID()}.${ext}`;
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, bytes, { contentType: mediaType, upsert: false });
  if (error) throw new Error(`Upload failed: ${error.message}`);
  const row = await createImageClip(userId, path, [], origin);
  return { row, path };
}

/** Download an image from a public address. 415 when the address isn't an image. */
export async function downloadPublicImage(
  raw: unknown,
): Promise<{ bytes: Uint8Array; mediaType: string; url: string }> {
  const url = publicHttpUrl(raw);
  if (!url) throw new ImageCaptureError("A public http(s) image address is required", 400);
  const res = await fetchPublic(url, "image/webp,image/png,image/jpeg,image/*;q=0.8");
  if (!res.ok) throw new ImageCaptureError(`Failed to fetch image (${res.status})`, 502);
  const mediaType = imageTypeOf(res.headers.get("content-type"));
  if (!mediaType) {
    await res.body?.cancel().catch(() => {});
    throw new ImageCaptureError("Not a supported image (JPEG, PNG or WebP)", 415);
  }
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_FETCHED_BYTES) {
    await res.body?.cancel().catch(() => {});
    throw new ImageCaptureError("Image is larger than 5 MB", 413);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > MAX_FETCHED_BYTES) {
    throw new ImageCaptureError("Image is larger than 5 MB", 413);
  }
  return { bytes, mediaType, url: url.href };
}

/**
 * Width a srcset candidate declares ("800w"), or 0. A density ("2x") is no
 * width: it only ranks a 2x above a 1x of the same image (as a fraction).
 */
function candidateWidth(descriptor: string | undefined): number {
  const d = (descriptor ?? "").trim();
  const w = /^(\d+)w$/.exec(d);
  if (w) return Number(w[1]);
  const x = /^([\d.]+)x$/.exec(d);
  return x ? Math.min(Number(x[1]), 9) / 10 : 0;
}

/** Candidates in a srcset, as [url, width]. */
function parseSrcset(srcset: string | null): [string, number][] {
  if (!srcset) return [];
  return srcset
    .split(/,\s+(?=\S)/)
    .map((part) => part.trim().split(/\s+/))
    .filter(([u]) => !!u)
    .map(([u, d]) => [u, candidateWidth(d)]);
}

const SKIP = /\.(svg|gif|ico)(\?|$)|^data:|^blob:|sprite|favicon|avatar|logo|icon|pixel|spacer/i;

/**
 * Every content image on a page, one address each, at the largest size the
 * page offers (a <picture>'s sources and an <img>'s srcset are one image).
 * Skips icons, logos, avatars, SVG/GIF and declared-small images.
 */
export function findPageImages(html: string, pageUrl: string): string[] {
  const { document } = parseHTML(html);
  const seen = new Set<string>();
  const out: { url: string; width: number }[] = [];
  const abs = (u: string): string | null => {
    try {
      const resolved = new URL(u, pageUrl);
      return /^https?:$/.test(resolved.protocol) ? resolved.href : null;
    } catch {
      return null;
    }
  };

  for (const img of document.querySelectorAll("img")) {
    const w = Number(img.getAttribute("width") ?? 0);
    const h = Number(img.getAttribute("height") ?? 0);
    if ((w && w < 200) || (h && h < 200)) continue;

    const candidates: [string, number][] = [];
    const picture = img.parentElement?.tagName === "PICTURE" ? img.parentElement : null;
    for (const source of picture?.querySelectorAll("source") ?? []) {
      candidates.push(...parseSrcset(source.getAttribute("srcset")));
    }
    candidates.push(...parseSrcset(img.getAttribute("srcset")));
    candidates.push(...parseSrcset(img.getAttribute("data-srcset")));
    for (const attr of ["src", "data-src", "data-original", "data-lazy-src"]) {
      const v = img.getAttribute(attr);
      if (v) candidates.push([v, 0]);
    }

    const usable = candidates
      .map(([u, width]) => [abs(u), width] as const)
      .filter((c): c is readonly [string, number] => !!c[0] && !SKIP.test(c[0]));
    if (usable.length === 0) continue;
    const [best, rank] = usable.reduce((a, b) => (b[1] > a[1] ? b : a));
    // One image can sit in several <img> tags (lightboxes, carousels).
    if (usable.some(([u]) => seen.has(u))) continue;
    for (const [u] of usable) seen.add(u);
    // Its size: the width it's laid out at (width="1400", sizes="404px"), else the widest it offers.
    const sizes = /^\s*(\d+)px\s*$/.exec(img.getAttribute("sizes") ?? "");
    const laidOut = w || (sizes ? Number(sizes[1]) : 0);
    out.push({ url: best, width: laidOut || (rank >= 1 ? rank : 0) });
  }
  // When the page offers some images in large sizes (a gallery), those are the
  // content; thumbnails of other posts, icons and banners declare little or none.
  const widest = Math.max(0, ...out.map((i) => i.width));
  const main = widest >= 1000 ? out.filter((i) => i.width >= widest * 0.5) : out;
  return main.map((i) => i.url);
}

/** Fetch a public page and list its images. */
export async function listPublicPageImages(
  raw: unknown,
): Promise<{ url: string; images: string[] }> {
  const url = publicHttpUrl(raw);
  if (!url) throw new ImageCaptureError("A public http(s) page address is required", 400);
  const res = await fetchPublic(url, "text/html,application/xhtml+xml");
  if (!res.ok) throw new ImageCaptureError(`Failed to fetch page (${res.status})`, 502);
  const html = await res.text();
  return { url: url.href, images: findPageImages(html, url.href) };
}
