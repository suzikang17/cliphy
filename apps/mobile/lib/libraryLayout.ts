import { clock } from "./voiceNote";

export { feedColumns } from "@cliphy/shared";

/** The kind of note, as the line under its card shows it. */
export function noteBadge(sourceType: string, seconds?: unknown): string {
  if (sourceType !== "voice") return "📝";
  return typeof seconds === "number" ? `🎙️ ${clock(seconds)}` : "🎙️";
}
