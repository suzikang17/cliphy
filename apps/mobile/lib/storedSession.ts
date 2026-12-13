import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";

// The session as saved on the phone, read without the network.
//
// supabase.auth.getSession() refreshes an expired token before it answers,
// and tokens last an hour: the first launch after a while waited on Supabase
// before showing anything. Who is signed in doesn't change with the token, so
// the screens start from the saved session; API calls still wait for a fresh
// token (lib/api.ts) and a session that can't be refreshed signs out as before.

/** The saved session in what Supabase keeps on the phone; null if none or unreadable. */
export function parseStoredSession(raw: string | null): Session | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<Session> | null;
    // Older supabase-js kept it under currentSession.
    const session = (value as { currentSession?: Session } | null)?.currentSession ?? value;
    return session?.user?.id && session.refresh_token ? (session as Session) : null;
  } catch {
    return null;
  }
}

export async function peekStoredSession(): Promise<Session | null> {
  // GoTrueClient keeps its storage key protected; it is the one it reads.
  const key = (supabase.auth as unknown as { storageKey?: string }).storageKey;
  if (!key) return null;
  return parseStoredSession(await AsyncStorage.getItem(key).catch(() => null));
}
