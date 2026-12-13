import AsyncStorage from "@react-native-async-storage/async-storage";
import { shareStore, type QueuedShare } from "../modules/cliphy-share-store";
import { apiFetch } from "./api";

// The fast share sheet (iOS). The share extension saves a link or an image by
// itself, so sharing never opens the app. For that it needs a key that may
// only save (scope "share"), made here once per account and handed over
// through the shared App Group. What it couldn't send waits there for the app.

const OWNER_KEY = "shareSheet:owner"; // which account the extension's key belongs to
const KEY_ID = "shareSheet:keyId"; // to revoke it on sign-out
export const SHARE_KEY_NAME = "iPhone share sheet";

export interface ShareSheetDeps {
  store: Pick<
    typeof shareStore,
    "available" | "configure" | "setCoachOn" | "hasKey" | "takeQueued"
  >;
  createKey: () => Promise<{ key: string; id: string }>;
  revokeKey: (id: string) => Promise<unknown>;
  get: (k: string) => Promise<string | null>;
  set: (k: string, v: string) => Promise<void>;
  remove: (k: string) => Promise<void>;
  apiUrl: string;
}

const defaultDeps = (): ShareSheetDeps => ({
  store: shareStore,
  createKey: async () => {
    const res = await apiFetch<{ key: string; apiKey: { id: string } }>("/api/keys", {
      method: "POST",
      body: JSON.stringify({ name: SHARE_KEY_NAME, scope: "share" }),
    });
    return { key: res.key, id: res.apiKey.id };
  },
  revokeKey: (id) => apiFetch(`/api/keys/${id}`, { method: "DELETE" }),
  get: (k) => AsyncStorage.getItem(k),
  set: (k, v) => AsyncStorage.setItem(k, v),
  remove: (k) => AsyncStorage.removeItem(k),
  apiUrl: process.env.EXPO_PUBLIC_API_URL ?? "",
});

/**
 * Make sure the share extension holds a key for this account. A no-op where
 * there is no extension (Android, the web) or once it already has one.
 */
export async function setUpShareSheet(
  userId: string,
  coachOn: boolean,
  deps: ShareSheetDeps = defaultDeps(),
): Promise<void> {
  if (!deps.store.available || !deps.apiUrl) return;
  if (deps.store.hasKey() && (await deps.get(OWNER_KEY)) === userId) {
    deps.store.setCoachOn(coachOn);
    return;
  }
  const { key, id } = await deps.createKey();
  deps.store.configure(key, deps.apiUrl, coachOn);
  await deps.set(OWNER_KEY, userId);
  await deps.set(KEY_ID, id);
}

/** The coach decides whether images and longer text may skip the app. */
export function shareSheetCoach(
  coachOn: boolean,
  deps: Pick<ShareSheetDeps, "store"> = defaultDeps(),
) {
  if (deps.store.available) deps.store.setCoachOn(coachOn);
}

/** On sign-out: the extension forgets its key, and the key is revoked (best effort). */
export async function forgetShareSheet(deps: ShareSheetDeps = defaultDeps()): Promise<void> {
  if (!deps.store.available) return;
  deps.store.configure(null, deps.apiUrl, false);
  const id = await deps.get(KEY_ID);
  await deps.remove(OWNER_KEY);
  await deps.remove(KEY_ID);
  if (id) await deps.revokeKey(id).catch(() => {});
}

/** What the extension couldn't send (offline, refused), to go out through the outbox. */
export function takeQueuedShares(
  deps: Pick<ShareSheetDeps, "store"> = defaultDeps(),
): QueuedShare[] {
  return deps.store.available ? deps.store.takeQueued() : [];
}
