import {
  app,
  BrowserWindow,
  clipboard,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  protocol,
  shell,
  Tray,
} from "electron";
import { autoUpdater } from "electron-updater";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createAppServer } from "./appServer.js";
import { clearConfig, DEFAULT_DIR, loadConfig, saveConfig } from "./config.js";
import { Controller, type AppState } from "./controller.js";
import {
  dropFiles,
  dropText,
  readImageFile,
  saveLink,
  type DropDeps,
  type PageChoice,
} from "./drop.js";
import { fakeApi } from "./fakeApi.js";
import { fetchPost } from "./pair.js";
import { stayInMenuBar } from "./quit.js";
import { statusLine } from "./status.js";
import { startUpdates } from "./updates.js";

// Cliphy Helper: lives in the menu bar, pairs with the phone, saves links and
// images, and shows the app in a window. Connecting is in controller.ts,
// saving in drop.ts.

const DIR = process.env.CLIPHY_HELPER_DIR ?? DEFAULT_DIR;
const API_URL = process.env.CLIPHY_API_URL ?? "https://api.cliphy.app";
const SMOKE_OUT = process.env.CLIPHY_SMOKE_OUT;
const SAVE_SHORTCUT = "Alt+Command+S";

/** Where the window finds the app: files and /api/ calls, both answered here. */
const APP_URL = "app://cliphy/";
// Must be said before the app is ready: a standard, secure address gets
// storage and ordinary page behaviour.
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
/** A downloaded update waiting to be installed, and how to install it now. */
let updateReady: string | null = null;
let installUpdate: () => void = () => {};
const menuBar = stayInMenuBar(app);
let lastStep: AppState["step"] = "checking";

function log(message: string): void {
  try {
    mkdirSync(DIR, { recursive: true, mode: 0o700 });
    appendFileSync(path.join(DIR, "helper.log"), `${new Date().toISOString()} ${message}\n`);
  } catch {
    // Logging must never stop the app.
  }
}

const controller = new Controller({
  apiUrl: API_URL,
  loadConfig: () => loadConfig(DIR),
  saveConfig: (config) => saveConfig(DIR, config),
  clearConfig: () => clearConfig(DIR),
  post: fetchPost(),
  me: async (config) => {
    const res = await fetch(`${API_URL.replace(/\/+$/, "")}/api/auth/me`, {
      headers: { Authorization: `Bearer ${config.apiKey}` },
      signal: AbortSignal.timeout(30_000),
    });
    const body = (await res.json().catch(() => null)) as { user?: { email?: string } } | null;
    return { status: res.status, account: body?.user?.email ?? null };
  },
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => Date.now(),
  onPaired: () => {
    log("Paired.");
    // Paired for the first time: come back by itself after a restart.
    app.setLoginItemSettings({ openAtLogin: true });
  },
  onChange: (state) => {
    drawTray(state);
    const moved = state.step !== lastStep;
    lastStep = state.step;
    if (!win) return;
    win.webContents.send("state", view(state));
    if (!moved) return;
    // Just connected: the window moves on to the app. Disconnected: back to the code.
    const onApp = win.webContents.getURL().startsWith(APP_URL);
    if (state.step === "ready" && !onApp && win.isVisible()) showApp();
    if (state.step === "pair" && onApp) {
      showSetup();
      showWindow();
    }
  },
});

/** What the window draws: the state plus its one-line summary. */
const view = (state: AppState) => ({ ...state, status: statusLine(state) });

function drawTray(state: AppState): void {
  if (!tray) return;
  const status = statusLine(state);
  const ready = state.step === "ready";
  tray.setToolTip(`Cliphy Helper: ${status}`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: status, enabled: false },
      { type: "separator" },
      { label: "Open Cliphy", click: showWindow },
      {
        label: "Save copied link",
        accelerator: SAVE_SHORTCUT,
        registerAccelerator: false,
        enabled: ready,
        click: saveCopiedLink,
      },
      { type: "separator" },
      ...(ready
        ? [
            { label: state.account ?? "Connected", enabled: false },
            { label: "Disconnect", click: () => void controller.disconnect() },
          ]
        : [{ label: "Not connected", enabled: false }]),
      {
        label: "Start at login",
        type: "checkbox",
        checked: app.getLoginItemSettings().openAtLogin,
        click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }),
      },
      { type: "separator" },
      ...(updateReady
        ? [{ label: `Restart to update (${updateReady})`, click: () => installUpdate() }]
        : []),
      { label: "Quit", click: () => app.quit() },
    ]),
  );
}

