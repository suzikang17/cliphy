import { useCallback, useEffect, useState } from "react";
import { Image, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { LibraryTopic, Summary } from "@cliphy/shared";
import { getTopic, makeTopicPlan } from "../../lib/api";
import { errorText } from "../../lib/errorText";
import { clipKindsLine, clipThumb, clipTitle, topicLessons } from "../../lib/topics";
import { QueueCardSkeleton } from "../../components/Skeleton";
import {
  FONT,
  LilacCard,
  MainButton,
  QuietButton,
  SectionLabel,
  TopBar,
  usePalette,
} from "../../components/mapsUi";

/** One topic in your Library: what its clips say together, and a plan from them. */
export default function TopicScreen() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const router = useRouter();
  const p = usePalette();
  const [topic, setTopic] = useState<LibraryTopic | null>(null);
  const [clips, setClips] = useState<Summary[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [planning, setPlanning] = useState(false);
  const [planProblem, setPlanProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getTopic(key);
      setTopic(res.topic);
      setClips(res.clips);
      setProblem(null);
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [key]);

  useEffect(() => {
    void load();
  }, [load]);

  async function plan() {
    if (planning) return;
    setPlanning(true);
    setPlanProblem(null);
    try {
      const { clip } = await makeTopicPlan(key);
      router.push(`/summary/${clip.id}` as never);
    } catch (err) {
      setPlanProblem(errorText(err));
    } finally {
      setPlanning(false);
    }
  }

  const openClip = (id: string) => router.push(`/summary/${id}` as never);
  const lessons = topicLessons(clips);
  const kinds = clipKindsLine(clips);

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: p.bg }}>
      <TopBar />
      {loading ? (
        <View className="px-4 py-4 gap-3">
          <QueueCardSkeleton />
          <QueueCardSkeleton />
        </View>
      ) : !topic ? (
        <View style={{ padding: 16, gap: 12 }}>
          <Text style={{ fontFamily: FONT, fontSize: 14, color: p.soft }}>
            {problem ?? "Error"}
          </Text>
          <QuietButton label="Retry" onPress={() => void load()} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 18 }}>
          <View>
            <Text
              style={{
                fontFamily: FONT,
                fontSize: 22,
                lineHeight: 28,
                fontWeight: "700",
                color: p.text,
              }}
              accessibilityRole="header"
            >
              {topic.title}
            </Text>
            <Text style={{ fontFamily: FONT, fontSize: 13, color: p.muted, marginTop: 2 }}>
              {topic.clipCount} {topic.clipCount === 1 ? "clip" : "clips"}
              {kinds ? ` · ${kinds}` : ""}
            </Text>
          </View>

          {topic.summary ? (
            <View>
              <SectionLabel>What your clips say</SectionLabel>
              <Text style={{ fontFamily: FONT, fontSize: 15, lineHeight: 22, color: p.body }}>
                {topic.summary}
              </Text>
            </View>
          ) : null}

          {topic.agree || topic.differ ? (
            <View style={{ gap: 8 }}>
              {topic.agree ? (
                <View className="flex-row" style={{ gap: 8 }}>
                  <Text
                    style={{ fontFamily: FONT, fontSize: 14, fontWeight: "700", color: p.agree }}
                  >
                    Agree
                  </Text>
                  <Text
                    style={{
                      flex: 1,
                      fontFamily: FONT,
                      fontSize: 14,
                      lineHeight: 20,
                      color: p.body,
                    }}
                  >
                    {topic.agree}
                  </Text>
                </View>
              ) : null}
              {topic.differ ? (
                <View className="flex-row" style={{ gap: 8 }}>
                  <Text
                    style={{ fontFamily: FONT, fontSize: 14, fontWeight: "700", color: p.differ }}
                  >
                    Differ
                  </Text>
                  <Text
                    style={{
                      flex: 1,
                      fontFamily: FONT,
                      fontSize: 14,
                      lineHeight: 20,
                      color: p.body,
                    }}
                  >
                    {topic.differ}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          <View style={{ gap: 8 }}>
            <MainButton
              label="Make a plan from these"
              busy={planning}
              onPress={() => void plan()}
            />
            {planProblem ? (
              <Text
                style={{ fontFamily: FONT, fontSize: 13, color: p.soft }}
                accessibilityRole="alert"
              >
                {planProblem}
              </Text>
            ) : null}
          </View>

          {lessons.length ? (
            <View>
              <SectionLabel>Lessons in this topic</SectionLabel>
              <View style={{ gap: 8 }}>
                {lessons.map(({ clip, lesson }) => (
                  <LilacCard
                    key={clip.id}
                    onPress={() => openClip(clip.id)}
                    accessibilityLabel={lesson.lesson}
                    style={{ paddingHorizontal: 12, paddingVertical: 10 }}
                  >
                    <Text style={{ fontFamily: FONT, fontSize: 14, lineHeight: 20, color: p.text }}>
                      {lesson.lesson}
                    </Text>
                    <Text
                      style={{
                        fontFamily: FONT,
                        fontSize: 12,
                        fontWeight: "700",
                        color: p.lilacLabel,
                        marginTop: 6,
                      }}
                    >
                      Try it ›
                    </Text>
                  </LilacCard>
                ))}
              </View>
            </View>
          ) : null}

          {clips.length ? (
            <View>
              <SectionLabel>Clips</SectionLabel>
              <View style={{ gap: 4 }}>
                {clips.map((clip) => {
                  const thumb = clipThumb(clip);
                  const title = clipTitle(clip);
                  return (
                    <Pressable
                      key={clip.id}
                      onPress={() => openClip(clip.id)}
                      className="flex-row items-center"
                      style={({ pressed }) => ({
                        gap: 10,
                        minHeight: 44,
                        paddingVertical: 4,
                        opacity: pressed ? 0.6 : 1,
                      })}
                      accessibilityRole="button"
                      accessibilityLabel={title}
                    >
                      {thumb ? (
                        <Image
                          source={{ uri: thumb }}
                          style={{
                            width: 64,
                            height: 36,
                            borderRadius: 4,
                            backgroundColor: p.track,
                          }}
                          accessibilityIgnoresInvertColors
                        />
                      ) : (
                        <View
                          style={{
                            width: 64,
                            height: 36,
                            borderRadius: 4,
                            backgroundColor: p.track,
                          }}
                        />
                      )}
                      <Text
                        numberOfLines={2}
                        style={{
                          flex: 1,
                          fontFamily: FONT,
                          fontSize: 14,
                          lineHeight: 18,
                          fontWeight: "500",
                          color: p.text,
                        }}
                      >
                        {title}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
