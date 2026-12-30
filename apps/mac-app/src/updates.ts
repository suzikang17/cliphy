/**
 * Self-update (ADR 0079): checks cliphy.app for a newer signed build,
 * downloads it in the background, and installs it on the next quit, or at
 * once from the menu. The updater is passed in, so this is tested on Linux.
 */

export interface UpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  on(event: "update-downloaded", fn: (info: { version: string }) => void): unknown;
  on(event: "error", fn: (error: Error) => void): unknown;
  checkForUpdates(): Promise<unknown>;
  quitAndInstall(): void;
}

export interface UpdateDeps {
  /** Called once a new version is downloaded and ready to install. */
  onReady(version: string): void;
  log(line: string): void;
  every?: number;
  setInterval?: (fn: () => void, ms: number) => unknown;
}

/** How often to look for a new build. */
export const CHECK_EVERY = 4 * 60 * 60 * 1000;

export function startUpdates(updater: UpdaterLike, deps: UpdateDeps): { install(): void } {
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  let ready: string | null = null;
  updater.on("update-downloaded", (info) => {
    ready = info.version;
    deps.log(`Update ${info.version} downloaded.`);
    deps.onReady(info.version);
  });
  updater.on("error", (error) => deps.log(`Update check failed: ${error.message}`));
  const check = () => {
    if (ready) return;
    updater
      .checkForUpdates()
      .catch((error: Error) => deps.log(`Update check failed: ${error.message}`));
  };
  check();
  (deps.setInterval ?? setInterval)(check, deps.every ?? CHECK_EVERY);
  return {
    install: () => {
      if (ready) updater.quitAndInstall();
    },
  };
}
