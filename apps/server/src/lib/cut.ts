/**
 * The first `max` characters of a text, never half an emoji: Postgres refuses
 * a row, and every other row sent with it, over one.
 */
export function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}
