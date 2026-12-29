import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { Ionicons } from "@expo/vector-icons";
import type { ClipLesson } from "@cliphy/shared";
import { neon } from "@cliphy/shared";
import { brutalShadowSm } from "../lib/theme";

/** What a saved post teaches, and a prompt to paste into an AI to apply it. */
export function LessonCard({ lesson }: { lesson: ClipLesson }) {
  const [copied, setCopied] = useState(false);

  function copy() {
    void Clipboard.setStringAsync(lesson.prompt).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  return (
    <View
      className="mb-5 border-2 border-black dark:border-[#505050] rounded-lg bg-[#ede0f8] dark:bg-[#2a2032] p-4 gap-3"
      style={brutalShadowSm()}
    >
      <View className="gap-1">
        <Text
          className="text-xs font-bold uppercase text-[#5e2e8e] dark:text-[#d5b8f0]"
          style={{ fontFamily: "DMSans", letterSpacing: 0.6 }}
        >
          Lesson
        </Text>
        <Text
          className="text-base text-[#111827] dark:text-white"
          style={{ fontFamily: "DMSans", lineHeight: 22 }}
        >
          {lesson.lesson}
        </Text>
      </View>
      <View className="gap-2">
        <View className="flex-row items-center">
          <Text
            className="flex-1 text-xs font-bold uppercase text-[#5e2e8e] dark:text-[#d5b8f0]"
            style={{ fontFamily: "DMSans", letterSpacing: 0.6 }}
          >
            Try it
          </Text>
          <Pressable
            onPress={copy}
            className="flex-row items-center gap-1 px-3 border-2 border-black dark:border-[#505050] rounded-full bg-white dark:bg-[#1e1e1e]"
            style={{ minHeight: 36 }}
            accessibilityRole="button"
            accessibilityLabel="Copy the prompt"
          >
            <Ionicons name={copied ? "checkmark" : "copy-outline"} size={16} color={neon[700]} />
            <Text
              className="text-sm font-bold text-[#111827] dark:text-white"
              style={{ fontFamily: "DMSans" }}
            >
              {copied ? "Copied" : "Copy"}
            </Text>
          </Pressable>
        </View>
        <Text
          selectable
          className="text-sm text-[#1f2937] dark:text-[#e5e7eb] bg-white dark:bg-[#1e1e1e] rounded-md p-3"
          style={{ fontFamily: "DMSans", lineHeight: 20 }}
        >
          {lesson.prompt}
        </Text>
      </View>
    </View>
  );
}
