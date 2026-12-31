import type { Summary } from "@cliphy/shared";
import { markRead } from "./api";
import { clipRead } from "./clipEvents";

/** Marks clips read, eight at a time, telling the lists as it goes. The first error, or null. */
export async function markAllRead(clips: Summary[]): Promise<unknown> {
  let firstError: unknown = null;
  for (let i = 0; i < clips.length; i += 8) {
    const batch = clips.slice(i, i + 8);
    const results = await Promise.allSettled(batch.map((c) => markRead(c.id)));
    results.forEach((r, j) => {
      if (r.status === "fulfilled") {
        clipRead(batch[j].id, r.value.readAt ?? new Date().toISOString());
      } else firstError ??= r.reason;
    });
  }
  return firstError;
}
