import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

// Saving from the Mac: a copied link, or something dropped on the menu-bar
// icon or the window: image files, an image dragged from a browser (arrives
// as its address), a page link, or text with a link in it. Each image becomes
// an image clip; a page asks whether to save the link or every image on it.
//
//   POST /api/clips              { url }            a link
//   POST /api/clips/image        <bytes>            an image file (Content-Type image/*)
//   POST /api/clips/image-url    { url, pageUrl? }  an image on the web; 415 when not an image
//   POST /api/clips/page-images  { url }            the images on a page, not saved

const run = promisify(execFile);

/** Under the server's 4 MB upload cap. */
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024 - 64 * 1024;
const AS_IS: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};
const CONVERTIBLE = /\.(heic|heif|tiff?|gif|bmp|avif)$/i;

export type PageChoice = "link" | "images" | null;

export interface DropDeps {
  apiUrl: string;
  /** The Mac's key, or null when it is not connected. */
  apiKey: () => string | null;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** The bytes to upload for a file, or null when it isn't an image. */
  readImage: (file: string) => Promise<{ bytes: Buffer; mediaType: string } | null>;
  /** A dropped page: save its link, all its images, or nothing. */
  choose: (url: string, imageCount: number | null) => Promise<PageChoice>;
  /** How it went: "Saved…" or "Error" with the server's message as the body. */
  notify: (title: string, body?: string) => void;
  /** The server refused the key: the Mac has to be paired again. */
  onUnauthorized?: () => void;
}

/** The first web address in some text, without the punctuation that ends a sentence. */
export function findLink(text: string): string | null {
  const match = /https?:\/\/[^\s<>"'`]+/i.exec(text);
  if (!match) return null;
  const url = match[0].replace(/[.,;:!?)\]}]+$/, "");
  try {
    new URL(url);
    return url;
  } catch {
    return null;
  }
}

/** Read an image file for upload: as is when the server takes it, else converted/shrunk to JPEG by sips. */
export async function readImageFile(
  file: string,
  convert: (source: string, output: string) => Promise<void> = (source, output) =>
    run("/usr/bin/sips", ["-Z", "2560", "-s", "format", "jpeg", source, "--out", output]).then(
      () => {},
    ),
): Promise<{ bytes: Buffer; mediaType: string } | null> {
  const ext = path.extname(file).toLowerCase();
  const asIs = AS_IS[ext];
  if (!asIs && !CONVERTIBLE.test(ext)) return null;
  if (asIs) {
    const bytes = await readFile(file);
    if (bytes.byteLength <= MAX_UPLOAD_BYTES) return { bytes, mediaType: asIs };
  }
  const dir = await mkdtemp(path.join(tmpdir(), "cliphy-drop-"));
  try {
    const out = path.join(dir, "image.jpg");
    await convert(file, out);
    return { bytes: await readFile(out), mediaType: "image/jpeg" };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

class SaveError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function call<T>(deps: DropDeps, route: string, init: RequestInit): Promise<T> {
  const key = deps.apiKey();
  if (!key) throw new SaveError("This Mac is not connected", 401);
  const res = await deps.fetch(`${deps.apiUrl.replace(/\/+$/, "")}${route}`, {
    ...init,
    headers: { Authorization: `Bearer ${key}`, ...(init.headers as Record<string, string>) },
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    if (res.status === 401) deps.onUnauthorized?.();
    throw new SaveError(body.error || "Error", res.status);
  }
  return body as T;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const messageOf = (err: unknown) => (err instanceof Error && err.message) || "Error";

/** Save the link in some text (the clipboard) as a clip. */
export async function saveLink(text: string, deps: DropDeps): Promise<void> {
  const url = findLink(text);
  if (!url) {
    deps.notify("No link copied");
    return;
  }
  try {
    await call(deps, "/api/clips", json({ url }));
    deps.notify("Saved", url);
  } catch (err) {
    deps.notify("Error", messageOf(err));
  }
}

/** Files dropped on the icon or the window. */
export async function dropFiles(files: string[], deps: DropDeps): Promise<void> {
  let saved = 0;
  const errors: string[] = [];
  for (const file of files) {
    try {
      const image = await deps.readImage(file);
      if (!image) continue;
      await call(deps, "/api/clips/image", {
        method: "POST",
        headers: { "Content-Type": image.mediaType },
        body: new Uint8Array(image.bytes),
      });
      saved++;
    } catch (err) {
      errors.push(messageOf(err));
    }
  }
  report(deps, saved, errors);
}

/** Text dropped on the icon or the window: an image address, a page, or words with a link in them. */
export async function dropText(text: string, deps: DropDeps): Promise<void> {
  const url = findLink(text);
  if (!url) return;
  try {
    await call(deps, "/api/clips/image-url", json({ url }));
    report(deps, 1, []);
    return;
  } catch (err) {
    if (!(err instanceof SaveError) || err.status !== 415) {
      report(deps, 0, [messageOf(err)]);
      return;
    }
  }
  // Not an image: a page. Count its images first so the choice can say how many.
  // The page may block the server; its link can still be saved.
  const images = await call<{ images: string[] }>(deps, "/api/clips/page-images", json({ url }))
    .then((r) => r.images)
    .catch(() => null);
  const choice = await deps.choose(url, images?.length ?? null);
  if (choice === "link") {
    try {
      await call(deps, "/api/clips", json({ url }));
      deps.notify("Saved", url);
    } catch (err) {
      deps.notify("Error", messageOf(err));
    }
  } else if (choice === "images" && images?.length) {
    let saved = 0;
    const errors: string[] = [];
    for (const image of images) {
      try {
        await call(deps, "/api/clips/image-url", json({ url: image, pageUrl: url }));
        saved++;
      } catch (err) {
        errors.push(messageOf(err));
      }
    }
    report(deps, saved, errors);
  }
}

function report(deps: DropDeps, saved: number, errors: string[]): void {
  if (errors.length === 0) {
    if (saved) deps.notify(`Saved ${plural(saved, "image")}`);
    return;
  }
  const head = saved ? `Saved ${plural(saved, "image")}, ${errors.length} failed` : "Error";
  deps.notify(head, [...new Set(errors)].join("\n"));
}
