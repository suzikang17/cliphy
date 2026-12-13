import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Summary } from "@cliphy/shared";

// The Library as last loaded, kept on the phone so the app opens on it at
// once; the server's answer replaces it a moment later. One copy per account.

const KEY_PREFIX = "library:cache:v1:";
/** A card's worth of clips; the rest arrive with the server's answer. */
const KEEP = 200;

/** Image clips carry signed links that expire in an hour; an old copy shows them as missing. */
const MAX_AGE_MS = 50 * 60_000;

interface Cached {
  at: number;
  items: Summary[];
}

export async function readLibraryCache(
  userId: string,
  now = Date.now(),
): Promise<Summary[] | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY_PREFIX + userId);
    if (!raw) return null;
    const cached = JSON.parse(raw) as Cached;
    if (!Array.isArray(cached?.items)) return null;
    // Past the links' life, keep the list but drop the expired image links.
    if (now - cached.at > MAX_AGE_MS) {
      return cached.items.map((i) =>
        i.sourceType === "image" ? { ...i, heroImageUrl: undefined } : i,
      );
    }
    return cached.items;
  } catch {
    return null;
  }
}

export async function writeLibraryCache(
  userId: string,
  items: Summary[],
  now = Date.now(),
): Promise<void> {
  const value: Cached = { at: now, items: items.slice(0, KEEP) };
  await AsyncStorage.setItem(KEY_PREFIX + userId, JSON.stringify(value)).catch(() => {});
}

export async function clearLibraryCache(userId: string): Promise<void> {
  await AsyncStorage.removeItem(KEY_PREFIX + userId).catch(() => {});
}
