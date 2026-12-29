import { View, Text } from "react-native";
export { originalText } from "../lib/originalText";

/** The text in paragraphs: one long Text block is slow to lay out on a phone. */
export function OriginalText({ text }: { text: string }) {
  const paragraphs = text.split(/\n{2,}/).filter((p) => p.trim());
  return (
    <View className="gap-3">
      {paragraphs.map((p, i) => (
        <Text
          key={i}
          selectable
          className="text-base text-[#1f2937] dark:text-[#f0f0f0] leading-6"
          style={{ fontFamily: "DMSans" }}
        >
          {p.trim()}
        </Text>
      ))}
    </View>
  );
}
