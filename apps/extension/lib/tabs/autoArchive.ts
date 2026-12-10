import { organizeTabs, summarizeTabContext } from "../api";
import type { Tabs } from "wxt/browser";
import { loadOrganizerState, getCachedExtract, saveAssignments } from "./cache";
import { mergeGroups } from "./organize";
import { toOpenTab, type OpenTab } from "./types";
import { loadOpenedTimes } from "./openedAt";
import { extractPage } from "./extractPage";
import { undoIntercept } from "./interceptDupes";

export const ARCHIVE_SETTINGS = "tabs:archive:settings";
export const ARCHIVE_PREFIX = "tabs:archive:entry:";
export const OPEN_BACKUP = "tabs:archive:open";
const ALARM = "cliphy-tab-archive";
export interface ArchivePage {
  url: string;
  title: string;
  openedAt?: number;
  firstRecordedAt: number;
  lastAccessed: number;
  excerpt?: string;
}
export interface ArchiveEntry {
  id: string;
  label: string;
  savedAt: number;
  pages: ArchivePage[];
  summary: string;
  closedUrls: string[];
}
export interface ArchiveSettings {
  enabled: boolean;
  days: number;
}
export function eligibleForArchive(tab: Tabs.Tab, days: number, now: number): boolean {
  const accessed = (tab as Tabs.Tab & { lastAccessed?: number }).lastAccessed;
  return (
    !!tab.id &&
    /^https?:\/\//.test(tab.url ?? "") &&
    !tab.active &&
    !tab.pinned &&
    !tab.audible &&
    !tab.incognito &&
    !!accessed &&
    now - accessed > days * 86_400_000
  );
}
export async function archiveSettings(): Promise<ArchiveSettings> {
  const raw = (await browser.storage.local.get(ARCHIVE_SETTINGS))[ARCHIVE_SETTINGS];
  return {
    enabled: raw?.enabled === true,
    days: [1, 3, 7, 14, 30].includes(raw?.days) ? raw.days : 7,
  };
}
export async function listArchives(): Promise<ArchiveEntry[]> {
  const all = await browser.storage.local.get(null);
  return Object.entries(all)
    .filter(([key]) => key.startsWith(ARCHIVE_PREFIX))
    .map(([, value]) => value as ArchiveEntry)
    .sort((a, b) => b.savedAt - a.savedAt);
}
export async function restoreArchive(entry: ArchiveEntry): Promise<void> {
  // Keep the record even after restoring. Explicit reopen bypasses automatic dedupe.
  for (const page of entry.pages) await undoIntercept(page.url);
}
let running: Promise<number> | null = null;
export function runAutoArchive(): Promise<number> {
  if (!running)
    running = archivePass().finally(() => {
      running = null;
    });
  return running;
}
async function archivePass(): Promise<number> {
  const now = Date.now();
  const raw = ((await browser.tabs.query({})) as Tabs.Tab[]).filter((t) => !t.incognito);
  const settings = await archiveSettings();
  const { opened } = await loadOpenedTimes();
  const previous = (await browser.storage.local.get(OPEN_BACKUP))[OPEN_BACKUP] as
    | ArchivePage[]
    | undefined;
  const backup = raw
    .filter((t) => /^https?:\/\//.test(t.url ?? ""))
    .map((t) => ({
      url: t.url!,
      title: t.title || t.url!,
      openedAt: opened[t.id!],
      firstRecordedAt: previous?.find((p) => p.url === t.url)?.firstRecordedAt ?? now,
      lastAccessed: (t as Tabs.Tab & { lastAccessed?: number }).lastAccessed ?? 0,
    }));
  // A storage failure must abort cleanup, never silently discard the recovery trail.
  await browser.storage.local.set({ [OPEN_BACKUP]: backup });
  if (!settings.enabled) return 0;
  const candidates = raw.filter((t) => eligibleForArchive(t, settings.days, now));
  const tabs = candidates.map(toOpenTab).filter((t): t is OpenTab => t !== null);
  const state = await loadOrganizerState(tabs.map((t) => t.url));
  // Refresh grouping even when the Tabs panel has not been opened recently.
  for (let i = 0; i < tabs.length; i += 60) {
    const batch = tabs.slice(i, i + 60);
    try {
      const result = await organizeTabs(
        await Promise.all(
          batch.map(async (t) => {
            const extract = await getCachedExtract(t.url);
            return {
              key: String(t.id),
              url: t.url,
              title: t.title,
              ...(extract &&
                "text" in extract && { text: extract.text, description: extract.description }),
            };
          }),
        ),
      );
      const assignments: typeof state.assignments = {};
      for (const tab of batch) {
        const assignment = result.assignments[String(tab.id)];
        if (assignment) assignments[tab.url] = assignment;
      }
      Object.assign(state.assignments, assignments);
      await saveAssignments(assignments, []);
    } catch {
      /* Existing groups or site labels remain available offline. */
    }
  }
  const groups = mergeGroups(tabs, state);
  let closed = 0;
  for (const group of groups) {
    const pages: ArchivePage[] = [];
    for (const tab of group.tabs) {
      let result = await getCachedExtract(tab.url);
      try {
        if (
          !tab.discarded &&
          (await browser.permissions.contains({
            permissions: ["scripting"],
            origins: [`${new URL(tab.url).origin}/*`],
          }))
        ) {
          const [read] = await browser.scripting.executeScript({
            target: { tabId: tab.id },
            func: extractPage,
          });
          result = read?.result ?? result;
        }
      } catch {
        /* Cached text or titles still give a useful recovery record. */
      }
      if (result && "skipped" in result) continue;
      pages.push({
        ...backup.find((p) => p.url === tab.url)!,
        ...(result &&
          "text" in result && { excerpt: (result.description || result.text).slice(0, 600) }),
      });
    }
    if (!pages.length) continue;
    const entry: ArchiveEntry = {
      id: crypto.randomUUID(),
      label: group.label,
      savedAt: now,
      pages,
      closedUrls: [],
      summary: `Possible context: ${group.label}. ${pages
        .slice(0, 3)
        .map((p) => p.title)
        .join(
          " · ",
        )}. Grouped from saved classifications or website; review the page excerpts below.`,
    };
    try {
      const result = await summarizeTabContext(
        pages.slice(0, 60).map((p) => ({ url: p.url, title: p.title, text: p.excerpt })),
      );
      entry.summary = result.summary;
    } catch {
      /* Clearly labeled local fallback above. */
    }
    const key = ARCHIVE_PREFIX + entry.id;
    await browser.storage.local.set({ [key]: entry });
    for (const tab of group.tabs) {
      if (!pages.some((p) => p.url === tab.url)) continue;
      try {
        const current = await browser.tabs.get(tab.id);
        if (current.url !== tab.url || !eligibleForArchive(current, settings.days, Date.now()))
          continue;
        // Recheck the toggle immediately before a destructive operation.
        if (!(await archiveSettings()).enabled) break;
        await browser.tabs.remove(tab.id);
        entry.closedUrls.push(tab.url);
        closed++;
      } catch {
        /* Already closed or no longer accessible; record remains. */
      }
    }
    await browser.storage.local.set({ [key]: entry });
  }
  if (closed) {
    const url = browser.runtime.getURL("/archive.html");
    if (!((await browser.tabs.query({})) as Tabs.Tab[]).some((t) => t.url === url))
      await browser.tabs.create({ url, active: false });
  }
  return closed;
}
export function registerAutoArchive(): void {
  browser.alarms.create(ALARM, { periodInMinutes: 60 });
  browser.alarms.onAlarm.addListener((alarm: { name: string }) => {
    if (alarm.name === ALARM) void runAutoArchive().catch(console.error);
  });
  browser.runtime.onMessage.addListener((message: unknown) => {
    if ((message as { type?: string })?.type === "ARCHIVE_NOW") return runAutoArchive();
  });
  void runAutoArchive().catch(console.error);
}
