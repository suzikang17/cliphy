import type { QuickSaveBody } from "./quickSave";

// Saving images: dropped on the panel (files or addresses dragged from a page)
// and every image on the current page. Each image becomes an image clip.

/** What the server reads as is; anything else is redrawn as JPEG first. */
const SERVER_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
/** The server's upload cap is 4 MB; stay under it. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024 - 64 * 1024;
const MAX_EDGE = 2560;

export interface DroppedItems {
  files: File[];
  urls: string[];
}

/** Image files and web addresses in a drop. An <img> dragged from a page counts as its image, not its link. */
export function readDrop(dt: Pick<DataTransfer, "files" | "getData">): DroppedItems {
  const files = Array.from(dt.files ?? []).filter((f) => f.type.startsWith("image/"));
  if (files.length) return { files, urls: [] };

  const web = (u: string) => /^https?:\/\//i.test(u);
  const html = dt.getData("text/html");
  if (html) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const srcs = Array.from(doc.querySelectorAll("img"))
      .map((img) => img.getAttribute("src") ?? "")
      .filter(web);
    if (srcs.length) return { files: [], urls: [...new Set(srcs)] };
  }
  const listed = dt
    .getData("text/uri-list")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#") && web(l));
  if (listed.length) return { files: [], urls: [...new Set(listed)] };
  const text = dt.getData("text/plain").trim();
  return { files: [], urls: web(text) && !/\s/.test(text) ? [text] : [] };
}

/** A file the server accepts: JPEG/PNG/WebP under the cap, else redrawn as JPEG (smaller if needed). */
export async function prepareImage(file: Blob): Promise<Blob> {
  if (SERVER_TYPES.has(file.type) && file.size <= MAX_UPLOAD_BYTES) return file;
  const bitmap = await createImageBitmap(file);
  let scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  for (let attempt = 0; attempt < 4; attempt++) {
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(w, h);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, w, h);
    const out = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
    if (out.size <= MAX_UPLOAD_BYTES) return out;
    scale *= 0.7;
  }
  throw new Error("Image is too large to upload");
}

export interface SaveImageDeps {
  saveImageFile: (image: Blob, pageUrl?: string) => Promise<unknown>;
  saveImageUrl: (url: string, pageUrl?: string) => Promise<unknown>;
  saveLink: (url: string) => Promise<unknown>;
  /** Save the page itself, as ⌘⇧S does. */
  savePage?: (page: QuickSaveBody) => Promise<unknown>;
  /** Fetch an image from here (the browser), for addresses the server couldn't fetch. */
  fetchImage: (url: string) => Promise<Blob>;
  prepare?: (image: Blob) => Promise<Blob>;
}

const statusOf = (err: unknown) => (err as { status?: number } | null)?.status;
const messageOf = (err: unknown) => (err instanceof Error && err.message) || "Error";

/**
 * Save one address. An image → image clip (the server fetches it; if the server
 * can't, the browser fetches it and uploads the bytes). Not an image (415) →
 * saved as a link, unless `imagesOnly`.
 */
export async function saveAddress(
  url: string,
  deps: SaveImageDeps,
  { pageUrl, imagesOnly = false }: { pageUrl?: string; imagesOnly?: boolean } = {},
): Promise<"image" | "link"> {
  try {
    await deps.saveImageUrl(url, pageUrl);
    return "image";
  } catch (err) {
    const status = statusOf(err);
    if (status === 415 && !imagesOnly) {
      await deps.saveLink(url);
      return "link";
    }
    // Sign-in, limits and bad addresses won't be fixed by trying from here.
    if (status === 401 || status === 402 || status === 429 || status === 400 || status === 415) {
      throw err;
    }
    try {
      const blob = await deps.fetchImage(url);
      await deps.saveImageFile(await (deps.prepare ?? prepareImage)(blob), pageUrl);
      return "image";
    } catch {
      throw err; // the server's reason is the useful one
    }
  }
}

export interface SaveReport {
  images: number;
  links: number;
  /** One system message per item that failed. */
  errors: string[];
}

