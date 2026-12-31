import { registerAutoArchive } from "../lib/tabs/autoArchive";
import type { ExtensionMessage, QueueMetadata, ShowToastMessage } from "@cliphy/shared";
import { extractVideoId } from "@cliphy/shared";
import type { Menus, Tabs, Runtime, Windows } from "wxt/browser";
import { signIn, signOut, isAuthenticated, getAccessToken, getUserIdFromToken } from "../lib/auth";
import { addToQueue, RateLimitError, ProRequiredError } from "../lib/api";
import { linkAccount, saveFailureReason, track } from "../lib/analytics";
import { startRealtimeSubscription, stopRealtimeSubscription } from "../lib/supabase";
import { createBackgroundClient } from "../lib/sentry";
import { OPEN_TABS_VIEW_FLAG } from "../lib/tabs/cache";
import type { OpenTabsViewMessage } from "../lib/tabs/openSignal";
import { ensureTrackingSince, forgetOpened, recordOpened } from "../lib/tabs/openedAt";
import { registerDupeInterceptor } from "../lib/tabs/interceptDupes";
import { registerActivityTracker } from "../lib/tabs/activity";
import { registerTrailTracker } from "../lib/trail/tracker";
import { runQuickSave, type QuickSaveDeps } from "../lib/save/quickSave";
import { showSaveToast, updateSaveToast, type SaveToastState } from "../lib/save/saveToast";
import { extractPage, type ExtractResult } from "../lib/tabs/extractPage";
import {
  quickSaveClip,
  pinPage as pinPageApi,
  saveImageFile,
  saveImageUrl,
  saveLink,
} from "../lib/api";
import { saveAddress, type SaveImageDeps } from "../lib/save/images";
import { runPinPage } from "../lib/save/pinPage";
import { getTabMeta } from "../lib/tabs/tabMeta";

