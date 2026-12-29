import type { AppState } from "./controller.js";

/** One short line for the menu-bar item and its tooltip. */
export function statusLine(state: AppState): string {
  if (state.step === "checking") return "Connecting…";
  if (state.step === "pair") return "Not connected";
  if (state.lastSave) return state.lastSave;
  if (state.offline) return "No connection";
  return "Connected";
}
