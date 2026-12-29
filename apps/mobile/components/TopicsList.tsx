import { useCallback, useState } from "react";
import { Image, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import type { LibraryTopics, Summary } from "@cliphy/shared";
import { neon } from "@cliphy/shared";
import { getTopics, refreshTopics } from "../lib/api";
import { errorText } from "../lib/errorText";
import { shortDate } from "../lib/maps";
import { topicCountLine, topicThumbs } from "../lib/topics";
import { usePoll } from "../lib/usePoll";
import { ClipLoader } from "./ClipLoader";
import { Card, FONT, MainButton, QuietButton, WorkingLine, usePalette } from "./mapsUi";

/** The Library › Topics tab: your clips grouped by idea. `clips` are those already loaded, for pictures. */
export function TopicsList({ clips }: { clips: Summary[] }) {
  const router = useRouter();
  const p = usePalette();
  const [data, setData] = useState<LibraryTopics | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await getTopics());
      setProblem(null);
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  usePoll(() => void load(), data?.status === "working");

  async function findTopics() {
    setStarting(true);
    try {
      await refreshTopics();
      setData((d) => ({
        status: "working",
        topics: d?.topics ?? [],
        refreshedAt: d?.refreshedAt ?? null,
        error: null,
      }));
      setProblem(null);
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setStarting(false);
    }
  }

  const body = (() => {
    if (!data) {
      return problem ? (
        <View style={{ gap: 12 }}>
          <Text style={{ fontFamily: FONT, fontSize: 14, color: p.soft }}>{problem}</Text>
          <QuietButton label="Retry" onPress={() => void load()} />
        </View>
      ) : (
        <ClipLoader />
      );
    }
    if (data.status === "none") {
      return (
        <View style={{ gap: 14, paddingTop: 24 }}>
          <Text style={{ fontFamily: FONT, fontSize: 18, fontWeight: "700", color: p.text }}>
            Topics
          </Text>
          <Text style={{ fontFamily: FONT, fontSize: 14, lineHeight: 20, color: p.soft }}>
            Your saved clips, grouped by idea, with what they say together.
          </Text>
          <MainButton label="Find my topics" busy={starting} onPress={() => void findTopics()} />
          {problem ? (
            <Text style={{ fontFamily: FONT, fontSize: 13, color: p.soft }}>{problem}</Text>
          ) : null}
        </View>
      );
    }
    if (data.status === "working" && data.topics.length === 0) {
      return <WorkingLine text="Grouping your clips…" />;
    }
    if (data.status === "failed" && data.topics.length === 0) {
      return (
        <View style={{ gap: 12 }}>
          <Text style={{ fontFamily: FONT, fontSize: 14, color: p.soft }}>
            {data.error || "Error"}
          </Text>
          <QuietButton label="Retry" onPress={() => void findTopics()} />
        </View>
      );
    }
    return (
      <View style={{ gap: 12 }}>
        <View className="flex-row items-center" style={{ gap: 8 }}>
          <Text style={{ flex: 1, fontFamily: FONT, fontSize: 13, color: p.muted }}>
            Grouped from what you saved.
          </Text>
          {data.status === "working" ? null : (
            <Pressable
              onPress={() => void findTopics()}
              disabled={starting}
              style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 4 }}
              accessibilityRole="button"
              accessibilityLabel="Refresh topics"
            >
              <Text
                style={{ fontFamily: FONT, fontSize: 13, fontWeight: "700", color: p.accentText }}
              >
                Refresh{data.refreshedAt ? ` · ${shortDate(data.refreshedAt)}` : ""}
              </Text>
            </Pressable>
          )}
        </View>
        {data.status === "working" ? <WorkingLine text="Grouping your clips…" /> : null}
        {data.status === "failed" ? (
          <View className="flex-row items-center" style={{ gap: 12 }}>
            <Text style={{ flex: 1, fontFamily: FONT, fontSize: 13, color: p.soft }}>
              {data.error || "Error"}
            </Text>
            <QuietButton label="Retry" onPress={() => void findTopics()} />
          </View>
        ) : null}
        {problem ? (
          <Text style={{ fontFamily: FONT, fontSize: 13, color: p.soft }}>{problem}</Text>
        ) : null}
        {data.topics.map((topic) => {
          const thumbs = topicThumbs(topic, clips);
          const more = topic.clipCount - thumbs.length;
          return (
            <Card
              key={topic.key}
              onPress={() => router.push(`/topics/${encodeURIComponent(topic.key)}` as never)}
              accessibilityLabel={`${topic.title}, ${topicCountLine(topic)}`}
              style={{ padding: 12 }}
            >
              <View className="flex-row items-baseline" style={{ gap: 8 }}>
                <Text
                  style={{
                    flex: 1,
                    fontFamily: FONT,
                    fontSize: 16,
                    fontWeight: "700",
                    color: p.text,
                  }}
                >
                  {topic.title}
                </Text>
                <Text style={{ fontFamily: FONT, fontSize: 12, color: p.muted }}>
                  {topicCountLine(topic)}
                </Text>
              </View>
              {topic.summary ? (
                <Text
                  numberOfLines={3}
                  style={{
                    fontFamily: FONT,
                    fontSize: 13,
                    lineHeight: 19,
                    color: p.soft,
                    marginTop: 6,
                  }}
                >
                  {topic.summary}
                </Text>
              ) : null}
              {thumbs.length ? (
                <View className="flex-row" style={{ gap: 6, marginTop: 10 }} aria-hidden>
                  {thumbs.map((uri) => (
                    <Image
                      key={uri}
                      source={{ uri }}
                      style={{ width: 64, height: 36, borderRadius: 4, backgroundColor: p.track }}
                    />
                  ))}
                  {more > 0 ? (
                    <View
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 4,
                        backgroundColor: p.track,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text
                        style={{ fontFamily: FONT, fontSize: 11, fontWeight: "700", color: p.soft }}
                      >
                        +{more}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </Card>
          );
        })}
      </View>
    );
  })();

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, paddingBottom: 120 }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void load();
          }}
          tintColor={neon[600]}
        />
      }
    >
      {body}
    </ScrollView>
  );
}
