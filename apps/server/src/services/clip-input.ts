import type { ClipInput } from "./map-ai.js";

/** What a saved clip says, short: for grouping the library, and for the week. */

export interface TopicClipRow {
  id: string;
  source_type: string | null;
  video_title: string | null;
  author: string | null;
  video_channel: string | null;
  content: string | null;
  excerpt: string | null;
  summary_json: {
    summary?: string;
    tldr?: string;
    keyPoints?: string[];
    lesson?: { lesson?: string };
  } | null;
  saved_at: string;
}

export const TOPIC_CLIP_COLUMNS =
  "id,source_type,video_title,author,video_channel,content,excerpt,summary_json,saved_at";

const firstLine = (text: string | null) => text?.trim().split("\n")[0]?.slice(0, 120) || null;

/** What a clip says, short, for grouping. */
export function clipInput(row: TopicClipRow, ref: number): ClipInput {
  const s = row.summary_json;
  const text =
    s?.lesson?.lesson ||
    s?.summary ||
    s?.tldr ||
    (s?.keyPoints ?? []).slice(0, 3).join(" ") ||
    row.excerpt ||
    row.content ||
    "";
  return {
    ref,
    kind: row.source_type ?? "clip",
    // A saved post's title is its author: what it says goes first.
    title:
      (row.source_type === "tweet" ? firstLine(row.content) : null) ||
      row.video_title ||
      firstLine(row.content) ||
      "Untitled",
    author: row.author || row.video_channel,
    text: typeof text === "string" ? text : "",
  };
}
