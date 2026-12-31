import type { VideoDigestResponse } from "@cliphy/shared";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Dec 20 – 27", or "Dec 27 – Jan 3", from two YYYY-MM-DD days. */
export function weekRange(start: string, end: string): string {
  const [, m1, d1] = start.split("-").map(Number);
  const [, m2, d2] = end.split("-").map(Number);
  return `${MONTHS[m1 - 1]} ${d1} – ${m1 === m2 ? "" : `${MONTHS[m2 - 1]} `}${d2}`;
}

/** Videos and episodes still to save or skip. */
export function newForYou(week: VideoDigestResponse): number {
  return week.items.filter((i) => !i.keptClipId).length + (week.episodes?.length ?? 0);
}

/** What Home says under "Your week". */
export function homeWeekLine(week: VideoDigestResponse | null): string {
  const fresh = week ? newForYou(week) : 0;
  return (
    [
      week?.recap ? weekRange(week.recap.weekStart, week.recap.weekEnd) : null,
      fresh ? `${fresh} new for you` : null,
    ]
      .filter(Boolean)
      .join(" · ") || "What you saved, and what to open next"
  );
}
