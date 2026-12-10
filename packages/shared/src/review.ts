import type { Summary } from "./types";
export interface ClipReview {
  clip_id: string;
  state: "planned" | "done" | "later";
  next_step: string;
  revisit_at: string | null;
}
export function reviewQueue(
  clips: Summary[],
  reviews: ClipReview[],
  now = Date.now(),
): { clip: Summary; review?: ClipReview; reason: string }[] {
  const byId = new Map(reviews.map((r) => [r.clip_id, r]));
  return clips
    .filter((c) => {
      const r = byId.get(c.id);
      return (
        c.status === "completed" &&
        r?.state !== "done" &&
        !(r?.revisit_at && Date.parse(r.revisit_at) > now)
      );
    })
    .sort((a, b) => {
      const score = (c: Summary) =>
        (byId.get(c.id)?.next_step ? 100 : 0) +
        (c.category === "idea" ? 20 : 0) +
        (c.summaryJson?.actionItems?.length ? 10 : 0);
      return score(b) - score(a) || Date.parse(a.createdAt) - Date.parse(b.createdAt);
    })
    .slice(0, 3)
    .map((clip) => ({
      clip,
      review: byId.get(clip.id),
      reason: byId.get(clip.id)?.next_step
        ? "You already picked a next step"
        : clip.category === "idea"
          ? "An idea you could test"
          : clip.summaryJson?.actionItems?.length
            ? "Includes an action you can try"
            : "An older save worth a decision",
    }));
}
