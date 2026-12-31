import type { Summary } from "@cliphy/shared";

/** What a clip's live update means for the list on screen. */

const STATUS_ORDER: Record<string, number> = { pending: 0, processing: 1, completed: 2, failed: 2 };

/** Whether an update is older than what is shown: they can arrive out of order. */
export function isStale(updated: Summary, current: Summary): boolean {
  return (STATUS_ORDER[updated.status] ?? 0) < (STATUS_ORDER[current.status] ?? 0);
}

/** The update over the clip shown. Live updates can drop large columns, so a summary is kept. */
export function mergeUpdate(current: Summary, updated: Summary): Summary {
  return { ...current, ...updated, summaryJson: updated.summaryJson ?? current.summaryJson };
}

/** Whether a changed row is no longer in the Library: deleted, archived, or held only by a map. */
export function leftLibrary(row: Record<string, unknown>): boolean {
  return Boolean(row.deleted_at) || Boolean(row.archived_at) || row.saved_at === null;
}

/**
 * The list with a changed clip in it, newest first. One that isn't listed is
 * added only when it is newer than the oldest listed: a change to an older
 * clip, further down than what is loaded, doesn't bring it to the top.
 */
export function applyLiveClip(list: Summary[], updated: Summary): Summary[] {
  const at = list.findIndex((s) => s.id === updated.id);
  if (at >= 0) {
    if (isStale(updated, list[at])) return list;
    const next = [...list];
    next[at] = mergeUpdate(list[at], updated);
    return next;
  }
  const time = Date.parse(updated.createdAt);
  const before = list.findIndex((s) => Date.parse(s.createdAt) <= time);
  if (before < 0) return list.length === 0 ? [updated] : list;
  return [...list.slice(0, before), updated, ...list.slice(before)];
}
