import { requireOptionalNativeModule } from "expo";

// The app's side of the fast share sheet (ios/CliphyShareStoreModule.swift).
// Missing on Android, the web and in tests: every call is then a no-op.

interface NativeShareStore {
  configure(key: string | null, apiUrl: string, ...older: boolean[]): void;
  hasKey(): boolean;
  takeQueued(): { kind: string; url: string }[];
  /** Only in builds before the share sheet always saved by itself. */
  setCoachOn?(on: boolean): void;
}

const native = requireOptionalNativeModule<NativeShareStore>("CliphyShareStore");

export interface QueuedShare {
  kind: "link" | "image";
  url: string;
}

export const shareStore = {
  available: native != null,
  configure(key: string | null, apiUrl: string): void {
    // An older App Store build takes one more argument and keeps a flag that
    // sent pictures into the app (see saveInSheet). Remove once every
    // phone runs a newer build (BACKLOG).
    if (native?.setCoachOn) native.configure(key, apiUrl, false);
    else native?.configure(key, apiUrl);
  },
  /** On an older build, clear the flag that sent pictures into the app. */
  saveInSheet(): void {
    native?.setCoachOn?.(false);
  },
  hasKey(): boolean {
    return native?.hasKey() ?? false;
  },
  /** What the share sheet couldn't send itself, emptied as it is taken. */
  takeQueued(): QueuedShare[] {
    return (native?.takeQueued() ?? []).filter(
      (i): i is QueuedShare =>
        (i.kind === "link" || i.kind === "image") && typeof i.url === "string",
    );
  },
};
