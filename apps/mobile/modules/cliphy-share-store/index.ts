import { requireOptionalNativeModule } from "expo";

// The app's side of the fast share sheet (ios/CliphyShareStoreModule.swift).
// Missing on Android, the web and in tests: every call is then a no-op.

interface NativeShareStore {
  configure(key: string | null, apiUrl: string, coachOn: boolean): void;
  setCoachOn(coachOn: boolean): void;
  hasKey(): boolean;
  takeQueued(): { kind: string; url: string }[];
}

const native = requireOptionalNativeModule<NativeShareStore>("CliphyShareStore");

export interface QueuedShare {
  kind: "link" | "image";
  url: string;
}

export const shareStore = {
  available: native != null,
  configure(key: string | null, apiUrl: string, coachOn: boolean): void {
    native?.configure(key, apiUrl, coachOn);
  },
  setCoachOn(coachOn: boolean): void {
    native?.setCoachOn(coachOn);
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
