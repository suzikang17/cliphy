import type { AccountMap, CreatorChecks } from "@cliphy/shared";
import { shortDate } from "./maps";

/** Whether this creator is checked for new posts, how often, and when last. */
export function checksLine(
  map: Pick<AccountMap, "followed" | "checkedAt">,
  checks: CreatorChecks | undefined,
  now: Date = new Date(),
): string {
  if (!map.followed) return "Not checked for new posts";
  if (checks === "off") return "Checks are off in Settings";
  const last = shortDate(map.checkedAt ?? null, now);
  return `Checked ${checks ?? "daily"}${last ? ` · last ${last}` : ""}`;
}

/** "3 new", or nothing when none are (or the server doesn't say yet). */
export function newLabel(map: { newCount?: number }): string | undefined {
  return map.newCount ? `${map.newCount} new` : undefined;
}
