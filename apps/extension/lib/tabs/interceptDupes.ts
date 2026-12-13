import { activateTab } from "./activate";
import type { Tabs } from "wxt/browser";
import { decideIntercept, interceptKey } from "./dedupe";
import { showDupeToast } from "./dupeToast";
import { isWebUrl, toOpenTab, type OpenTab } from "./types";

// Background-side duplicate interception. A *newly created* tab that lands on a
// page already open elsewhere is closed; foreground ones switch you to the
// existing copy. Only tabs created already pointing at a web page count (a link,
// another app): an address typed into a blank new tab is the user going there
// on purpose. Only a tab's first web URL is checked — navigating an existing
// tab is never intercepted. All local: no network, so it's instant.

export const DEDUPE_ENABLED_KEY = "tabs:dedupe:enabled"; // storage.local, default on
const NEW_PREFIX = "tabs:dedupe:new:"; // storage.session, tabId → createdAt
const BYPASS_KEY = "tabs:dedupe:bypass"; // storage.session, [{ url, until }]
export const LAST_INTERCEPT_KEY = "tabs:dedupe:last"; // storage.session, for the panel's Undo

const NEW_TAB_TTL_MS = 5 * 60_000;
/** storage.session is wiped when the browser starts, so a missing value means a new browser session. */
const SESSION_START_KEY = "tabs:dedupe:sessionStart";
/** The browser restores its tabs at startup — those are never "new" duplicates. */
export const RESTORE_GRACE_MS = 60_000;
const BYPASS_TTL_MS = 30_000;

export interface LastIntercept {
  url: string;
  title: string;
  at: number;
}

export async function isDedupeEnabled(): Promise<boolean> {
  const r = await browser.storage.local.get(DEDUPE_ENABLED_KEY);
  return r?.[DEDUPE_ENABLED_KEY] !== false;
}

export async function setDedupeEnabled(enabled: boolean): Promise<void> {
  await browser.storage.local.set({ [DEDUPE_ENABLED_KEY]: enabled });
}

async function activeBypass(now: number): Promise<{ url: string; until: number }[]> {
  const r = await browser.storage.session.get(BYPASS_KEY);
  const list = (r?.[BYPASS_KEY] as { url: string; until: number }[] | undefined) ?? [];
  return list.filter((b) => b.until > now);
}

/** Undo: reopen the closed duplicate, and let it through for a moment. */
export async function undoIntercept(url: string): Promise<void> {
  const now = Date.now();
  const key = interceptKey(url);
  if (key) {
    const list = await activeBypass(now);
    await browser.storage.session.set({
      [BYPASS_KEY]: [...list, { url: key, until: now + BYPASS_TTL_MS }],
    });
  }
  await browser.storage.session.remove(LAST_INTERCEPT_KEY);
  await browser.tabs.create({ url });
}

/** In-memory guard against redirect bursts firing onUpdated twice for one tab. */
const checking = new Set<number>();
/**
 * New-tab flags kept in memory too: onCreated's storage write is async, and for a
 * tab opened straight to a URL, onUpdated can fire before it lands. Session
 * storage is the fallback for when the worker slept between the two events.
 */
const newTabs = new Map<number, number>();
let sessionStart: Promise<number> = Promise.resolve(0);

