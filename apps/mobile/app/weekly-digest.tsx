import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, RefreshControl, ScrollView, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import type { VideoDigestResponse } from "@cliphy/shared";
import { neon } from "@cliphy/shared";
import {
  buildWeek,
  dismissDigestItem,
  getVideoDigest,
  keepDigestItem,
  queuePodcastEpisode,
  skipPodcastEpisode,
  updateSettings,
} from "../lib/api";
import { errorText } from "../lib/errorText";
import { withoutId } from "../lib/inbox";
import { usePoll } from "../lib/usePoll";
import { weekRange } from "../lib/week";
import { ClipLoader } from "../components/ClipLoader";
import { Chip, ClipRow, Heading } from "../components/ClipRow";
import { CreatorRow, EpisodeRow, VideoRow } from "../components/WeekRows";
import {
  FONT,
  MEDIUM,
  MainButton,
  QuietButton,
  TopBar,
  WorkingLine,
  usePalette,
} from "../components/mapsUi";

/** A week is made in a minute or two; after this long, stop waiting for it. */
const WAIT_MS = 6 * 60_000;

/**
 * Your week (ADR 0082): what you were into, the topics that grew, the creators
 * you added, what to open first, and new videos and episodes to save or skip.
 */
export default function YourWeekScreen() {
  const router = useRouter();
  const p = usePalette();
  const [week, setWeek] = useState<VideoDigestResponse | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [making, setMaking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // Saved or skipped while a load was on its way stays gone.
  const gone = useRef(new Set<string>());

  const load = useCallback(async () => {
    try {
      const next = await getVideoDigest();
      setWeek({
        ...next,
        items: next.items.filter((i) => !gone.current.has(i.id)),
        episodes: (next.episodes ?? []).filter((e) => !gone.current.has(e.id)),
      });
      setProblem(null);
      if (next.recap) setMaking(false);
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
  usePoll(() => void load(), making);
  useEffect(() => {
    if (!making) return;
    const timer = setTimeout(() => setMaking(false), WAIT_MS);
    return () => clearTimeout(timer);
  }, [making]);

  const failed = (err: unknown) => Alert.alert(errorText(err));

  function toggle(on: boolean) {
    setWeek((w) => (w ? { ...w, enabled: on } : w));
    // Turning it on makes the first one now.
    updateSettings({ weeklyDigest: on })
      .then(() => setMaking(on))
      .catch((err) => {
        setWeek((w) => (w ? { ...w, enabled: !on } : w));
        failed(err);
      });
  }

  function makeNow() {
    setMaking(true);
    buildWeek().catch((err) => {
      setMaking(false);
      failed(err);
    });
  }

  function act(id: string, call: Promise<unknown>, done: (w: VideoDigestResponse) => object) {
    setBusy(id);
    call
      .then(() => setWeek((w) => (w ? { ...w, ...done(w) } : w)))
      .catch(failed)
      .finally(() => setBusy(null));
  }
  const without = (id: string) => (w: VideoDigestResponse) => {
    gone.current.add(id);
    return { items: withoutId(w.items, id), episodes: withoutId(w.episodes, id) };
  };

  function body(w: VideoDigestResponse) {
    const { recap, items, episodes } = w;
    const quiet =
      recap && !recap.saved && !recap.creators.length && !recap.openFirst.length && !items.length;
    return (
      <>
        {recap ? (
          <View style={{ marginBottom: 10 }}>
            <Text style={{ fontFamily: FONT, fontSize: 13, lineHeight: 18, color: p.muted }}>
              {[
                weekRange(recap.weekStart, recap.weekEnd),
                recap.saved ? `${recap.saved} ${recap.saved === 1 ? "clip" : "clips"} saved` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
            {recap.intro || quiet ? (
              <Text
                style={{
                  fontFamily: FONT,
                  fontSize: 16,
                  lineHeight: 24,
                  color: p.body,
                  marginTop: 6,
                }}
              >
                {recap.intro || "A quiet week: nothing saved or opened."}
              </Text>
            ) : null}
          </View>
        ) : null}

        {recap?.topics.length ? (
          <View style={{ marginBottom: 14 }}>
            <Heading link="All topics" onLink={() => router.push("/topics")}>
              Topics
            </Heading>
            <View className="flex-row flex-wrap" style={{ gap: 8 }}>
              {recap.topics.map((t) => (
                <Chip
                  small
                  key={t.key}
                  label={`${t.title}, ${t.count} added`}
                  onPress={() => router.push(`/topics/${encodeURIComponent(t.key)}` as never)}
                >
                  <Text
                    numberOfLines={1}
                    style={{ flexShrink: 1, fontFamily: MEDIUM, fontSize: 13, color: p.lilacLabel }}
                  >
                    {t.title}
                  </Text>
                  <Text style={{ fontFamily: FONT, fontSize: 13, color: p.lilacLabel }}>
                    +{t.count}
                  </Text>
                </Chip>
              ))}
            </View>
          </View>
        ) : null}

        {recap?.creators.length ? (
          <View style={{ marginBottom: 10 }}>
            <Heading link="All creators" onLink={() => router.push("/creators")}>
              Creators you added
            </Heading>
            {recap.creators.map((c) => (
              <CreatorRow key={c.mapId} creator={c} />
            ))}
          </View>
        ) : null}

        {recap?.openFirst.length ? (
          <View style={{ marginBottom: 10 }}>
            <Heading link="All unread" onLink={() => router.push("/clips?filter=unread" as never)}>
              Not caught up yet
            </Heading>
            {recap.openFirst.map(({ clip, why }) => (
              <ClipRow key={clip.id} clip={clip} note={why} />
            ))}
          </View>
        ) : null}

        {items.length || episodes.length ? (
          <View style={{ marginBottom: 10 }}>
            <Heading>New for you</Heading>
            {items.map((item) => (
              <VideoRow
                key={item.id}
                item={item}
                busy={busy === item.id}
                onSave={() =>
                  act(item.id, keepDigestItem(item.id), (now) => ({
                    items: now.items.map((i) =>
                      i.id === item.id ? { ...i, keptClipId: item.id } : i,
                    ),
                  }))
                }
                onSkip={() => act(item.id, dismissDigestItem(item.id), without(item.id))}
              />
            ))}
            {episodes.map((e) =>
              e.kind === "episode" ? (
                <EpisodeRow
                  key={e.id}
                  episode={e}
                  busy={busy === e.id}
                  onSave={() => act(e.id, queuePodcastEpisode(e.id), without(e.id))}
                  onSkip={() => act(e.id, skipPodcastEpisode(e.id), without(e.id))}
                />
              ) : null,
            )}
          </View>
        ) : null}

        {making ? (
          <WorkingLine text="Making your week. It takes a minute or two." />
        ) : w.enabled && !recap ? (
          <View style={{ gap: 12 }}>
            <Text style={{ fontFamily: FONT, fontSize: 16, lineHeight: 24, color: p.body }}>
              Your first one comes on Sunday.
            </Text>
            <MainButton label="Make it now" onPress={makeNow} />
          </View>
        ) : null}

        <View className="flex-row items-center" style={{ gap: 12, minHeight: 60, marginTop: 14 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: MEDIUM, fontSize: 15, lineHeight: 20, color: p.text }}>
              Every Sunday
            </Text>
            <Text style={{ fontFamily: FONT, fontSize: 13, lineHeight: 18, color: p.muted }}>
              What you were into, what to open first, and up to five new videos.
            </Text>
          </View>
          <Switch
            value={w.enabled}
            onValueChange={toggle}
            trackColor={{ false: "#d1d5db", true: neon[500] }}
            thumbColor="white"
            accessibilityLabel="Make my week every Sunday"
          />
        </View>
      </>
    );
  }

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: p.bg }}>
      <TopBar title="Your week" />
      <ScrollView
        contentContainerStyle={{ alignItems: "center", paddingBottom: 48 }}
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
        <View style={{ width: "100%", maxWidth: 720, paddingHorizontal: 16, paddingTop: 4 }}>
          {week ? (
            body(week)
          ) : problem ? (
            <View style={{ gap: 12 }}>
              <Text style={{ fontFamily: FONT, fontSize: 14, color: p.soft }}>{problem}</Text>
              <QuietButton label="Retry" onPress={() => void load()} />
            </View>
          ) : (
            <ClipLoader />
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
