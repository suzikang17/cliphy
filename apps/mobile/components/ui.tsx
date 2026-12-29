import { Pressable, Text, useColorScheme, type ViewStyle } from "react-native";
import { colors, neon } from "@cliphy/shared";

// The sheets' look: light neo-brutalist. Outlines are 1.5px. A hard 2px shadow
// is used only on the plus button and primary buttons. Nothing is smaller than 11px.

export const LINE = 1.5;
export const FONT = "DMSans";
/** Filled buttons and active states: dark enough for white text. */
const ACCENT = neon[700];

/**
 * Dark mode has its own colours rather than the shared tokens: those put the
 * accent at 2.5:1 on the background, outlines at 2.1:1 and dividers at 1.2:1,
 * which could not be read. Each value here was measured against `bg`:
 * text 16.6, muted 8.9, accent 9.0, outline 5.7, divider 1.6, white on fill 6.9.
 */
const DARK = {
  bg: "#151517",
  card: "#242429",
  text: "#f4f4f6",
  muted: "#b4b4be",
  hairline: "#3a3a42",
  line: "#8f8f9b",
  accent: neon[200],
  fill: neon[700],
  due: "#fbbf24",
};

export function useSheetTheme() {
  const dark = useColorScheme() === "dark";
  if (dark) return DARK;
  const c = colors.light;
  return {
    bg: c.surface,
    card: c.accentSurface,
    text: c.text,
    muted: c.textMuted,
    hairline: c.borderSoft,
    line: "#000000",
    /** The accent as text or an icon. */
    accent: ACCENT,
    /** The accent as a filled background, under white. */
    fill: ACCENT,
    due: "#92400e",
  };
}

export function hardShadow(line: string, offset = 2): ViewStyle {
  return {
    shadowColor: line,
    shadowOffset: { width: offset, height: offset },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: offset,
  };
}

/** A small rounded button. `primary` is filled. */
export function QuickButton({
  label,
  onPress,
  primary,
  disabled,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  const t = useSheetTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      hitSlop={6}
      style={{
        paddingHorizontal: 13,
        paddingVertical: 6,
        borderRadius: 999,
        borderWidth: LINE,
        borderColor: t.line,
        backgroundColor: primary ? t.fill : "transparent",
        opacity: disabled ? 0.4 : 1,
        ...(primary ? hardShadow(t.line, 1.5) : {}),
      }}
    >
      <Text
        style={{
          fontFamily: FONT,
          fontSize: 13,
          fontWeight: primary ? "700" : "500",
          color: primary ? "#ffffff" : t.text,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
