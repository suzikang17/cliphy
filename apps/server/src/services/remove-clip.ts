import { supabase } from "../lib/supabase.js";

/**
 * Take a clip out of the Library when a map links it: it goes back to being
 * only the map's, without what she added, so the map stays whole. False when
 * no map does, and the caller deletes it as usual.
 */
export async function giveBackToMap(userId: string, clipId: string): Promise<boolean> {
  const { data: items, error } = await supabase
    .from("account_map_items")
    .select("map_id")
    .eq("clip_id", clipId)
    .limit(1);
  if (error) throw new Error(`Could not look up the clip's maps: ${error.message}`);
  if (!items?.length) return false;

  const { data: given, error: updateError } = await supabase
    .from("clips")
    .update({
      saved_at: null,
      tags: [],
      suggested_tags: [],
      user_notes: null,
      archived_at: null,
      embedding: null,
    })
    .eq("id", clipId)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .select("id");
  if (!updateError) return Boolean(given?.length);
  if (updateError.code !== "23505") {
    throw new Error(`Could not remove the clip: ${updateError.message}`);
  }

  // Another unsaved clip of the same video or post is there already, and only
  // one may be: the maps link that one, and this one is deleted.
  const { data: clip } = await supabase
    .from("clips")
    .select("source_type, external_id")
    .eq("id", clipId)
    .single();
  const { data: other } = await supabase
    .from("clips")
    .select("id")
    .eq("user_id", userId)
    .eq("source_type", clip?.source_type)
    .eq("external_id", clip?.external_id)
    .is("saved_at", null)
    .is("deleted_at", null)
    .maybeSingle();
  if (!other) throw new Error(`Could not remove the clip: ${updateError.message}`);
  const { error: linkError } = await supabase
    .from("account_map_items")
    .update({ clip_id: other.id })
    .eq("clip_id", clipId);
  if (linkError) throw new Error(`Could not remove the clip: ${linkError.message}`);
  return false;
}