/** What saving uses: the Mac's key, a notification and the menu's status line, and a menu for pages. */
function saveDeps(popup: (menu: Menu) => void): DropDeps {
  return {
    apiUrl: API_URL,
    apiKey: () => loadConfig(DIR)?.apiKey ?? null,
    fetch: (url, init) => fetch(url, init),
    readImage: (file) => readImageFile(file),
    notify: (title, body) => {
      controller.saved(title === "Error" && body ? body : title);
      new Notification({ title, body: body ?? "" }).show();
    },
    onUnauthorized: () => {
      log("Key refused; pairing again.");
      void controller.keyRejected();
    },
    choose: (url, count) =>
      new Promise<PageChoice>((resolve) => {
        const host = (() => {
          try {
            return new URL(url).hostname;
          } catch {
            return url;
          }
        })();
        const menu = Menu.buildFromTemplate([
          { label: host, enabled: false },
          { label: "Save link", click: () => resolve("link") },
          {
            label: count ? `Save ${count} image${count === 1 ? "" : "s"}` : "No images found",
            enabled: !!count,
            click: () => resolve("images"),
          },
        ]);
        // A click lands after the menu closes; closing without one is a no.
        menu.once("menu-will-close", () => setTimeout(() => resolve(null), 300));
        popup(menu);
      }),
  };
}

const trayPopup = (menu: Menu) => tray?.popUpContextMenu(menu);
const windowPopup = (menu: Menu) => (win ? menu.popup({ window: win }) : trayPopup(menu));

function saveCopiedLink(): void {
  void (async () => {
    // Awaited either way: some Electron versions answer at once, newer ones with a promise.
    const text = await Promise.resolve(clipboard.readText()).catch(() => "");
    await saveLink(text, saveDeps(trayPopup));
  })();
}

/** The Mac's own screen: the pairing code, or who it is connected to. */
function showSetup(): void {
  void win?.loadFile(path.join(__dirname, "..", "ui", "index.html"));
}

/** The app itself: the phone app built for the web. */
function showApp(): void {
  void win?.loadURL(APP_URL);
}

function showWindow(): void {
  if (win) {
    win.show();
    win.focus();
    return;
  }
  win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 720,
    minHeight: 520,
    title: "Cliphy",
    titleBarStyle: "hiddenInset",
    backgroundColor: "#FBF7EF",
    show: !SMOKE_OUT,
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true },
  });
  // Links to other sites open in the browser, never in this window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (url.startsWith(APP_URL)) return;
    // Also stops a dropped file from opening in place of the app.
    event.preventDefault();
    if (/^(https?|mailto):/.test(url)) void shell.openExternal(url);
  });
  // The app leaves a blank strip along its top; this makes that strip drag
  // the window, as the title bar it replaces would.
  win.webContents.on("did-finish-load", () => {
    if (!win?.webContents.getURL().startsWith(APP_URL)) return;
    void win.webContents.insertCSS(
      "body::before{content:'';position:fixed;top:0;left:0;right:0;height:30px;-webkit-app-region:drag;z-index:9999}",
    );
  });
  if (controller.state.step === "ready" && !SMOKE_OUT) showApp();
  else showSetup();
  // Closing the window leaves the helper running in the menu bar.
  menuBar.keepOpen(win);
}

ipcMain.handle("get-state", () => view(controller.state));
ipcMain.handle("new-code", () => void controller.newCode());
ipcMain.handle("disconnect", () => void controller.disconnect());
ipcMain.handle("open-setup", showSetup);
ipcMain.handle("open-app", showApp);
// Something dropped on the window (see preload.ts).
ipcMain.handle("drop", (_event, files: unknown, text: unknown) => {
  const deps = saveDeps(windowPopup);
  const paths = Array.isArray(files) ? files.filter((f): f is string => typeof f === "string") : [];
  if (paths.length) return dropFiles(paths, deps);
  if (typeof text === "string" && text) return dropText(text, deps);
});

