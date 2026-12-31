import { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import type { AccountMap, LibraryTopics, VideoDigestResponse } from "@cliphy/shared";
import { neon } from "@cliphy/shared";
import { getMaps, getTopics, getVideoDigest } from "../lib/api";
import { newLabel } from "../lib/creatorChecks";
import { oneEach } from "../lib/home";
import { mapSettled } from "../lib/maps";
import { peekStoredSession } from "../lib/storedSession";
import { useClips } from "../lib/useClips";
import { usePoll } from "../lib/usePoll";
import { homeWeekLine } from "../lib/week";
import { BAR_SPACE, BottomBar, useBar } from "../components/BottomBar";
import { ClipboardBanner } from "../components/ClipboardBanner";
import { ClipLoader } from "../components/ClipLoader";
import { Chip, ClipRow, Heading, TopicChips } from "../components/ClipRow";
import { EmptyState } from "../components/EmptyState";
import { Logo } from "../components/Logo";
import { Avatar, BOLD, FONT, MEDIUM, QuietButton, Tap, usePalette } from "../components/mapsUi";

/** How much of each Home shows; the rest is a tap away. */
const CLIPS = 6;
const TOPICS = 8;

/** Where the app opens: the creators you follow, what you just saved, your topics. */
export default function HomeScreen() {
  const router = useRouter();
  const p = usePalette();
  const bar = useBar();
  const clips = useClips({ main: true });
  const [initial, setInitial] = useState<string | null>(null);
  const [maps, setMaps] = useState<AccountMap[] | null>(null);
  const [topics, setTopics] = useState<LibraryTopics | null>(null);
  const [week, setWeek] = useState<VideoDigestResponse | null>(null);

  useEffect(() => {
    void peekStoredSession().then((saved) => {
      const email = saved?.user?.email;
      if (email) setInitial(email[0].toUpperCase());
    });
  }, []);

  // Each fills its own part; one that fails leaves the last answer up.
  const load = useCallback(() => {
    getMaps()
      .then((r) => setMaps(r.maps))
      .catch(() => setMaps((m) => m ?? []));
    getTopics()
      .then(setTopics)
      .catch(() => {});
    getVideoDigest()
      .then(setWeek)
      .catch(() => {});
  }, []);
  useFocusEffect(load);
  usePoll(load, !!maps?.some((m) => !mapSettled(m)) || topics?.status === "working");

  const shown = clips.items.slice(0, CLIPS);

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: p.bg }}>
      <ScrollView
        onScroll={bar.onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ alignItems: "center", paddingBottom: BAR_SPACE }}
        refreshControl={
          <RefreshControl
            refreshing={clips.refreshing}
            onRefresh={() => {
              clips.refresh();
              load();
            }}
            tintColor={neon[600]}
          />
        }
      >
        <View style={{ width: "100%", maxWidth: 720, paddingHorizontal: 16 }}>
          <View className="flex-row items-center" style={{ gap: 10, minHeight: 56 }}>
            <Logo size={30} />
            <Text
              style={{ flex: 1, fontFamily: BOLD, fontSize: 22, lineHeight: 28, color: p.text }}
              accessibilityRole="header"
            >
              Cliphy
            </Text>
            <Tap
              onPress={() => router.push("/settings")}
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                backgroundColor: p.lilac,
                alignItems: "center",
                justifyContent: "center",
              }}
              accessibilityRole="button"
              accessibilityLabel="Settings"
            >
              {initial ? (
                <Text style={{ fontFamily: BOLD, fontSize: 15, color: p.lilacLabel }}>
                  {initial}
                </Text>
              ) : (
                <Ionicons name="person" size={18} color={p.lilacLabel} />
              )}
            </Tap>
          </View>

          <Heading link="All creators" onLink={() => router.push("/creators")}>
            Your creators
          </Heading>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginHorizontal: -16 }}
            contentContainerStyle={{ gap: 14, paddingHorizontal: 16, paddingVertical: 4 }}
          >
            {maps
              ? oneEach(maps).map((map) => <Creator key={map.id} map={map} />)
              : [0, 1, 2].map((i) => <Face key={i} />)}
            <Face
              label="Add"
              name="Add a creator"
              dashed
              onPress={() => router.push("/maps/new")}
              face={<Ionicons name="add" size={24} color={p.accentText} />}
            />
          </ScrollView>

          <View style={{ marginTop: 14 }}>
            <Heading link="All clips" onLink={() => router.push("/clips")}>
              Recently saved
            </Heading>
            {shown.length ? (
              shown.map((clip) => (
                <ClipRow key={clip.id} clip={clip} onLongPress={clips.openMenu} />
              ))
            ) : clips.loading ? (
              <ClipLoader compact />
            ) : clips.error ? (
              <View style={{ gap: 12, paddingVertical: 8 }}>
                <Text style={{ fontFamily: FONT, fontSize: 14, color: p.soft }}>
                  Couldn't load your clips.
                </Text>
                <QuietButton label="Retry" onPress={clips.retry} />
              </View>
            ) : (
              <EmptyState />
            )}
          </View>

          <Tap
            onPress={() => router.push("/weekly-digest")}
            className="flex-row items-center"
            style={{ minHeight: 60, gap: 8, marginTop: 8 }}
            accessibilityRole="link"
          >
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: BOLD, fontSize: 16, lineHeight: 22, color: p.text }}>
                Your week
              </Text>
              <Text
                numberOfLines={1}
                style={{ fontFamily: FONT, fontSize: 13, lineHeight: 18, color: p.muted }}
              >
                {homeWeekLine(week)}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={p.muted} />
          </Tap>

          {topics ? (
            <View style={{ marginTop: 10 }}>
              <Heading
                link={topics.topics.length ? "All topics" : undefined}
                onLink={() => router.push("/topics")}
              >
                Topics
              </Heading>
              {topics.topics.length ? (
                <TopicChips topics={topics.topics.slice(0, TOPICS)} />
              ) : (
                <View className="flex-row">
                  <Chip label="Find my topics" onPress={() => router.push("/topics")}>
                    <Text style={{ fontFamily: BOLD, fontSize: 14, color: p.lilacLabel }}>
                      {topics.status === "working" ? "Grouping your clips…" : "Find my topics"}
                    </Text>
                  </Chip>
                </View>
              )}
            </View>
          ) : null}
        </View>
      </ScrollView>
      <ClipboardBanner onSaved={() => void clips.reload()} />
      <BottomBar compact={bar.compact} />
    </SafeAreaView>
  );
}

