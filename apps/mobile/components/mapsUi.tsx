import { useState, type ComponentProps, type ReactNode } from "react";
import * as Clipboard from "expo-clipboard";
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { MapItem, MapPlatform } from "@cliphy/shared";
import { neon } from "@cliphy/shared";
import { getColorMode } from "../lib/theme";
import { askName } from "../lib/mapChat";
import { itemTarget, keepNote } from "../lib/mapClip";
import { avatarColor, initials, itemLabel } from "../lib/maps";
import { Glass } from "./Glass";

/**
 * The lighter look of maps and topics: white cards with a 1px grey line,
 * lilac fills for the thesis, lessons and Try it, and round buttons only as
 * wide as their label, the main one purple.
 */
export function usePalette() {
  const dark = getColorMode() === "dark";
  return {
    dark,
    bg: dark ? "#1e1e1e" : "#ffffff",
    card: dark ? "#262626" : "#ffffff",
    cardLine: dark ? "#3a3a3a" : "#e5e7eb",
    control: dark ? "#505050" : "#d1d5db",
    lilac: dark ? "#2a2032" : "#f3ebfb",
    lilacLabel: dark ? "#d5b8f0" : "#5e2e8e",
    lilacMuted: dark ? "#c9b3dd" : "#4b2a6b",
    text: dark ? "#ffffff" : "#111827",
    body: dark ? "#e5e7eb" : "#1f2937",
    soft: dark ? "#d1d5db" : "#374151",
    muted: dark ? "#9ca3af" : "#4b5563",
    track: dark ? "#3a3a3a" : "#e5e7eb",
    tabOff: dark ? "#2a2a2a" : "#f3f4f6",
    inset: dark ? "#1e1e1e" : "#ffffff",
    note: dark ? "#2a2a2a" : "#f3f4f6",
    agree: dark ? "#86efac" : "#166534",
    differ: dark ? "#fdba74" : "#9a3412",
    accentText: dark ? "#d5b8f0" : "#7a3fb0",
  };
}

/** Opens a map's video or post on its clip page, or its link when it has no clip. */
export function useOpenItem() {
  const router = useRouter();
  return (item: MapItem) => {
    const to = itemTarget(item);
    if ("url" in to) {
      void Linking.openURL(to.url);
      return;
    }
    keepNote(item);
    router.push(`/summary/${to.clip}`);
  };
}

/**
 * The three cuts of the font, each picked by name: the iPhone ignores
 * a weight set on "DMSans" and shows regular text.
 *
 * Sizes: 22 the name on top of a page (bold) · 20 a creator's sections (bold) ·
 * 18 the name in the header (bold) · 16 a section or a card's title (bold), and
 * what is read at length · 15 a row's title (medium) · 14 body and buttons ·
 * 13 details, grey · 12 section labels (bold, capitals).
 */
export const FONT = "DMSans";
export const MEDIUM = "DMSans-Medium";
export const BOLD = "DMSans-Bold";
/**
 * A Pressable that dims while pressed. Its style is a plain one on purpose:
 * on the phone, NativeWind drops a style given as a function
 * (`style={({ pressed }) => …}`), and with it every border, colour and row.
 */
export function Tap({
  style,
  onPressIn,
  onPressOut,
  ...props
}: Omit<PressableProps, "style"> & { style?: StyleProp<ViewStyle>; className?: string }) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      {...props}
      onPressIn={(e) => {
        setPressed(true);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        setPressed(false);
        onPressOut?.(e);
      }}
      style={[style, pressed ? { opacity: 0.6 } : null]}
    />
  );
}

/** Back on the left, the page's name in the middle, share or more on the right. */
export function TopBar({
  title,
  onShare,
  onMore,
}: {
  title?: ReactNode;
  onShare?: () => void;
  onMore?: () => void;
}) {
  const router = useRouter();
  const p = usePalette();
  return (
    <View
      className="flex-row items-center"
      style={{ minHeight: 56, paddingHorizontal: 12, gap: 8, zIndex: 1 }}
    >
      <HeaderButton
        icon="chevron-back"
        label="Go back"
        onPress={() => (router.canGoBack() ? router.back() : router.replace("/home"))}
      />
      <View style={{ flex: 1, minWidth: 0, alignItems: "center" }}>
        {typeof title === "string" ? (
          <Text
            numberOfLines={1}
            style={{ fontFamily: BOLD, fontSize: 18, lineHeight: 24, color: p.text }}
            accessibilityRole="header"
          >
            {title}
          </Text>
        ) : (
          title
        )}
      </View>
      {onMore ? (
        <HeaderButton icon="ellipsis-horizontal" label="More" onPress={onMore} />
      ) : onShare ? (
        <HeaderButton icon="share-outline" label="Share" onPress={onShare} />
      ) : (
        // As wide as Back, so the name stays in the middle.
        <View style={{ width: 44 }} />
      )}
    </View>
  );
}

function HeaderButton({
  icon,
  label,
  onPress,
}: {
  icon: ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
}) {
  const p = usePalette();
  return (
    <Glass style={{ width: 44, height: 44, borderRadius: 22 }}>
      <Tap
        onPress={onPress}
        style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <Ionicons name={icon} size={22} color={p.text} />
      </Tap>
    </Glass>
  );
}

