import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Text, View } from "react-native";
import { neon } from "@cliphy/shared";
import { brutalShadowSm } from "../lib/theme";

/** What the loader says while it works, one at a time. */
export const LOADING_LINES = [
  "Gathering your clips",
  "Dusting off the good stuff",
  "Finding where you left off",
  "Almost there",
];

const CARD_COLORS = [neon[200], neon[400], neon[600]];

/**
 * Three little clip cards hopping in a wave, and a line that changes every
 * couple of seconds. `compact` is the version at the foot of the list while
 * the next page loads. Holds still when the phone asks for reduced motion.
 */
export function ClipLoader({ compact = false }: { compact?: boolean }) {
  const hops = useRef(CARD_COLORS.map(() => new Animated.Value(0))).current;
  const [line, setLine] = useState(0);
  const [still, setStill] = useState(false);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setStill);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setStill);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (still) return;
    const wave = Animated.loop(
      Animated.stagger(
        140,
        hops.map((hop) =>
          Animated.sequence([
            Animated.timing(hop, {
              toValue: 1,
              duration: 260,
              easing: Easing.out(Easing.quad),
              useNativeDriver: true,
            }),
            Animated.timing(hop, {
              toValue: 0,
              duration: 320,
              easing: Easing.bounce,
              useNativeDriver: true,
            }),
          ]),
        ),
      ),
    );
    wave.start();
    return () => wave.stop();
  }, [hops, still]);

  useEffect(() => {
    if (compact) return;
    const t = setInterval(() => setLine((n) => (n + 1) % LOADING_LINES.length), 2200);
    return () => clearInterval(t);
  }, [compact]);

  const size = compact ? 14 : 22;
  return (
    <View
      // Full size fills the screen, so what sits below the list (the usage
      // bar, the tab bar) stays at the bottom while it loads.
      className={compact ? "items-center py-6" : "flex-1 items-center justify-center"}
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
    >
      <View className="flex-row" style={{ gap: size / 2 }}>
        {hops.map((hop, i) => (
          <Animated.View
            key={i}
            className="border-2 border-black dark:border-[#505050]"
            style={{
              width: size,
              height: size * 1.3,
              borderRadius: 4,
              backgroundColor: CARD_COLORS[i],
              ...brutalShadowSm(),
              transform: [
                { translateY: hop.interpolate({ inputRange: [0, 1], outputRange: [0, -size] }) },
                {
                  rotate: hop.interpolate({
                    inputRange: [0, 1],
                    outputRange: ["0deg", i % 2 ? "8deg" : "-8deg"],
                  }),
                },
              ],
            }}
          />
        ))}
      </View>
      {!compact && (
        <Text
          className="mt-6 text-base text-[#6b7280] dark:text-[#a3a3a3]"
          style={{ fontFamily: "DMSans-Medium" }}
        >
          {LOADING_LINES[line]}…
        </Text>
      )}
    </View>
  );
}