export function registerDupeInterceptor(): void {
  sessionStart = browser.storage.session
    .get(SESSION_START_KEY)
    .then((r: Record<string, unknown> | undefined) => {
      const v = r?.[SESSION_START_KEY];
      if (typeof v === "number") return v;
      const now = Date.now();
      void browser.storage.session.set({ [SESSION_START_KEY]: now }).catch(() => {});
      return now;
    })
    .catch(() => 0);
  browser.tabs.onCreated.addListener((tab: Tabs.Tab) => {
    // A blank new tab (⌘T) has no web address yet; whatever is typed into it is
    // deliberate, so it is never treated as a duplicate.
    if (tab.id != null && isWebUrl(tab.pendingUrl ?? tab.url)) {
      newTabs.set(tab.id, Date.now());
      void browser.storage.session.set({ [`${NEW_PREFIX}${tab.id}`]: Date.now() }).catch(() => {});
    }
  });
  browser.tabs.onRemoved.addListener((tabId: number) => {
    newTabs.delete(tabId);
    void browser.storage.session.remove(`${NEW_PREFIX}${tabId}`).catch(() => {});
  });
  browser.tabs.onUpdated.addListener(
    (tabId: number, change: Tabs.OnUpdatedChangeInfoType, tab: Tabs.Tab) => {
      // Wait for the final loaded address: a redirect/login URL is not page identity.
      if (change.status !== "complete" || !isWebUrl(tab.url) || checking.has(tabId)) return;
      checking.add(tabId);
      void checkNewTab(tabId, tab)
        .catch(() => {})
        .finally(() => checking.delete(tabId));
    },
  );
  browser.runtime.onMessage.addListener((msg: unknown) => {
    const m = msg as { type?: string; url?: string };
    if (m?.type === "DEDUPE_UNDO" && typeof m.url === "string") void undoIntercept(m.url);
  });
}

async function checkNewTab(tabId: number, tab: Tabs.Tab): Promise<void> {
  const flagKey = `${NEW_PREFIX}${tabId}`;
  let createdAt = newTabs.get(tabId);
  if (createdAt === undefined) {
    const flag = await browser.storage.session.get(flagKey);
    createdAt = flag?.[flagKey] as number | undefined;
  }
  if (!createdAt) return; // not a new tab — a navigation of an existing one
  // Only the first web URL counts.
  newTabs.delete(tabId);
  await browser.storage.session.remove(flagKey);
  const now = Date.now();
  if (now - createdAt > NEW_TAB_TTL_MS) return;
  if (now - (await sessionStart) < RESTORE_GRACE_MS) return; // session restore, not a new tab

  const newTab = toOpenTab(tab);
  if (!newTab) return;
  const [enabled, bypass, all] = await Promise.all([
    isDedupeEnabled(),
    activeBypass(now),
    browser.tabs.query({}),
  ]);
  const allTabs = all
    .map((t: Tabs.Tab) => toOpenTab(t))
    .filter((t: OpenTab | null): t is OpenTab => t !== null);

  const decision = decideIntercept({
    newTab,
    allTabs,
    enabled,
    bypass: bypass.map((b: { url: string }) => b.url),
  });
  if (decision.action === "none") return;

  const { existing } = decision;
  // Navigation can change while storage or querying is in flight. Check before
  // switching, so you're never taken away from a tab that has moved on.
  if (!(await bothStillOn(tabId, existing.id, newTab.url))) return;
  if (decision.action === "switch") {
    // Never carry a tab between windows for you: if its window won't come
    // forward, leave the new tab open where you are.
    if (!(await activateTab(existing, newTab.windowId, { move: false }))) return;
    // And again after focusing, which takes a moment.
    if (!(await bothStillOn(tabId, existing.id, newTab.url))) return;
  }
  await browser.tabs.remove(tabId);

  const last: LastIntercept = { url: newTab.url, title: newTab.title, at: now };
  await browser.storage.session.set({ [LAST_INTERCEPT_KEY]: last });

  if (decision.action === "switch") {
    // Best-effort on-page toast with Undo; needs the optional page permission.
    await browser.scripting
      ?.executeScript({ target: { tabId: existing.id }, func: showDupeToast, args: [newTab.url] })
      .catch(() => {});
  }
}

/** Whether the new tab and the existing copy both still show `url`. */
async function bothStillOn(tabId: number, existingId: number, url: string): Promise<boolean> {
  const [current, target] = await Promise.all([
    browser.tabs.get(tabId),
    browser.tabs.get(existingId),
  ]);
  const key = interceptKey(url);
  return interceptKey(current.url ?? "") === key && interceptKey(target.url ?? "") === key;
}