/** A white card with a 1px line; dashed and dimmed for what sits apart. */
export function Card({
  children,
  onPress,
  dashed,
  style,
  accessibilityLabel,
}: {
  children: ReactNode;
  onPress?: () => void;
  dashed?: boolean;
  style?: ViewStyle;
  accessibilityLabel?: string;
}) {
  const p = usePalette();
  const look: ViewStyle = {
    borderWidth: 1,
    borderColor: dashed ? (p.dark ? "#6b7280" : "#9ca3af") : p.cardLine,
    borderStyle: dashed ? "dashed" : "solid",
    borderRadius: 12,
    backgroundColor: p.card,
    opacity: dashed ? 0.75 : 1,
    ...style,
  };
  if (!onPress) return <View style={look}>{children}</View>;
  return (
    <Tap
      onPress={onPress}
      style={look}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      {children}
    </Tap>
  );
}

/** A lilac card: the thesis, a lesson, Try it. */
export function LilacCard({
  children,
  onPress,
  style,
  accessibilityLabel,
}: {
  children: ReactNode;
  onPress?: () => void;
  style?: ViewStyle;
  accessibilityLabel?: string;
}) {
  const p = usePalette();
  const look: ViewStyle = { borderRadius: 12, backgroundColor: p.lilac, ...style };
  if (!onPress) return <View style={look}>{children}</View>;
  return (
    <Tap
      onPress={onPress}
      style={look}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      {children}
    </Tap>
  );
}

/** A small uppercase heading. `lilac` for one inside a lilac card. */
export function SectionLabel({ children, lilac }: { children: ReactNode; lilac?: boolean }) {
  const p = usePalette();
  return (
    <Text
      style={{
        fontFamily: BOLD,
        fontSize: 12,
        letterSpacing: 0.7,
        textTransform: "uppercase",
        color: lilac ? p.lilacLabel : p.muted,
        marginBottom: 8,
      }}
    >
      {children}
    </Text>
  );
}

type IconName = ComponentProps<typeof Ionicons>["name"];

/** A round button, only as wide as its label. 40 high, with the touch area of 48. */
const PILL: ViewStyle = {
  minHeight: 40,
  borderRadius: 999,
  borderWidth: 1,
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "center",
  gap: 6,
};
const PILL_SLOP = { top: 4, bottom: 4 };

/** The screen's one main action: a round purple button. */
export function MainButton({
  label,
  onPress,
  icon,
  align = "flex-start",
  busy,
  disabled,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  icon?: IconName;
  align?: "flex-start" | "center";
  busy?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  const off = disabled || busy;
  return (
    <Tap
      onPress={onPress}
      disabled={off}
      hitSlop={PILL_SLOP}
      style={{
        ...PILL,
        alignSelf: align,
        paddingLeft: icon ? 12 : 20,
        paddingRight: icon ? 16 : 20,
        borderColor: neon[600],
        backgroundColor: neon[600],
        opacity: disabled && !busy ? 0.5 : 1,
      }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
    >
      {busy ? (
        <ActivityIndicator size="small" color="#ffffff" />
      ) : icon ? (
        <Ionicons name={icon} size={18} color="#ffffff" />
      ) : null}
      <Text style={{ fontFamily: BOLD, fontSize: 14, color: "#ffffff" }}>{label}</Text>
    </Tap>
  );
}

/** A quiet round button with a thin line (Retry, Delete map). */
export function QuietButton({ label, onPress }: { label: string; onPress: () => void }) {
  const p = usePalette();
  return (
    <Tap
      onPress={onPress}
      hitSlop={PILL_SLOP}
      style={{
        ...PILL,
        alignSelf: "flex-start",
        paddingHorizontal: 16,
        borderColor: p.control,
        backgroundColor: p.card,
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text style={{ fontFamily: BOLD, fontSize: 14, color: p.text }}>{label}</Text>
    </Tap>
  );
}

/**
 * The way to ask a creator: a glass box floating at the bottom of their page
 * and of each of their ideas, with search beside it. It opens the chat, ready
 * to type.
 */
export function AskBar({ id, name, handle }: { id: string; name: string | null; handle: string }) {
  const p = usePalette();
  const router = useRouter();
  const bottom = Math.max(useSafeAreaInsets().bottom, 16);
  const label = `Ask ${askName(name, handle)}…`;
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        left: 16,
        right: 16,
        bottom,
        flexDirection: "row",
        justifyContent: "center",
        gap: 10,
      }}
    >
      <Glass style={{ flex: 1, maxWidth: 560, height: 52, borderRadius: 26 }}>
        <Tap
          onPress={() =>
            router.push({
              pathname: "/maps/[id]/chat",
              params: { id, name: name ?? "", handle, focus: "1" },
            } as never)
          }
          style={{
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            paddingHorizontal: 16,
          }}
          accessibilityRole="button"
          accessibilityLabel={label}
        >
          <Ionicons name="chatbubble-ellipses-outline" size={20} color={p.accentText} />
          <Text
            numberOfLines={1}
            style={{ flex: 1, fontFamily: MEDIUM, fontSize: 16, color: p.text }}
          >
            {label}
          </Text>
        </Tap>
      </Glass>
      <Glass style={{ width: 52, height: 52, borderRadius: 26 }}>
        <Tap
          onPress={() => router.push("/search")}
          style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
          accessibilityRole="button"
          accessibilityLabel="Search everything"
        >
          <Ionicons name="search" size={22} color={p.text} />
        </Tap>
      </Glass>
    </View>
  );
}

/** The account's picture, or its initials on a colour. */
export function Avatar({
  name,
  handle,
  url,
  size,
}: {
  name: string | null;
  handle: string;
  url: string | null;
  size: number;
}) {
  const [failed, setFailed] = useState(false);
  if (url && !failed) {
    return (
      <Image
        source={{ uri: url }}
        onError={() => setFailed(true)}
        style={{ width: size, height: size, borderRadius: size / 2 }}
        accessibilityIgnoresInvertColors
      />
    );
  }
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: avatarColor(handle),
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text
        style={{
          fontFamily: BOLD,
          fontSize: Math.max(9, Math.round(size * 0.36)),
          color: "#111827",
        }}
      >
        {initials(name, handle)}
      </Text>
    </View>
  );
}

