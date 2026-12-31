import type { ReactNode } from "react";
import { Platform, View, type StyleProp, type ViewStyle } from "react-native";
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import { getColorMode } from "../lib/theme";

/** Apple's glass: iOS 26 and later. Some early versions of it lack the part this needs. */
const REAL = (() => {
  if (Platform.OS !== "ios") return false;
  try {
    return isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
  } catch {
    return false;
  }
})();

/**
 * A round glass surface that floats over a page. Apple's own on iOS 26; a
 * near-solid one elsewhere, blurred in a browser. Don't put it, or anything
 * around it, at less than full opacity: Apple's glass then disappears.
 */
export function Glass({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const dark = getColorMode() === "dark";
  if (REAL) {
    return (
      <GlassView isInteractive colorScheme={dark ? "dark" : "light"} style={style}>
        {children}
      </GlassView>
    );
  }
  const web = Platform.OS === "web";
  return (
    <View
      style={[
        {
          backgroundColor: dark
            ? `rgba(46,46,46,${web ? 0.72 : 0.96})`
            : `rgba(255,255,255,${web ? 0.72 : 0.96})`,
          borderWidth: 1,
          borderColor: dark ? "rgba(255,255,255,0.16)" : "rgba(17,24,39,0.12)",
          shadowColor: "#111827",
          shadowOffset: { width: 0, height: 6 },
          shadowOpacity: dark ? 0.5 : 0.16,
          shadowRadius: 16,
          elevation: 6,
        },
        web ? ({ backdropFilter: "blur(22px) saturate(1.8)" } as unknown as ViewStyle) : null,
        style,
      ]}
    >
      {children}
    </View>
  );
}