/** Saving an image by its address, from the background (right-click). */
const imageSaveDeps: SaveImageDeps = {
  saveImageFile,
  saveImageUrl,
  saveLink,
  fetchImage: async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Request failed: ${res.status}`);
    return res.blob();
  },
};

/** Real browser wiring for ⌘⇧S (activeTab is granted by the keyboard command). */
const quickSaveDeps: QuickSaveDeps = {
  isAuthed: () => isAuthenticated(),
  async toast(tabId: number, state: SaveToastState) {
    try {
      const [updated] = await browser.scripting.executeScript({
        target: { tabId },
        func: updateSaveToast,
        args: [state],
      });
      if (updated?.result === true) return true;
      await browser.scripting.executeScript({
        target: { tabId },
        func: showSaveToast,
        args: [state],
      });
      return true;
    } catch {
      return false; // chrome://, Web Store, PDF viewer…
    }
  },
  async extract(tabId: number) {
    try {
      const [res] = await browser.scripting.executeScript({ target: { tabId }, func: extractPage });
      return (res?.result as ExtractResult | undefined) ?? null;
    } catch {
      return null;
    }
  },
  // Your name/note for the page (Tabs view) ride along: name → title, note → clip notes.
  async save(body) {
    const meta = await getTabMeta(body.url);
    return quickSaveClip({
      ...body,
      ...(meta.title && { title: meta.title }),
      ...(meta.note && { note: meta.note }),
    });
  },
  badge(tabId: number, text: string, ok: boolean) {
    void browser.action.setBadgeBackgroundColor({ tabId, color: ok ? "#65a30d" : "#dc2626" });
    void browser.action.setBadgeText({ tabId, text });
    setTimeout(() => void browser.action.setBadgeText({ tabId, text: "" }), 3000);
  },
};

const sentryScope = createBackgroundClient();

/**
 * Ask the content script for scraped metadata (title/channel/duration) of a video.
 * Returns an empty object if the tab has no content script (non-YouTube tab) or the
 * video isn't known — the queue still works with just the URL.
 */
async function getQueueMetadata(
  tabId: number | undefined,
  videoUrl: string,
): Promise<QueueMetadata> {
  if (tabId == null) return {};
  try {
    const meta = (await browser.tabs.sendMessage(tabId, {
      type: "GET_QUEUE_METADATA",
      videoUrl,
    } satisfies ExtensionMessage)) as QueueMetadata | undefined;
    return meta ?? {};
  } catch {
    return {};
  }
}

/** Fire a toast in the given tab's content script. No-op if the tab has none. */
function notifyTab(tabId: number | undefined, toast: ShowToastMessage) {
  if (tabId == null) return;
  browser.tabs.sendMessage(tabId, toast).catch(() => {
    // No content script in this tab (not a YouTube page) — badge feedback still applies.
  });
}

/** Start listening for Realtime changes if authenticated. */
async function setupRealtime() {
  const token = await getAccessToken();
  if (!token) return;

  const userId = getUserIdFromToken(token);
  if (!userId) return;

  startRealtimeSubscription(
    userId,
    {
      onChange: (summary) => {
        browser.runtime
          .sendMessage({
            type: "SUMMARY_UPDATED",
            summary,
          } satisfies ExtensionMessage)
          .catch(() => {
            // No listeners — sidepanel not open, that's fine
          });
      },
    },
    token,
  );
}

export default defineBackground(() => {
  // ── Realtime setup on startup ──────────────────────────────
  setupRealtime();

  // ── Extension icon click: open side panel ────────────────
  browser.action.onClicked.addListener(async (tab: Tabs.Tab) => {
    if (tab.id) {
      await browser.sidePanel.open({ tabId: tab.id });
    }
  });

  // ── Tab open times (Chrome doesn't expose them) ──────────
  void ensureTrackingSince().catch(() => {});
  browser.tabs.onCreated.addListener((tab: Tabs.Tab) => {
    if (tab.id != null) void recordOpened(tab.id).catch(() => {});
  });
  browser.tabs.onRemoved.addListener((tabId: number) => {
    void forgetOpened(tabId).catch(() => {});
  });

  // ── Duplicate-tab interception ───────────────────────────
  registerDupeInterceptor();
  registerAutoArchive();

  // ── Activity: tab switches + openers, for "worked on together" clusters ──
  registerActivityTracker();

  // ── Trail: closed tabs saved quietly (opt-in) ────────────
  registerTrailTracker();

  // ── Keyboard command: save this page (⌘⇧S) ───────────────
  browser.commands.onCommand.addListener((command: string, tab?: Tabs.Tab) => {
    if (command !== "save-page" || tab?.id == null) return;
    track("save_clicked", { source: "shortcut" });
    void runQuickSave({ id: tab.id, url: tab.url, title: tab.title }, quickSaveDeps);
  });

  // ── Keyboard command: pin this page (⌘⇧P) ────────────────
  browser.commands.onCommand.addListener((command: string, tab?: Tabs.Tab) => {
    if (command !== "pin-page" || tab?.id == null) return;
    void runPinPage(
      { id: tab.id, url: tab.url, title: tab.title },
      {
        isAuthed: quickSaveDeps.isAuthed,
        toast: quickSaveDeps.toast,
        meta: (url) => getTabMeta(url),
        pin: (body) => pinPageApi(body),
        badge: quickSaveDeps.badge,
      },
    );
  });

  // ── Keyboard command: open the Tabs view ─────────────────
  browser.commands.onCommand.addListener((command: string, tab?: Tabs.Tab) => {
    if (command !== "open-tabs-view") return;
    // Flag first: a panel that opens fresh mounts after the message below is
    // sent, so it reads this flag on mount instead.
    void browser.storage.session.set({ [OPEN_TABS_VIEW_FLAG]: Date.now() }).catch(() => {});
    // sidePanel.open must run inside the command's user gesture — don't await
    // anything before it when the window is known.
    const opening =
      tab?.windowId != null
        ? browser.sidePanel.open({ windowId: tab.windowId })
        : browser.windows
            .getLastFocused()
            .then((w: Windows.Window) =>
              w.id != null ? browser.sidePanel.open({ windowId: w.id }) : undefined,
            );
    void opening
      .catch(() => {})
      .then(() =>
        browser.runtime
          .sendMessage({ type: "OPEN_TABS_VIEW" } satisfies OpenTabsViewMessage)
          .catch(() => {
            // Panel not mounted yet — it picks up the session flag instead.
          }),
      );
  });

  // ── Context menu ──────────────────────────────────────────
  browser.runtime.onInstalled.addListener((details: Runtime.OnInstalledDetailsType) => {
    if (details.reason === "install") track("extension_installed");
    else if (details.reason === "update") track("extension_updated");

    // Recreated from scratch on every install and update, so ids never clash.
    void browser.contextMenus.removeAll().then(() => {
      // Any page: "Add to Cliphy" saves it, as ⌘⇧S does; on a watch page it
      // queues the video.
      browser.contextMenus.create({
        id: "add-to-cliphy",
        title: "Add to Cliphy",
        contexts: ["page"],
        documentUrlPatterns: ["http://*/*", "https://*/*"],
      });
      // An image: saved with the page it is on, which is saved as a link too.
      browser.contextMenus.create({
        id: "save-image-to-cliphy",
        title: "Save image to Cliphy",
        contexts: ["image"],
        documentUrlPatterns: ["http://*/*", "https://*/*"],
      });
      // On any YouTube video link (thumbnails, titles, sidebar): queue that video.
      // Works everywhere — search, home, channel, sidebar — without DOM injection.
      browser.contextMenus.create({
        id: "add-link-to-cliphy",
        title: "Add to Cliphy",
        contexts: ["link"],
        targetUrlPatterns: ["*://*.youtube.com/watch*", "*://*.youtube.com/shorts/*"],
      });
    });
  });

  browser.contextMenus.onClicked.addListener(async (info: Menus.OnClickData, tab?: Tabs.Tab) => {
    if (info.menuItemId !== "add-to-cliphy" && info.menuItemId !== "add-link-to-cliphy") return;

    // Link context gives us the right-clicked video; page context gives the current page.
    const url =
      info.menuItemId === "add-link-to-cliphy" ? info.linkUrl : (info.pageUrl ?? tab?.url);
    const vid = url ? extractVideoId(url) : null;
    if (!url) return;
    // Not a video: save the page as ⌘⇧S does (the menu click grants activeTab).
    if (!vid) {
      if (info.menuItemId !== "add-to-cliphy" || tab?.id == null) return;
      track("save_clicked", { source: "menu" });
      void runQuickSave({ id: tab.id, url: tab.url ?? url, title: tab.title }, quickSaveDeps);
      return;
    }

    // Pull scraped metadata (title/channel/duration) from the content script as a
    // fast-path; the server also backfills title/channel via oEmbed if these are missing.
    const metadata = await getQueueMetadata(tab?.id, url);

    track("save_clicked", { source: "menu" });
    try {
      await addToQueue({ videoUrl: url, ...metadata });
      // Flash green "+" badge for 2s on success
      await browser.action.setBadgeBackgroundColor({ color: "#e6007e" });
      await browser.action.setBadgeText({ text: "+" });
      setTimeout(() => browser.action.setBadgeText({ text: "" }), 2000);
      notifyTab(tab?.id, {
        type: "SHOW_TOAST",
        message: "Added to queue",
        linkLabel: "Open Cliphy →",
      });
    } catch (err) {
      track("save_failed", { source: "menu", reason: saveFailureReason(err) });
      // Flash red "!" badge for 3s on error
      await browser.action.setBadgeBackgroundColor({ color: "#dc2626" });
      await browser.action.setBadgeText({ text: "!" });
      setTimeout(() => browser.action.setBadgeText({ text: "" }), 3000);

      if (err instanceof RateLimitError) {
        notifyTab(tab?.id, {
          type: "SHOW_TOAST",
          message: "Monthly limit reached — upgrade to Pro",
          linkLabel: "Open Cliphy →",
          variant: "error",
        });
      } else if (err instanceof ProRequiredError) {
        notifyTab(tab?.id, {
          type: "SHOW_TOAST",
          message: "Pro plan required — upgrade to continue",
          linkLabel: "Open Cliphy →",
          variant: "error",
        });
      } else {
        notifyTab(tab?.id, { type: "SHOW_TOAST", message: "Something went wrong — try again" });
        sentryScope?.captureException(err instanceof Error ? err : new Error(String(err)));
      }
      console.error("[Cliphy] Context menu queue failed:", err);
    }
  });

  // Right-click → "Save image to Cliphy": the image, and the page as a link.
  browser.contextMenus.onClicked.addListener((info: Menus.OnClickData, tab?: Tabs.Tab) => {
    if (info.menuItemId !== "save-image-to-cliphy" || tab?.id == null || !info.srcUrl) return;
    track("save_clicked", { source: "menu_image" });
    void runQuickSave(
      { id: tab.id, url: tab.url ?? info.pageUrl, title: tab.title },
      quickSaveDeps,
      {
        image: {
          src: info.srcUrl,
          save: (src, pageUrl) => saveAddress(src, imageSaveDeps, { pageUrl, imagesOnly: true }),
        },
      },
    );
  });

  // ── Message handling ──────────────────────────────────────
  browser.runtime.onMessage.addListener(
    (
      message: unknown,
      sender: Runtime.MessageSender,
      sendResponse: (response: unknown) => void,
    ) => {
      const msg = message as ExtensionMessage;

      switch (msg.type) {
        case "VIDEO_DETECTED":
          return false; // No async response needed

        case "ADD_TO_QUEUE": {
          const tabId = sender.tab?.id;
          (async () => {
            track("save_clicked", { source: "button" });
            const authed = await isAuthenticated();
            if (!authed) {
              track("save_failed", { source: "button", reason: "signed_out" });
              sendResponse({ success: false, error: "Not authenticated" });
              return;
            }

            // Respond before the API call — the service worker can be killed mid-flight
            // causing the port to close and the content script to show a false "Reload" error.
            // The sidepanel picks up queued items via realtime subscription regardless.
            sendResponse({ success: true });

            try {
              await addToQueue({
                videoUrl: msg.videoUrl,
                videoTitle: msg.videoTitle,
                videoChannel: msg.videoChannel,
                videoDurationSeconds: msg.videoDurationSeconds,
              });
            } catch (err) {
              track("save_failed", { source: "button", reason: saveFailureReason(err) });
              console.error("[Cliphy] addToQueue failed:", err);
              const message = err instanceof Error ? err.message : String(err);
              if (tabId != null && err instanceof RateLimitError) {
                browser.tabs.sendMessage(tabId, {
                  type: "SHOW_TOAST",
                  message: "Monthly limit reached — upgrade to Pro",
                  linkLabel: "Open Cliphy →",
                  variant: "error",
                } satisfies import("@cliphy/shared").ShowToastMessage);
              } else if (tabId != null && err instanceof ProRequiredError) {
                browser.tabs.sendMessage(tabId, {
                  type: "SHOW_TOAST",
                  message: "Pro plan required — upgrade to continue",
                  linkLabel: "Open Cliphy →",
                  variant: "error",
                } satisfies import("@cliphy/shared").ShowToastMessage);
              } else if (message === "Video already queued" && tabId != null) {
                browser.tabs.sendMessage(tabId, {
                  type: "SHOW_TOAST",
                  message: "Already in your queue",
                } satisfies import("@cliphy/shared").ShowToastMessage);
              } else {
                sentryScope?.captureException(err instanceof Error ? err : new Error(message));
              }
            }
          })();
          return true;
        }

        case "SIGN_IN":
          track("sign_in_started", { method: "google" });
          signIn()
            .then(() => {
              linkAccount();
              track("sign_in_completed", { method: "google" });
              setupRealtime();
              sendResponse({ success: true });
            })
            .catch((err: Error) => {
              track("sign_in_failed", {
                method: "google",
                reason: /cancel|not approve/i.test(err.message) ? "cancelled" : "error",
              });
              sendResponse({ success: false, error: err.message });
            });
          return true;

        case "SIGN_OUT":
          stopRealtimeSubscription();
          signOut()
            .then(() => sendResponse({ success: true }))
            .catch((err: Error) => sendResponse({ success: false, error: err.message }));
          return true;

        case "SETUP_REALTIME":
          setupRealtime()
            .then(() => sendResponse({ success: true }))
            .catch((err: Error) => sendResponse({ success: false, error: err.message }));
          return true;

        case "OPEN_SIDEPANEL": {
          const tabId = sender.tab?.id;
          if (tabId) {
            browser.sidePanel.open({ tabId }).catch(() => {});
          }
          sendResponse({ success: true });
          return false;
        }
      }

      return false;
    },
  );
});
