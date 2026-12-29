import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

// Who this Mac is to Cliphy: its API key, kept in ~/.cliphy-helper/config.json,
// readable only by the user. Same folder and shape as the earlier helper used,
// so an old install's file still loads (its key is then refused with a 401,
// and the app pairs again).

export const DEFAULT_DIR = path.join(homedir(), ".cliphy-helper");

export interface HelperConfig {
  apiUrl: string;
  apiKey: string;
  /** The account's email, when the key came from pairing. Shown, never used to sign in. */
  account?: string;
}

const FILE = "config.json";

/** Written to a temporary file and renamed, so a crash cannot leave half a file behind. */
export function saveConfig(dir: string, config: HelperConfig): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const target = path.join(dir, FILE);
  const temporary = `${target}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  renameSync(temporary, target);
}

export function loadConfig(dir: string): HelperConfig | null {
  let config: Partial<HelperConfig> | null;
  try {
    config = JSON.parse(readFileSync(path.join(dir, FILE), "utf8")) as Partial<HelperConfig>;
  } catch {
    return null;
  }
  if (typeof config?.apiUrl !== "string" || typeof config.apiKey !== "string") return null;
  if (!config.apiUrl || !config.apiKey) return null;
  return {
    apiUrl: config.apiUrl,
    apiKey: config.apiKey,
    ...(typeof config.account === "string" ? { account: config.account } : {}),
  };
}

/** Forget the key, so the Mac has to be paired again. */
export function clearConfig(dir: string): void {
  rmSync(path.join(dir, FILE), { force: true });
}
