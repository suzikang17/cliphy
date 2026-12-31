import { supabase } from "./supabase.js";

/**
 * Clips in the Library. A clip with no `saved_at` is held only by a map
 * (ADR 0080) and must not show in, or be counted by, any list, search, count
 * or tag vocabulary: start all of those here, never at `from("clips")`.
 */
export function libraryClips<Columns extends string = "*">(
  columns?: Columns,
  options?: { count?: "exact"; head?: boolean },
) {
  return supabase
    .from("clips")
    .select((columns ?? "*") as Columns, options)
    .not("saved_at", "is", null);
}
