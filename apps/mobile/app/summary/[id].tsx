import { useEffect, useState } from "react";
import { View, Text, ScrollView, Pressable, Linking, Image } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import type { Summary } from "@cliphy/shared";
import { neon } from "@cliphy/shared";
import { getSummary, getRelatedClips } from "../../lib/api";
import { SummaryContent } from "../../components/SummaryContent";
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
            <View className="flex-row p-3 gap-3">
              {summary.sourceType !== "image" && postImage ? (
                <Image
                  source={{ uri: postImage }}
                  style={{ width: 96, height: 96, borderRadius: 6 }}
                  resizeMode="cover"
                  accessibilityLabel="Image from the post"
                />
              ) : summary.sourceType !== "image" && summary.videoId ? (
                <Image
                  source={{ uri: `https://i.ytimg.com/vi/${summary.videoId}/mqdefault.jpg` }}
                  style={{ width: 128, height: 72, borderRadius: 6 }}
                  resizeMode="cover"
                  accessibilityLabel="Video thumbnail"
                />
              ) : null}
              <View className="flex-1">
                <Text
                  className="text-base font-bold text-[#111827] dark:text-white"
                  style={{ fontFamily: "DMSans" }}
                >
                  {summary.videoTitle}
                </Text>
                {summary.videoChannel && (
                  <Text
                    className="text-sm text-[#6b7280] dark:text-[#9ca3af] mt-0.5"
                    style={{ fontFamily: "DMSans" }}
                  >
                    {summary.videoChannel}
                  </Text>
                )}
                {(() => {
                  const openUrl =
                    summary.sourceType === "youtube" ? summary.videoUrl : summary.sourceUrl;
                  if (!openUrl || summary.sourceType === "image") return null;
                  const label =
                    summary.sourceType === "youtube"
                      ? "Watch on YouTube →"
                      : summary.sourceType === "tweet"
                        ? "Open on X →"
                        : summary.sourceType === "podcast"
                          ? "Open episode →"
                          : "Open link →";
                  return (
                    <Pressable
                      onPress={() => Linking.openURL(openUrl)}
                      className="mt-2"
                      style={{ minHeight: 44, justifyContent: "center" }}
                      accessibilityRole="link"
                      accessibilityLabel={label}
                    >
                      <Text
                        className="text-sm font-bold"
                        style={{ fontFamily: "DMSans", color: neon[600] }}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })()}
              </View>
            </View>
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

          <SummaryContent
            summary={summary}
            onTagsChange={(patch) => setSummary((prev) => (prev ? { ...prev, ...patch } : prev))}
          />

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
