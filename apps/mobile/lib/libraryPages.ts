import type { Summary } from "@cliphy/shared";

// Paging the Library: pages are by offset, newest first. A clip saved while
// you scroll shifts the offsets by one, so a page can repeat a clip already
// shown: it is dropped by id.

export const PAGE_SIZE = 30;

/** The next page added below what is shown, without repeats. */
export function appendPage(shown: Summary[], page: Summary[]): Summary[] {
  const ids = new Set(shown.map((c) => c.id));
  return [...shown, ...page.filter((c) => !ids.has(c.id))];
}

/**
 * A fresh first page (pull to refresh, a clip saved or finished) put in
 * place of the top of the list, keeping what was scrolled to below it.
 * When the first page is the whole list, it is the list.
 */
export function replaceFirstPage(shown: Summary[], first: Summary[], more: boolean): Summary[] {
  if (!more || first.length === 0) return first;
  const ids = new Set(first.map((c) => c.id));
  const at = (c: Summary) => c.savedAt ?? c.createdAt;
  const oldest = at(first[first.length - 1]);
  return [...first, ...shown.filter((c) => !ids.has(c.id) && at(c) < oldest)];
}

/** Whether a scroll position is near enough the end to load the next page. */
export function nearEnd(
  e: {
    layoutMeasurement: { height: number };
    contentOffset: { y: number };
    contentSize: { height: number };
  },
  margin = 800,
): boolean {
  return e.layoutMeasurement.height + e.contentOffset.y >= e.contentSize.height - margin;
}

/**
 * What a live change to a clip means for the Library. A map adds hundreds of
 * clips that only it holds (`saved_at` null): those change nothing here,
 * unless one is on the list, which means it was just taken out of the Library.
 * No `saved_at` at all is a server from before the column: everything counts.
 */
export function libraryChange(
  payload: { eventType: string; new: unknown; old: unknown },
  listed: (id: string) => boolean = () => false,
): "remove" | "refetch" | "ignore" {
  if (payload.eventType === "DELETE") return "remove";
  const row = payload.new as { id?: string; saved_at?: string | null } | null;
  if (row?.saved_at !== null) return "refetch";
  return row.id && listed(row.id) ? "remove" : "ignore";
}

/** `fn` at once, then at most once per `ms` however often it is asked for. */
export function grouped(fn: () => void, ms = 1000): { run: () => void; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let again = false;
  function go() {
    again = false;
    timer = setTimeout(() => {
      timer = null;
      if (again) go();
    }, ms);
    fn();
  }
  return {
    run: () => {
      if (timer) again = true;
      else go();
    },
    cancel: () => {
      if (timer) clearTimeout(timer);
      timer = null;
      again = false;
    },
  };
}
