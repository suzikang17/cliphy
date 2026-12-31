import { jobs } from "../lib/jobs.js";
import { supabase } from "../lib/supabase.js";
import { nowReading, readInFull, type ClipRow } from "./read-in-full.js";

// Saving a clip a map already holds (ADR 0080): it is marked saved, not added
// a second time, and takes nothing from the month's count.

/**
 * What a clip gets once it is saved: a summary if it has none (tags and an
 * embedding follow it), else its tags and embedding now. Answers the row as
 * it then stands.
 */
export async function afterSave(row: ClipRow): Promise<ClipRow> {
  if (!row.summary_json) {
    return (await readInFull(row)) === "started" ? nowReading(row) : row;
  }
  await jobs.send({ name: "clip/embed.requested", data: { clipId: row.id, tag: true } });
  return row;
}

/**
 * Save the video or post if a map holds it unsaved. Null when none does, and
 * the caller saves it as usual.
 */
export async function promote(
  userId: string,
  sourceType: string,
  externalId: string,
  note?: string,
): Promise<ClipRow | null> {
  const { data, error } = await supabase.rpc("save_unsaved_clip", {
    p_user_id: userId,
    p_source_type: sourceType,
    p_external_id: externalId,
  });
  if (error) throw new Error(`Could not save the clip: ${error.message}`);
  let row = (data as ClipRow[] | null)?.[0];
  if (!row) return null;
  if (note) {
    const { error: noteError } = await supabase
      .from("clips")
      .update({ user_notes: note })
      .eq("id", row.id);
    if (noteError) throw new Error(`Could not save the note: ${noteError.message}`);
    row = { ...row, user_notes: note };
  }
  return afterSave(row);
}
