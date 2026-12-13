import { useEffect, useRef, useState } from "react";
import { quickSaveClip, saveImageFile, saveImageUrl, saveLink } from "../lib/api";
import { pageBody, type QuickSaveBody } from "../lib/save/quickSave";
import { extractPage, type ExtractResult } from "../lib/tabs/extractPage";
import { CONTENT_PERMISSION } from "../lib/tabs/useTabOrganizer";
import {
  collectPageImages,
  mainImages,
  readDrop,
  saveAll,
  type DroppedItems,
  type PageImage,
  type SaveImageDeps,
  type SaveReport,
} from "../lib/save/images";

const pageImageRequests = new Set<() => void>();

/** Open the picker for the current page's images. Call it from a click (it may ask permission). */
export function requestPageImages(): void {
  for (const open of pageImageRequests) open();
}

const deps: SaveImageDeps = {
  saveImageFile,
  saveImageUrl,
  saveLink,
  savePage: quickSaveClip,
  fetchImage: async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Request failed: ${res.status}`);
    return res.blob();
  },
};

type Status =
  | { kind: "idle" }
  | { kind: "busy"; text: string }
  | {
      kind: "confirm";
      images: PageImage[];
      picked: Set<string>;
      pageUrl?: string;
      page?: QuickSaveBody;
    }
  | { kind: "done"; text: string; errors: string[] };

function describe(r: SaveReport): string {
  const parts = [];
  if (r.images) parts.push(`${r.images} image${r.images === 1 ? "" : "s"}`);
  if (r.links) parts.push(`${r.links} link${r.links === 1 ? "" : "s"}`);
  return parts.length ? `Saved ${parts.join(" and ")}` : "Nothing saved";
}

/**
 * Images into Cliphy from the side panel: drop images (files, or dragged from
 * a page) anywhere on the panel, or save every image on the current page.
 */
export function ImageCapture() {
  const [dragging, setDragging] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const depth = useRef(0);

  async function run(
    items: DroppedItems,
    opts: { pageUrl?: string; imagesOnly?: boolean; page?: QuickSaveBody } = {},
  ) {
    const total = items.files.length + items.urls.length + (opts.page ? 1 : 0);
    setStatus({ kind: "busy", text: `Saving 0 of ${total}` });
    const report = await saveAll(items, deps, {
      ...opts,
      onProgress: (done) => setStatus({ kind: "busy", text: `Saving ${done} of ${total}` }),
    });
    setStatus({ kind: "done", text: describe(report), errors: report.errors });
  }

  // Drops anywhere on the panel.
  useEffect(() => {
    const hasPayload = (e: DragEvent) =>
      !!e.dataTransfer &&
      Array.from(e.dataTransfer.types).some((t) =>
        ["Files", "text/uri-list", "text/html", "text/plain"].includes(t),
      );
    // A drag that started inside the panel (tabs, tiles, groups) is the panel's own business.
    let fromPanel = false;
    const onStart = () => {
      fromPanel = true;
    };
    const onEnd = () => {
      fromPanel = false;
    };
    const internal = () => fromPanel;
    const onEnter = (e: DragEvent) => {
      if (!hasPayload(e) || internal()) return;
      depth.current++;
      setDragging(true);
    };
    const onLeave = () => {
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setDragging(false);
    };
    const onOver = (e: DragEvent) => {
      if (hasPayload(e) && !internal()) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      depth.current = 0;
      setDragging(false);
      if (!e.dataTransfer || internal()) return;
      const items = readDrop(e.dataTransfer);
      if (!items.files.length && !items.urls.length) return;
      e.preventDefault();
      void run(items);
    };
    window.addEventListener("dragstart", onStart);
    window.addEventListener("dragend", onEnd);
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragstart", onStart);
      window.removeEventListener("dragend", onEnd);
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  async function findPageImages() {
    // Must be the first await: the permission prompt needs the click.
    const granted = await browser.permissions.request(CONTENT_PERMISSION).catch(() => false);
    if (!granted) return;
    setStatus({ kind: "busy", text: "Finding images" });
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (tab?.id == null) throw new Error("Error");
      const [result] = await browser.scripting.executeScript({
        target: { tabId: tab.id },
        func: collectPageImages,
      });
      const images = (result?.result as PageImage[] | undefined) ?? [];
      if (!images.length) {
        setStatus({ kind: "done", text: "No images found on this page", errors: [] });
        return;
      }
      // The page itself is saved with its images, read as ⌘⇧S reads it.
      const [read] = await browser.scripting
        .executeScript({ target: { tabId: tab.id }, func: extractPage })
        .catch(() => []);
      const page = /^https?:\/\//i.test(tab.url ?? "")
        ? pageBody(tab.url!, tab.title || tab.url!, (read?.result as ExtractResult) ?? null)
        : undefined;
      setStatus({ kind: "confirm", images, picked: mainImages(images), pageUrl: tab.url, page });
    } catch (err) {
      setStatus({
        kind: "done",
        text: "",
        errors: [(err instanceof Error && err.message) || "Error"],
      });
    }
  }

  // The page card's "Save images from this page" (PageCard.tsx) opens the picker.
  const findRef = useRef(findPageImages);
  findRef.current = findPageImages;
  useEffect(() => {
    const open = () => void findRef.current();
    pageImageRequests.add(open);
    return () => {
      pageImageRequests.delete(open);
    };
  }, []);

  return (
    <>
      {dragging && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-(--color-surface)/90 border-4 border-dashed border-neon-600 pointer-events-none">
          <span className="text-sm font-extrabold text-(--color-text)">Drop to save to Cliphy</span>
        </div>
      )}

      {status.kind === "busy" && (
        <div className="fixed bottom-3 left-3 right-3 z-40 bg-(--color-surface) border-2 border-(--color-border-hard) rounded-lg shadow-brutal-sm px-3 py-2 text-xs font-bold text-(--color-text)">
          {status.text}
        </div>
      )}

      {(status.kind === "confirm" || status.kind === "done") && (
        <div className="fixed bottom-3 left-3 right-3 z-40 bg-(--color-surface) border-2 border-(--color-border-hard) rounded-lg shadow-brutal-sm px-3 py-2 text-xs text-(--color-text)">
          {status.kind === "confirm" ? (
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-4 gap-1.5 max-h-64 overflow-y-auto">
                {status.images.map((img) => {
                  const on = status.picked.has(img.url);
                  return (
                    <button
                      key={img.url}
                      title={img.url}
                      onClick={() => {
                        const picked = new Set(status.picked);
                        if (on) picked.delete(img.url);
                        else picked.add(img.url);
                        setStatus({ ...status, picked });
                      }}
                      className={`relative aspect-square p-0 rounded-md overflow-hidden cursor-pointer border-2 ${
                        on ? "border-neon-600" : "border-(--color-border-soft) opacity-50"
                      }`}
                    >
                      <img src={img.preview} alt="" className="w-full h-full object-cover" />
                      {on && (
                        <span className="absolute top-0.5 right-0.5 text-[10px] font-bold bg-neon-600 text-white rounded px-1">
                          ✓
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>
                  {status.picked.size} of {status.images.length} selected
                </span>
                <span className="flex gap-2">
                  <button
                    disabled={status.picked.size === 0}
                    className="font-bold text-neon-600 bg-transparent border-0 cursor-pointer disabled:opacity-50"
                    onClick={() =>
                      void run(
                        {
                          files: [],
                          urls: status.images.map((i) => i.url).filter((u) => status.picked.has(u)),
                        },
                        { pageUrl: status.pageUrl, imagesOnly: true, page: status.page },
                      )
                    }
                  >
                    Save {status.picked.size}
                    {status.page ? " + link" : ""}
                  </button>
                  <button
                    className="text-(--color-text-faint) bg-transparent border-0 cursor-pointer"
                    onClick={() => setStatus({ kind: "idle" })}
                  >
                    Cancel
                  </button>
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-start justify-between gap-2">
              <div>
                {status.text && <div className="font-bold">{status.text}</div>}
                {status.errors.map((e, i) => (
                  <div key={i} className="text-red-600">
                    {e}
                  </div>
                ))}
              </div>
              <button
                className="text-(--color-text-faint) bg-transparent border-0 cursor-pointer"
                onClick={() => setStatus({ kind: "idle" })}
              >
                ✕
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
