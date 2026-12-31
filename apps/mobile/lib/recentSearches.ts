import AsyncStorage from "@react-native-async-storage/async-storage";
import { addRecent } from "./home";

// The last few searches, kept on the phone. Signing out clears them.

const KEY = "search:recent:v1";

export async function readRecent(): Promise<string[]> {
  try {
    const value: unknown = JSON.parse((await AsyncStorage.getItem(KEY)) ?? "[]");
    return Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export async function rememberSearch(query: string): Promise<string[]> {
  const next = addRecent(await readRecent(), query);
  await AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
  return next;
}

export async function clearRecent(): Promise<void> {
  await AsyncStorage.removeItem(KEY).catch(() => {});
}
