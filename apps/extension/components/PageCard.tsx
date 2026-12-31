import { useEffect, useState } from "react";
import { extractVideoId } from "@cliphy/shared";
import { quickSaveClip } from "../lib/api";
import { pageBody } from "../lib/save/quickSave";
import { extractPage, type ExtractResult } from "../lib/tabs/extractPage";
import { getTabMeta } from "../lib/tabs/tabMeta";
import { CONTENT_PERMISSION } from "../lib/tabs/useTabOrganizer";
import { requestPageImages } from "./ImageCapture";

interface ActiveTab {
  id: number;
  url: string;
  title: string;
  favIconUrl?: string;
}

type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; duplicate: boolean }
  | { kind: "error"; message: string };

/** A page the card is for: any web page but YouTube's own (the video card covers those). */
export function cardPage(url: string | undefined): boolean {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  if (extractVideoId(url)) return false;
  try {
    return !/(^|\.)youtube\.com$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * The page in the current tab, with Save to Cliphy (as ⌘⇧S saves it) and
 * Save images. What "Add to Queue" is for a YouTube video, for any website.
 */
export function PageCard() {
  const [tab, setTab] = useState<ActiveTab | null>(null);
  // The last save and the page it was for: another page gets a fresh button.
  const [last, setLast] = useState<{ url: string; state: SaveState } | null>(null);

  useEffect(() => {
    const read = async () => {
      const [t] = await browser.tabs.query({ active: true, currentWindow: true });
      const next =
        t?.id != null && cardPage(t.url)
          ? { id: t.id, url: t.url!, title: t.title || t.url!, favIconUrl: t.favIconUrl }
          : null;
      setTab(next);
    };
    void read();
    const onUpdated = (_id: number, change: { url?: string; title?: string; status?: string }) => {
      if (change.url || change.title || change.status === "complete") void read();
    };
    const onActivated = () => void read();
    browser.tabs.onUpdated.addListener(onUpdated);
    browser.tabs.onActivated.addListener(onActivated);
    return () => {
      browser.tabs.onUpdated.removeListener(onUpdated);
      browser.tabs.onActivated.removeListener(onActivated);
    };
  }, []);

  if (!tab) return null;
  const state: SaveState = last?.url === tab.url ? last.state : { kind: "idle" };

  async function save(page: ActiveTab) {
    const setState = (next: SaveState) => setLast({ url: page.url, state: next });
    // Must be the first await: the permission prompt needs the click. Without
    // it the page is saved by its address and title only.
    const granted = await browser.permissions.request(CONTENT_PERMISSION).catch(() => false);
    setState({ kind: "saving" });
    try {
      let read: ExtractResult | null = null;
      if (granted) {
        const [res] = await browser.scripting
          .executeScript({ target: { tabId: page.id }, func: extractPage })
          .catch(() => []);
        read = (res?.result as ExtractResult | undefined) ?? null;
      }
      const body = pageBody(page.url, page.title, read);
      // Your name and note for the page (Tabs view) ride along, as with ⌘⇧S.
      const meta = await getTabMeta(page.url);
      const res = await quickSaveClip({
        ...body,
        ...(meta.title && { title: meta.title }),
        ...(meta.note && { note: meta.note }),
      });
      setState({ kind: "saved", duplicate: res.duplicate });
    } catch (err) {
      setState({ kind: "error", message: (err instanceof Error && err.message) || "Error" });
    }
  }

  const done = state.kind === "saved";
  return (
    <div className="mt-3 mb-2 bg-(--color-surface) border-2 border-(--color-border-hard) rounded-lg p-3 shadow-brutal">
      <div className="flex gap-3 items-start">
        {tab.favIconUrl ? (
          <img
            src={tab.favIconUrl}
            alt=""
            className="w-8 h-8 rounded border-2 border-(--color-border-hard) object-contain bg-white p-0.5 shrink-0"
          />
        ) : null}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold leading-snug line-clamp-2 m-0">{tab.title}</p>
          <p className="mt-1 mb-0 text-xs text-(--color-text-muted) truncate">{hostOf(tab.url)}</p>
        </div>
      </div>
      <button
        onClick={() => void save(tab)}
        disabled={state.kind === "saving" || done}
        className={`mt-3 w-full py-2 text-sm rounded-full font-bold border-2 ${
          state.kind === "saving" || done
            ? "bg-(--color-surface-raised) text-(--color-text-faint) cursor-default border-(--color-border-muted)"
            : "text-neon-800 bg-neon-100 dark:bg-transparent dark:text-neon-400 cursor-pointer border-(--color-border-hard) shadow-brutal-sm hover:shadow-brutal-pressed press-down"
        }`}
      >
        {state.kind === "saving"
          ? "Saving..."
          : done
            ? state.duplicate
              ? "Already in Cliphy ✓"
              : "Saved ✓"
            : "Save to Cliphy"}
      </button>
      <button
        onClick={() => requestPageImages()}
        className="mt-2 w-full py-1.5 text-xs font-bold rounded-full bg-transparent text-(--color-text) border-2 border-(--color-border-soft) cursor-pointer hover:border-(--color-border-hard)"
      >
        Save images from this page
      </button>
      {state.kind === "error" && <p className="text-red-600 text-xs mt-2 mb-0">{state.message}</p>}
    </div>
  );
}