/** Save everything in a drop (or a page's images), two at a time. */
export async function saveAll(
  items: DroppedItems,
  deps: SaveImageDeps,
  opts: {
    pageUrl?: string;
    imagesOnly?: boolean;
    /** The page the images are from, saved as a link along with them. */
    page?: QuickSaveBody;
    onProgress?: (done: number) => void;
  } = {},
): Promise<SaveReport> {
  const report: SaveReport = { images: 0, links: 0, errors: [] };
  const page = opts.page;
  const jobs: (() => Promise<void>)[] = [
    ...(page && deps.savePage
      ? [
          async () => {
            await deps.savePage!(page);
            report.links++;
          },
        ]
      : []),
    ...items.files.map((file) => async () => {
      await deps.saveImageFile(await (deps.prepare ?? prepareImage)(file), opts.pageUrl);
      report.images++;
    }),
    ...items.urls.map((url) => async () => {
      const kind = await saveAddress(url, deps, opts);
      report[kind === "image" ? "images" : "links"]++;
    }),
  ];
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      try {
        await job();
      } catch (err) {
        report.errors.push(messageOf(err));
      }
      opts.onProgress?.(++done);
    }
  };
  await Promise.all([worker(), worker()]);
  return report;
}

export interface PageImage {
  /** The largest size the page offers. */
  url: string;
  /** What the page shows (smaller, quick to load as a thumbnail). */
  preview: string;
  /** Width it is drawn at on the page, in CSS pixels. */
  shownWidth: number;
}

/**
 * Runs inside the page (via scripting.executeScript), so it must not use
 * anything from outside its own body. Scrolls through the page so lazy images
 * load, then lists each content image once, at the largest size offered.
 */
export async function collectPageImages(): Promise<PageImage[]> {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const startY = window.scrollY;
  const limit = Math.min(document.documentElement.scrollHeight, 60_000);
  for (let y = 0; y < limit; y += Math.max(400, window.innerHeight)) {
    window.scrollTo(0, y);
    await wait(120);
  }
  window.scrollTo(0, startY);
  await wait(300);

  const skip = /\.(svg|gif|ico)(\?|$)|^data:|^blob:|favicon|sprite|avatar|logo|icon|pixel|spacer/i;
  const widthOf = (d: string | undefined) => {
    const m = /^(\d+)w$/.exec((d ?? "").trim()) ?? null;
    if (m) return Number(m[1]);
    const x = /^([\d.]+)x$/.exec((d ?? "").trim());
    return x ? Number(x[1]) * 1000 : 0;
  };
  const parse = (srcset: string | null) =>
    (srcset ?? "")
      .split(/,\s+(?=\S)/)
      .map((p) => p.trim().split(/\s+/))
      .filter(([u]) => !!u)
      .map(([u, d]) => [new URL(u, location.href).href, widthOf(d)] as [string, number]);

  const seen = new Set<string>();
  const out: { url: string; preview: string; shownWidth: number }[] = [];
  for (const img of Array.from(document.images)) {
    if (img.naturalWidth < 200 || img.naturalHeight < 200) continue;
    const picture = img.parentElement?.tagName === "PICTURE" ? img.parentElement : null;
    const candidates: [string, number][] = [];
    for (const s of Array.from(picture?.querySelectorAll("source") ?? [])) {
      candidates.push(...parse(s.getAttribute("srcset")));
    }
    candidates.push(...parse(img.getAttribute("srcset")));
    if (img.currentSrc) candidates.push([img.currentSrc, img.naturalWidth]);
    if (img.src) candidates.push([img.src, img.naturalWidth]);
    const usable = candidates.filter(([u]) => /^https?:/.test(u) && !skip.test(u));
    if (!usable.length || usable.some(([u]) => seen.has(u))) continue;
    for (const [u] of usable) seen.add(u);
    out.push({
      url: usable.reduce((a, b) => (b[1] > a[1] ? b : a))[0],
      preview: img.currentSrc || img.src,
      shownWidth: Math.round(img.getBoundingClientRect().width),
    });
  }
  return out;
}

/**
 * The images to tick by default: the ones the page shows large (the gallery
 * itself), not thumbnails of other posts or banners drawn small beside it.
 */
export function mainImages(images: PageImage[]): Set<string> {
  const widest = Math.max(0, ...images.map((i) => i.shownWidth));
  if (widest === 0) return new Set(images.map((i) => i.url));
  return new Set(images.filter((i) => i.shownWidth >= widest * 0.6).map((i) => i.url));
}
