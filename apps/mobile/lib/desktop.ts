import { Platform } from "react-native";

/** True in the web build: the copy of the app that the Mac app shows in its window. */
export const DESKTOP = Platform.OS === "web";

/**
 * True in the copy of the web build that the Mac app loads (built with
 * EXPO_PUBLIC_TARGET=mac). It needs no sign-in: the Mac app answers every
 * /api/ call itself and adds the Mac's own key.
 */
export const MAC_WINDOW = DESKTOP && process.env.EXPO_PUBLIC_TARGET === "mac";
