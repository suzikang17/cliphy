import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { requestCapture } from "../lib/captureBus";
import { badgeText, getInboxCount, onInboxCount } from "../lib/inbox";
import { FONT, LINE, hardShadow, useSheetTheme } from "./ui";

/** Inbox on the left, Library on the right, and a round plus in the middle that saves something new. */
export function TabBar({ state, navigation }: BottomTabBarProps) {
  const t = useSheetTheme();
  const insets = useSafeAreaInsets();
  const active = state.routes[state.index]?.name;
  const onLibrary = active === "index";
  const [count, setCount] = useState(getInboxCount);
  useEffect(() => onInboxCount(setCount), []);

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: t.bg,
        borderTopWidth: LINE,
        borderTopColor: t.line,
        paddingTop: 8,
        paddingBottom: Math.max(insets.bottom, 10),
        paddingHorizontal: 12,
      }}
    >
      {/* Equal halves keep the middle button in the middle. */}
      <TabButton
        label="Inbox"
        icon="file-tray-outline"
        selected={active === "inbox"}
        badge={badgeText(count)}
        onPress={() => navigation.navigate("inbox")}
      />
      <View style={{ width: 72, alignItems: "center" }}>
        <Pressable
          onPress={() => {
            // The sheet belongs to Library: go there first, then open it.
            if (!onLibrary) {
              navigation.navigate("index");
              setTimeout(requestCapture, 80);
            } else {
              requestCapture();
            }
          }}
          accessibilityRole="button"
          accessibilityLabel="Save something new"
          style={{
            width: 52,
            height: 52,
            marginTop: -30,
            borderRadius: 26,
            borderWidth: LINE,
            borderColor: t.line,
            backgroundColor: t.fill,
            alignItems: "center",
            justifyContent: "center",
            ...hardShadow(t.line),
          }}
        >
          <Ionicons name="add" size={28} color="#fff" />
        </Pressable>
      </View>
      <TabButton
        label="Library"
        icon="grid-outline"
        selected={onLibrary}
        onPress={() => navigation.navigate("index")}
      />
    </View>
  );
}

function TabButton({
  label,
  icon,
  selected,
  badge,
  onPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  selected: boolean;
  badge?: string;
  onPress: () => void;
}) {
  const t = useSheetTheme();
  return (
    <View style={{ flex: 1, flexDirection: "row" }}>
      <Pressable
        onPress={onPress}
        accessibilityRole="tab"
        accessibilityLabel={badge ? `${label}, ${badge}` : label}
        accessibilityState={{ selected }}
        style={{ flex: 1, alignItems: "center", paddingVertical: 4 }}
      >
        <View>
          <Ionicons name={icon} size={24} color={selected ? t.accent : t.muted} />
          {badge ? (
            <View
              style={{
                position: "absolute",
                top: -5,
                left: 16,
                minWidth: 18,
                height: 18,
                paddingHorizontal: 4,
                borderRadius: 9,
                backgroundColor: t.fill,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontFamily: FONT, fontSize: 11, fontWeight: "700", color: "#fff" }}>
                {badge}
              </Text>
            </View>
          ) : null}
        </View>
        <Text
          style={{
            fontFamily: FONT,
            fontSize: 11,
            marginTop: 3,
            fontWeight: selected ? "700" : "500",
            color: selected ? t.text : t.muted,
          }}
        >
          {label}
        </Text>
      </Pressable>
    </View>
  );
}