export function PlatformIcon({ platform, size = 16 }: { platform: MapPlatform; size?: number }) {
  const p = usePalette();
  if (platform === "reddit")
    return <Ionicons name="logo-reddit" size={size} color="#ff4500" accessibilityLabel="Reddit" />;
  return platform === "youtube" ? (
    <Ionicons name="logo-youtube" size={size} color="#ff0000" accessibilityLabel="YouTube" />
  ) : (
    <Ionicons name="logo-x" size={size - 2} color={p.text} accessibilityLabel="X" />
  );
}

/** Over a Reddit item: whether it is a post or a comment, and where. */
export function ItemLabel({ item }: { item: MapItem }) {
  const p = usePalette();
  const label = itemLabel(item);
  return label ? (
    <Text
      numberOfLines={1}
      style={{
        fontFamily: BOLD,
        fontSize: 12,
        lineHeight: 16,
        color: p.accentText,
        marginBottom: 2,
      }}
    >
      {label}
    </Text>
  ) : null;
}

/** A purple bullet line. */
export function Bullet({ children }: { children: ReactNode }) {
  const p = usePalette();
  return (
    <View className="flex-row" style={{ gap: 8 }}>
      <Text style={{ fontFamily: BOLD, color: neon[600], fontSize: 14 }}>•</Text>
      <Text style={{ flex: 1, fontFamily: FONT, fontSize: 14, lineHeight: 20, color: p.body }}>
        {children}
      </Text>
    </View>
  );
}

/** A line while something works, with a small spinner. */
export function WorkingLine({ text }: { text: string }) {
  const p = usePalette();
  return (
    <View className="flex-row items-center" style={{ gap: 8 }}>
      <ActivityIndicator size="small" color={neon[600]} />
      <Text style={{ flex: 1, fontFamily: FONT, fontSize: 14, color: p.soft }}>{text}</Text>
    </View>
  );
}

/** A prompt to paste into an AI, with a Copy pill (as in LessonCard). */
export function TryItCard({ prompt }: { prompt: string }) {
  const p = usePalette();
  const [copied, setCopied] = useState(false);
  function copy() {
    void Clipboard.setStringAsync(prompt).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }
  return (
    <LilacCard style={{ paddingHorizontal: 14, paddingVertical: 12 }}>
      <View className="flex-row items-center">
        <Text
          style={{
            flex: 1,
            fontFamily: BOLD,
            fontSize: 12,
            letterSpacing: 0.7,
            textTransform: "uppercase",
            color: p.lilacLabel,
          }}
        >
          Try it
        </Text>
        <Pressable
          onPress={copy}
          className="flex-row items-center"
          style={{
            gap: 4,
            minHeight: 44,
            paddingHorizontal: 12,
            justifyContent: "center",
          }}
          accessibilityRole="button"
          accessibilityLabel="Copy the prompt"
        >
          <View
            className="flex-row items-center"
            style={{
              gap: 4,
              minHeight: 32,
              paddingHorizontal: 12,
              borderWidth: 1,
              borderColor: p.control,
              borderRadius: 999,
              backgroundColor: p.inset,
            }}
          >
            <Ionicons name={copied ? "checkmark" : "copy-outline"} size={15} color={neon[700]} />
            <Text style={{ fontFamily: BOLD, fontSize: 13, color: p.text }}>
              {copied ? "Copied" : "Copy"}
            </Text>
          </View>
        </Pressable>
      </View>
      <Text
        selectable
        style={{
          marginTop: 4,
          backgroundColor: p.inset,
          borderRadius: 6,
          padding: 10,
          fontFamily: FONT,
          fontSize: 13,
          lineHeight: 19,
          color: p.body,
        }}
      >
        {prompt}
      </Text>
    </LilacCard>
  );
}
