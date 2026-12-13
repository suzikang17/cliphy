import { clock } from "./voiceNote";

/** Columns for a width: two on a phone, more in a wide window (the Mac app, a tablet). */
export function feedColumns(width: number): number {
  if (width >= 1400) return 5;
  if (width >= 1100) return 4;
  if (width >= 760) return 3;
  return 2;
}

/** The kind of note, as the line under its card shows it. */
export function noteBadge(sourceType: string, seconds?: unknown): string {
  if (sourceType !== "voice") return "📝";
  return typeof seconds === "number" ? `🎙️ ${clock(seconds)}` : "🎙️";
}