/**
 * For CI: draw each screen with made-up state and save a picture of it.
 * Touches no network: the app's /api/ calls are answered by fakeApi.
 */
async function smoke(outDir: string): Promise<void> {
  mkdirSync(outDir, { recursive: true });
  const report: Record<string, unknown> = { versions: process.versions };
  const base: AppState = { ...controller.state };
  const screens: [string, Partial<AppState>][] = [
    ["1-pair", { step: "pair", code: "K7QM-3XVP" }],
    [
      "2-expired",
      {
        step: "pair",
        code: null,
        needsNewCode: true,
        error: "This code has expired. Start again.",
      },
    ],
    ["3-connected", { step: "ready", account: "maren@example.com" }],
  ];
  try {
    showWindow();
    await new Promise<void>((resolve) => win!.webContents.once("did-finish-load", () => resolve()));
    win!.showInactive();
    for (const [name, patch] of screens) {
      win!.webContents.send("state", view({ ...base, ...patch }));
      await new Promise((resolve) => setTimeout(resolve, 600));
      const image = await win!.webContents.capturePage();
      writeFileSync(path.join(outDir, `${name}.png`), image.toPNG());
    }
    // The app, on made-up data.
    const appScreens: [string, string][] = [
      ["4-app", ""],
      ["5-app-settings", "settings"],
    ];
    for (const [name, route] of appScreens) {
      await win!.loadURL(`${APP_URL}${route}`);
      await new Promise((resolve) => setTimeout(resolve, 2500));
      const image = await win!.webContents.capturePage();
      writeFileSync(path.join(outDir, `${name}.png`), image.toPNG());
    }
    report.screens = [...screens, ...appScreens].map(([name]) => name);
  } catch (err) {
    report.windowError = String(err);
  }
  writeFileSync(path.join(outDir, "smoke.json"), JSON.stringify(report, null, 2));
  app.exit(report.screens ? 0 : 1);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", showWindow);
  app.on("window-all-closed", () => {
    // Stay in the menu bar.
  });
  app.on("will-quit", () => globalShortcut.unregisterAll());
  void app.whenReady().then(async () => {
    const serve = createAppServer({
      webDir: path.join(__dirname, "..", "web"),
      apiUrl: API_URL,
      // Read each time: connecting or disconnecting takes effect at once.
      // The pictures for CI are drawn unpaired, on made-up data.
      apiKey: () => (SMOKE_OUT ? "smoke" : (loadConfig(DIR)?.apiKey ?? null)),
      fetch: SMOKE_OUT ? fakeApi : (request) => fetch(request),
    });
    protocol.handle("app", (request) => serve(request));

    if (SMOKE_OUT) return smoke(SMOKE_OUT);

    const icon = nativeImage.createFromPath(
      path.join(__dirname, "..", "assets", "trayTemplate.png"),
    );
    icon.setTemplateImage(true);
    tray = new Tray(icon);
    // Drop images or links on the icon to save them.
    const drops = saveDeps(trayPopup);
    tray.on("drop-files", (_event, files) => void dropFiles(files, drops));
    tray.on("drop-text", (_event, text) => void dropText(text, drops));
    drawTray(controller.state);

    try {
      if (!globalShortcut.register(SAVE_SHORTCUT, saveCopiedLink)) {
        log(`Couldn't register ${SAVE_SHORTCUT}.`);
      }
    } catch {
      log(`Couldn't register ${SAVE_SHORTCUT}.`);
    }

    log(`Started ${app.getVersion()} (${loadConfig(DIR) ? "connected" : "not connected"}).`);
    // Not connected: show the window with the code. Otherwise stay out of the way.
    if (!loadConfig(DIR)) showWindow();
    void controller.start();

    // A build run from source has nothing to update to.
    if (app.isPackaged) {
      installUpdate = startUpdates(autoUpdater, {
        log,
        onReady: (version) => {
          updateReady = version;
          drawTray(controller.state);
        },
      }).install;
    }
  });
}
