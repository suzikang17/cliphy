import { useCallback, useRef, useState } from "react";
import {
  LayoutAnimation,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { neon } from "@cliphy/shared";
import { clipSaved } from "../lib/clipEvents";
import { nextCompact } from "../lib/home";
import { CaptureSheet } from "./CaptureSheet";
import { Glass } from "./Glass";
import { MEDIUM, Tap, usePalette } from "./mapsUi";

/** What a page leaves free at its end, so its last row clears the bar. */
export const BAR_SPACE = 128;
export const BAR_HEIGHT = 52;

/** How far the bar sits from the bottom edge. */
export function useBarBottom(): number {
  return Math.max(useSafeAreaInsets().bottom, 16);
}

/** The bar's size, from how the page under it scrolls. */
export function useBar() {
  const [compact, setCompact] = useState(false);
  const now = useRef(false);
  const before = useRef(0);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    const next = nextCompact(now.current, y, before.current);
    before.current = y;
    if (next === now.current) return;
    now.current = next;
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setCompact(next);
  }, []);
  return { compact, onScroll };
}

/** Search and add, floating at the bottom of the main pages. Small while you scroll down. */
export function BottomBar({ compact }: { compact: boolean }) {
  const router = useRouter();
  const p = usePalette();
  const bottom = useBarBottom();
  const [adding, setAdding] = useState(false);
  const height = compact ? 44 : BAR_HEIGHT;
  return (
    <>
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
        <Glass
          style={{
            height,
            borderRadius: height / 2,
            ...(compact ? { width: 132 } : { flex: 1, maxWidth: 560 }),
          }}
        >
          <Tap
            onPress={() => router.push("/search")}
            style={{
              flex: 1,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 10,
            }}
            accessibilityRole="search"
            accessibilityLabel="Search or paste a link"
          >
            <Ionicons name="search" size={20} color={p.accentText} />
            <Text numberOfLines={1} style={{ fontFamily: MEDIUM, fontSize: 16, color: p.text }}>
              {compact ? "Search" : "Search or paste a link"}
            </Text>
          </Tap>
        </Glass>
        {compact ? null : (
          <GlassButton icon="add" label="Save something new" onPress={() => setAdding(true)} />
        )}
      </View>
      <CaptureSheet
        visible={adding}
        onClose={() => setAdding(false)}
        // No id: the lists only read their first page again.
        onCaptured={() => clipSaved("")}
      />
    </>
  );
}

/** A round glass button beside the bar. */
export function GlassButton({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  const p = usePalette();
  return (
    <Glass style={{ width: BAR_HEIGHT, height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2 }}>
      <Tap
        onPress={onPress}
        style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <Ionicons name={icon} size={24} color={icon === "add" ? neon[600] : p.text} />
      </Tap>
    </Glass>
  );
}
