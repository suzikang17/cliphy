// When the Library offers a copied link, and which link it saves. Kept apart
// from lib/clipboard so it can be tested without the phone.

/** After you add or skip the offer, the Library does not offer again for this long. */
export const QUIET_AFTER_ANSWER_MS = 15 * 60_000;

/** Whether to offer the copied link, from what the phone can say without reading it. */
export function shouldOffer(o: {
  hasLink: boolean;
  answeredAt: number | null;
  now: number;
}): boolean {
  if (!o.hasLink) return false;
  return o.answeredAt === null || o.now - o.answeredAt >= QUIET_AFTER_ANSWER_MS;
}

/** The first web link in pasted text, or null. */
export function linkIn(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s<>"']+/i);
  return m ? m[0].replace(/[).,;:!?]+$/, "") : null;
}
