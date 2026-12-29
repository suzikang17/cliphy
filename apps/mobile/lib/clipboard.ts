import * as Clipboard from "expo-clipboard";
import { Platform } from "react-native";
import { linkIn } from "./clipboardOffer";

export { linkIn, shouldOffer, QUIET_AFTER_ANSWER_MS } from "./clipboardOffer";

// The Library offers to save a link you have copied. Reading the clipboard
// makes iOS ask "Allow Paste?" every time (and with a Mac nearby the
// clipboard is often the Mac's), so the app never reads it by itself:
// - On opening it only asks whether there is a link there, which iOS
//   answers without asking you.
// - The banner's button is Apple's own Paste button: pressing it is the
//   permission, so the link arrives with no question.
// Android does not ask; there the banner's button reads the clipboard when
// pressed.

/** Apple's paste button is there (iOS 16 and later). */
export const pasteButtonAvailable = Platform.OS === "ios" && Clipboard.isPasteButtonAvailable;

/** Whether the clipboard holds a link. Never reads it, so iOS does not ask. */
export async function clipboardHasLink(): Promise<boolean> {
  try {
    if (Platform.OS === "ios") return pasteButtonAvailable && (await Clipboard.hasUrlAsync());
    return await Clipboard.hasStringAsync();
  } catch {
    return false;
  }
}

/** Android only: read the clipboard, when the button was pressed. */
export async function readClipboardLink(): Promise<string | null> {
  try {
    return linkIn(await Clipboard.getStringAsync());
  } catch {
    return null;
  }
}
