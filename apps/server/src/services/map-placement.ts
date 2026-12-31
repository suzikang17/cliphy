/** Which of a map's ideas each new item belongs to, as the model answered. */
export function parsePlacement(
  raw: string,
  refCount: number,
  keys: ReadonlySet<string>,
): Map<number, string> {
  const placed = new Map<number, string>();
  let items: unknown;
  try {
    items = (JSON.parse(raw) as { items?: unknown }).items;
  } catch {
    return placed;
  }
  if (!Array.isArray(items)) return placed;
  for (const i of items as { item?: unknown; idea?: unknown }[]) {
    const ref = Number(i?.item);
    const key = String(i?.idea);
    if (Number.isInteger(ref) && ref >= 1 && ref <= refCount && keys.has(key)) placed.set(ref, key);
  }
  return placed;
}