function Creator({ map }: { map: AccountMap }) {
  const router = useRouter();
  const name = map.name ?? map.handle;
  const fresh = newLabel(map);
  return (
    <Face
      label={name.split(/\s+/)[0]}
      name={name}
      note={map.status === "failed" ? "Error" : mapSettled(map) ? fresh : "Mapping…"}
      fresh={!!fresh}
      onPress={() => router.push(`/maps/${map.id}`)}
      face={<Avatar name={map.name} handle={map.handle} url={map.avatarUrl} size={56} />}
    />
  );
}

/** A 64px circle with a name under it. With nothing in it, a stand-in while loading. */
function Face({
  label,
  name,
  note,
  fresh,
  dashed,
  face,
  onPress,
}: {
  label?: string;
  name?: string;
  note?: string;
  /** Something new from them: the ring and the note in the accent colour. */
  fresh?: boolean;
  dashed?: boolean;
  face?: React.ReactNode;
  onPress?: () => void;
}) {
  const p = usePalette();
  return (
    <Tap
      onPress={onPress}
      disabled={!onPress}
      style={{ width: 72, alignItems: "center" }}
      accessibilityRole="button"
      accessibilityLabel={[name, note].filter(Boolean).join(", ")}
      aria-hidden={!onPress}
    >
      <View
        style={{
          width: 64,
          height: 64,
          borderRadius: 32,
          borderWidth: 2,
          borderStyle: dashed ? "dashed" : "solid",
          borderColor: dashed || fresh ? p.accentText : p.cardLine,
          backgroundColor: face ? undefined : p.tabOff,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {face}
      </View>
      <Text
        numberOfLines={1}
        style={{ fontFamily: MEDIUM, fontSize: 13, lineHeight: 18, marginTop: 6, color: p.text }}
      >
        {label ?? " "}
      </Text>
      {note ? (
        <Text
          numberOfLines={1}
          style={{
            fontFamily: fresh ? BOLD : FONT,
            fontSize: 12,
            lineHeight: 16,
            color: fresh ? p.accentText : p.muted,
          }}
        >
          {note}
        </Text>
      ) : null}
    </Tap>
  );
}
