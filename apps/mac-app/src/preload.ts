import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { AppState } from "./controller.js";

// The only things the window can ask the app to do. The key never comes here.
contextBridge.exposeInMainWorld("helper", {
  getState: (): Promise<AppState> => ipcRenderer.invoke("get-state"),
  onState: (listener: (state: AppState) => void) =>
    ipcRenderer.on("state", (_event, state: AppState) => listener(state)),
  newCode: () => ipcRenderer.invoke("new-code"),
  disconnect: () => ipcRenderer.invoke("disconnect"),
  /** Switch the window between the Mac's own screen and the app. */
  openSetup: () => ipcRenderer.invoke("open-setup"),
  openApp: () => ipcRenderer.invoke("open-app"),
});

// Dropping a link, text with a link in it, or image files anywhere on the
// window saves them, except into a text box, where a drop types as usual.
const editable = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA");

window.addEventListener("dragover", (event) => {
  if (editable(event.target)) return;
  event.preventDefault();
});
window.addEventListener("drop", (event) => {
  if (editable(event.target) || !event.dataTransfer) return;
  event.preventDefault();
  const files = [...event.dataTransfer.files].map((file) => webUtils.getPathForFile(file));
  const text =
    event.dataTransfer
      .getData("text/uri-list")
      .split(/\r?\n/)
      .find((line) => line && !line.startsWith("#")) || event.dataTransfer.getData("text/plain");
  void ipcRenderer.invoke("drop", files.filter(Boolean), text);
});
