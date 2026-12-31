import { isReddit } from "@cliphy/shared";
import { jobs } from "../lib/jobs.js";
import { supabase } from "../lib/supabase.js";

/** A clip's row as the database holds it. */
export type ClipRow = Record<string, unknown> & { id: string; user_id: string };

/**
 * Start the full read of a clip that has no summary yet: a video is
 * summarized, a post is read again with its photos and thread, then
 * summarized. Never counts against the month (ADR 0080).
 *
 * "done": it has a summary, or is a kind this doesn't read. "running": it is
 * being read now. Two calls at once start one read: the update below only
 * takes a clip that nobody else has taken.
 *
 * `again`: a post, an article or a Reddit thread read once more. Its summary stays until there is a new one.
 */
export async function readInFull(
  row: ClipRow,
  again = false,
): Promise<"started" | "running" | "done"> {
  if ((row.summary_json && !again) || row.enrichment_tier === "metadata") return "done";
  const videoId = row.source_type === "youtube" ? (row.youtube_video_id as string | null) : null;
  // A map's Reddit post has yet to have its comments read, and a comment its summary.
  const reddit = isReddit({ sourceType: "web", sourceUrl: row.source_url as string | undefined });
  if (!videoId && row.source_type !== "tweet" && !(row.source_type === "web" && (again || reddit)))
    return "done";
  if (row.status === "pending" || row.status === "processing") return "running";

  const take = supabase
    .from("clips")
    .update({
      status: videoId ? "pending" : "processing",
      error_message: null,
      error_category: null,
    })
    .eq("id", row.id)
    .in("status", ["completed", "failed"]);
  const { data: taken, error } = await (again ? take : take.is("summary_json", null)).select("id");
  if (error) throw new Error(`Could not start reading ${row.id}: ${error.message}`);
  if (!taken?.length) return "running";

  try {
    // No event id: the update above is what keeps this to one run, and an id
    // already used would start nothing after a failed read.
    await jobs.send(
      videoId
        ? {
            name: "video/summarize.requested",
            data: {
              summaryId: row.id,
              videoId,
              videoTitle: (row.video_title as string | null) ?? "Untitled Video",
              userId: row.user_id,
              counted: false,
            },
          }
        : {
            name: "clip/extract.requested",
            data: {
              clipId: row.id,
              // With no text to fall back on, a failed read is a failed clip.
              ...(row.content ? { keep: true } : {}),
              ...(again && { again: true }),
            },
          },
    );
  } catch (err) {
    // Nothing will read it: put it back, so asking again can.
    await supabase
      .from("clips")
      .update({
        status: row.status,
        error_message: row.error_message ?? null,
        error_category: row.error_category ?? null,
      })
      .eq("id", row.id);
    throw err;
  }
  return "started";
}

/** The row as it stands once `readInFull` has started a read. */
export function nowReading<T extends Record<string, unknown>>(row: T): T {
  return {
    ...row,
    status: row.source_type === "youtube" ? "pending" : "processing",
    error_message: null,
  };
}
