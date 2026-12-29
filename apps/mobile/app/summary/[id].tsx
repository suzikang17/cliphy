import { useEffect, useState } from "react";
import { View, Text, ScrollView, Pressable, Linking, Image } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import type { Summary } from "@cliphy/shared";
import { neon, formatTimeSaved } from "@cliphy/shared";
import { getSummary, getRelatedClips } from "../../lib/api";
import { SummaryContent } from "../../components/SummaryContent";
import { OriginalText, originalText } from "../../components/OriginalText";
import { ClipCard } from "../../components/ClipCard";
import { QueueCardSkeleton } from "../../components/Skeleton";
import { brutalShadowSm } from "../../lib/theme";
import { VoicePlayer } from "../../components/VoicePlayer";
import { voiceStatus } from "../../lib/voiceNote";
import { tweetImage } from "../../lib/tweet";

export default function SummaryDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [related, setRelated] = useState<Summary[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"summary" | "original">("summary");

  useEffect(() => {
    getSummary(id)
      .then((res) => setSummary(res.summary))
      .catch(console.error)
      .finally(() => setLoading(false));
    getRelatedClips(id)
      .then(setRelated)
      .catch(() => {});
  }, [id]);

  // A voice note fills in over a few seconds: its words first, then its
  // summary, category and tags. Read it again until they are there.
  const waiting =
    summary?.sourceType === "voice" &&
    summary.status !== "failed" &&
    (summary.status !== "completed" || !summary.summaryJson);
  useEffect(() => {
    if (!waiting) return;
    let tries = 0;
    const timer = setInterval(() => {
      // Give up after a minute and a half; reopening the note reads it again.
      if (++tries > 30) return clearInterval(timer);
      getSummary(id)
        .then((res) => setSummary(res.summary))
        .catch(() => {});
    }, 3000);
    return () => clearInterval(timer);
  }, [id, waiting]);

  const postImage = summary
    ? (tweetImage(summary) ??
      (summary.sourceType === "web" && /^https?:/.test(summary.heroImageUrl ?? "")
        ? summary.heroImageUrl
        : null))
    : null;

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-white dark:bg-[#1e1e1e]">
      {/* Header */}
      <View className="flex-row items-center px-2 py-1 border-b border-[#e5e7eb] dark:border-[#2a2a2a]">
        <Pressable
          onPress={() => router.back()}
          style={{
            minHeight: 44,
            minWidth: 44,
            justifyContent: "center",
            alignItems: "center",
            flexDirection: "row",
            paddingHorizontal: 8,
          }}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={20} color={neon[600]} />
          <Text
            className="text-base font-bold ml-1"
            style={{ fontFamily: "DMSans", color: neon[600] }}
          >
            Back
          </Text>
        </Pressable>
      </View>

      {loading ? (
        <View className="px-4 py-4 gap-3">
          <QueueCardSkeleton />
          <QueueCardSkeleton />
        </View>
      ) : summary ? (
        <ScrollView contentContainerClassName="px-4 py-4">
          {/* Video info header */}
          <View
            className="border-2 border-black dark:border-[#505050] rounded-lg mb-5 bg-[#f9fafb] dark:bg-[#282828] overflow-hidden"
            style={brutalShadowSm()}
          >
            {/* A saved picture is the point, so it is shown large. Anything
                else is about its words: its picture is a thumbnail beside the
                title, big enough to tell what it shows. */}
            {summary.sourceType === "image" && summary.heroImageUrl ? (
              <Image
                source={{ uri: summary.heroImageUrl }}
                style={{ width: "100%", aspectRatio: 3 / 4 }}
                resizeMode="contain"
                accessibilityLabel="Captured image"
              />
            ) : null}
            {(() => {
              // As in the extension: the picture and the title open the
              // original, and one small line under the title says whose it
              // is, how long, and where it opens. The words beside the
              // picture stand exactly as tall as the picture.
              const openUrl =
                summary.sourceType === "image"
                  ? null
                  : summary.sourceType === "youtube"
                    ? summary.videoUrl
                    : summary.sourceUrl;
              const open = openUrl ? () => void Linking.openURL(openUrl) : undefined;
              const where =
                summary.sourceType === "youtube"
                  ? { icon: "logo-youtube" as const, color: "#ff0000", label: "Watch on YouTube" }
                  : summary.sourceType === "tweet"
                    ? { icon: "logo-x" as const, color: undefined, label: "Open on X" }
                    : summary.sourceType === "podcast"
                      ? {
                          icon: "headset-outline" as const,
                          color: neon[600],
                          label: "Open episode",
                        }
                      : { icon: "open-outline" as const, color: neon[600], label: "Open link" };
              const thumb =
                summary.sourceType === "image"
                  ? null
                  : postImage
                    ? { uri: postImage, width: 90, height: 90, video: false }
                    : summary.videoId
                      ? {
                          uri: `https://i.ytimg.com/vi/${summary.videoId}/mqdefault.jpg`,
                          width: 160,
                          height: 90,
                          video: true,
                        }
                      : null;
              const length =
                summary.videoDurationSeconds && summary.videoDurationSeconds > 0
                  ? formatTimeSaved(summary.videoDurationSeconds)
                  : null;
              const meta = [summary.videoChannel, length].filter(Boolean).join(" · ");
              return (
                <View className="flex-row p-3 gap-3">
                  {thumb ? (
                    <Pressable
                      onPress={open}
                      disabled={!open}
                      accessibilityRole={open ? "link" : undefined}
                      accessibilityLabel={open ? where.label : undefined}
                    >
                      <Image
                        source={{ uri: thumb.uri }}
                        style={{ width: thumb.width, height: thumb.height, borderRadius: 6 }}
                        resizeMode="cover"
                        accessibilityLabel={thumb.video ? "Video thumbnail" : "Image from the post"}
                      />
                      {thumb.video ? (
                        <View
                          pointerEvents="none"
                          className="absolute inset-0 items-center justify-center"
                        >
                          <View
                            className="rounded-full items-center justify-center"
                            style={{ width: 30, height: 30, backgroundColor: "rgba(0,0,0,0.55)" }}
                          >
                            <Ionicons name="play" size={16} color="#ffffff" />
                          </View>
                        </View>
                      ) : null}
                    </Pressable>
                  ) : null}
                  <View
                    className="flex-1"
                    style={
                      thumb
                        ? { minHeight: thumb.height, justifyContent: "space-between" }
                        : undefined
                    }
                  >
                    <Pressable onPress={open} disabled={!open}>
                      <Text
                        className="text-base font-bold text-[#111827] dark:text-white"
                        style={{ fontFamily: "DMSans", lineHeight: 20 }}
                        numberOfLines={thumb ? 3 : undefined}
                      >
                        {summary.videoTitle}
                      </Text>
                    </Pressable>
                    {meta || open ? (
                      <View className="flex-row items-center mt-1">
                        <Text
                          className="flex-1 text-xs text-[#6b7280] dark:text-[#9ca3af]"
                          style={{ fontFamily: "DMSans" }}
                          numberOfLines={1}
                        >
                          {meta}
                        </Text>
                        {open ? (
                          <Pressable
                            onPress={open}
                            hitSlop={12}
                            accessibilityRole="link"
                            accessibilityLabel={where.label}
                          >
                            <Ionicons
                              name={where.icon}
                              size={18}
                              color={where.color ?? "#6b7280"}
                            />
                          </Pressable>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                </View>
              );
            })()}
          </View>

          {/* A voice note: play it back, and say so while its words are still being worked out. */}
          {summary.sourceType === "voice" ? (
            <View className="mb-5 gap-3">
              {typeof summary.sourceMetadata?.audioUrl === "string" ? (
                <VoicePlayer
                  url={summary.sourceMetadata.audioUrl}
                  seconds={
                    typeof summary.sourceMetadata.seconds === "number"
                      ? summary.sourceMetadata.seconds
                      : undefined
                  }
                />
              ) : null}
              {voiceStatus(summary) ? (
                <Text
                  className="text-sm text-[#6b7280] dark:text-[#b4b4be]"
                  style={{ fontFamily: "DMSans" }}
                >
                  {voiceStatus(summary)}
                </Text>
              ) : null}
            </View>
          ) : null}

          {(() => {
            // The summary first; what it was made from, in full, a tab away.
            const original = originalText(summary);
            const content = (
              <SummaryContent
                summary={summary}
                hideRaw={!!original}
                onTagsChange={(patch) =>
                  setSummary((prev) => (prev ? { ...prev, ...patch } : prev))
                }
              />
            );
            if (!original) return content;
            // Nothing summarized yet: the original is all there is to show.
            const shown = summary.summaryJson ? tab : "original";
            return (
              <>
                <View className="flex-row mb-4 border-2 border-black dark:border-[#505050] rounded-lg overflow-hidden">
                  {(
                    [
                      ["summary", "Summary"],
                      ["original", original.title],
                    ] as const
                  ).map(([key, label]) => (
                    <Pressable
                      key={key}
                      onPress={() => setTab(key)}
                      className="flex-1 items-center justify-center"
                      style={{
                        minHeight: 40,
                        backgroundColor: shown === key ? neon[600] : "transparent",
                      }}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: shown === key }}
                    >
                      <Text
                        className={`text-sm font-bold ${shown === key ? "text-white" : "text-[#6b7280] dark:text-[#9ca3af]"}`}
                        style={{ fontFamily: "DMSans" }}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                {shown === "summary" ? content : <OriginalText text={original.text} />}
              </>
            );
          })()}

          {related.length > 0 ? (
            <View className="mt-6">
              <Text
                className="text-base font-bold text-[#111827] dark:text-white mb-3"
                style={{ fontFamily: "DMSans" }}
              >
                Related
              </Text>
              <View className="gap-3">
                {related.map((r) => (
                  <ClipCard key={r.id} item={r} />
                ))}
              </View>
            </View>
          ) : null}
        </ScrollView>
      ) : (
        <View className="flex-1 items-center justify-center">
          <Text className="text-[#6b7280] dark:text-[#9ca3af]" style={{ fontFamily: "DMSans" }}>
            Summary not found
          </Text>
        </View>
      )}
    </SafeAreaView>
  );
}
