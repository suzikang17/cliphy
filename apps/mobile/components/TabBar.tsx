import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { requestCapture } from "../lib/captureBus";
import { FONT, LINE, hardShadow, useSheetTheme } from "./ui";

/** Library on the left, and a round plus in the middle that saves something new. */
export function TabBar({ state, navigation }: BottomTabBarProps) {
  const t = useSheetTheme();
  const insets = useSafeAreaInsets();
  const active = state.routes[state.index]?.name;
  const onLibrary = active === "index";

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
      <View style={{ flex: 1, flexDirection: "row" }}>
        <Pressable
          onPress={() => navigation.navigate("index")}
          accessibilityRole="tab"
          accessibilityLabel="Library"
          accessibilityState={{ selected: onLibrary }}
          style={{ flex: 1, alignItems: "center", paddingVertical: 4 }}
        >
          <Ionicons name="grid-outline" size={24} color={onLibrary ? t.accent : t.muted} />
          <Text
            style={{
              fontFamily: FONT,
              fontSize: 11,
              marginTop: 3,
              fontWeight: onLibrary ? "700" : "500",
              color: onLibrary ? t.text : t.muted,
            }}
          >
            Library
          </Text>
        </Pressable>
      </View>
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
      <View style={{ flex: 1 }} />
    </View>
  );
}
