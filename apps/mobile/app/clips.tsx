import { useCallback, useMemo, useState } from "react";
import { Alert, RefreshControl, ScrollView, SectionList, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import type { LibraryCounts } from "@cliphy/shared";
import { neon } from "@cliphy/shared";
import { getInbox, getLibraryCounts } from "../lib/api";
import { errorText } from "../lib/errorText";
import { clipGroups, type ClipFilter } from "../lib/home";
import { markAllRead } from "../lib/markRead";
import { useClips } from "../lib/useClips";
import { BAR_SPACE, BottomBar, useBar } from "../components/BottomBar";
import { ClipLoader } from "../components/ClipLoader";
import { Chip, ClipRow, Heading, SourceIcon } from "../components/ClipRow";
import { EmptyState } from "../components/EmptyState";
import { BOLD, FONT, QuietButton, Tap, TopBar, usePalette } from "../components/mapsUi";

const FILTERS: { key: ClipFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "youtube", label: "YouTube" },
  { key: "x", label: "X" },
  { key: "reddit", label: "Reddit" },
  { key: "articles", label: "Articles" },
  { key: "podcasts", label: "Podcasts" },
  { key: "idea", label: "Ideas" },
  { key: "reading", label: "Reading" },
  { key: "design", label: "Design" },
  { key: "reference", label: "Reference" },
];

/** Everything saved, newest first, by day. */
export default function ClipsScreen() {
  const p = usePalette();
  const bar = useBar();
  const { filter } = useLocalSearchParams<{ filter?: string }>();
  const clips = useClips({ start: FILTERS.find((f) => f.key === filter)?.key });
  const [counts, setCounts] = useState<LibraryCounts | null>(null);

  const [marking, setMarking] = useState(false);

  const loadCounts = useCallback(() => {
    getLibraryCounts()
      .then(setCounts)
      .catch(() => {});
  }, []);
  useFocusEffect(loadCounts);

  async function markAll() {
    try {
      const { unread } = await getInbox();
      Alert.alert(`Mark ${unread.length} read?`, undefined, [
        { text: "Cancel", style: "cancel" },
        {
          text: "Mark read",
          onPress: () => {
            setMarking(true);
            void markAllRead(unread).then((err) => {
              setMarking(false);
              loadCounts();
              void clips.reload();
              if (err) Alert.alert(errorText(err));
            });
          },
        },
      ]);
    } catch (err) {
      Alert.alert(errorText(err));
    }
  }

  const sections = useMemo(
    () => clipGroups(clips.items).map((g) => ({ title: g.title, data: g.clips })),
    [clips.items],
  );

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: p.bg }}>
      <TopBar title="All clips" />
      <View style={{ width: "100%", maxWidth: 720, alignSelf: "center" }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingVertical: 6 }}
        >
          {FILTERS.map(({ key, label }) => {
            const on = clips.filter === key;
            const text = key === "unread" && counts?.unread ? `${label} ${counts.unread}` : label;
            return (
              <Chip key={key} label={text} selected={on} onPress={() => clips.setFilter(key)}>
                {key === "youtube" || key === "x" || key === "reddit" ? (
                  <SourceIcon
                    source={key === "x" ? "tweet" : key === "reddit" ? "web" : "youtube"}
                    reddit={key === "reddit"}
                    size={20}
                    color={on ? "#ffffff" : undefined}
                  />
                ) : (
                  <Text
                    style={{ fontFamily: BOLD, fontSize: 14, color: on ? "#ffffff" : p.lilacLabel }}
                  >
                    {text}
                  </Text>
                )}
              </Chip>
            );
          })}
        </ScrollView>
      </View>
      <SectionList
        sections={sections}
        keyExtractor={(clip) => clip.id}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => <Heading>{section.title}</Heading>}
        renderItem={({ item }) => <ClipRow clip={item} onLongPress={clips.openMenu} />}
        ListHeaderComponent={
          clips.filter === "unread" && clips.items.length ? (
            <View style={{ alignItems: "flex-end" }}>
              <Tap
                onPress={() => void markAll()}
                disabled={marking}
                style={{ minHeight: 44, justifyContent: "center" }}
                accessibilityRole="button"
              >
                <Text style={{ fontFamily: BOLD, fontSize: 14, color: p.accentText }}>
                  {marking ? "Marking…" : "Mark all read"}
                </Text>
              </Tap>
            </View>
          ) : null
        }
        ListEmptyComponent={
          clips.loading ? (
            <ClipLoader />
          ) : clips.error ? (
            <View style={{ gap: 12, paddingVertical: 16 }}>
              <Text style={{ fontFamily: FONT, fontSize: 14, color: p.soft }}>
                Couldn't load your clips.
              </Text>
              <QuietButton label="Retry" onPress={clips.retry} />
            </View>
          ) : clips.filter === "all" ? (
            <EmptyState />
          ) : (
            <Text style={{ fontFamily: FONT, fontSize: 14, color: p.soft, paddingVertical: 16 }}>
              {clips.filter === "unread" ? "Nothing unread." : "Nothing saved here yet."}
            </Text>
          )
        }
        ListFooterComponent={clips.loadingMore ? <ClipLoader compact /> : null}
        onEndReached={() => void clips.loadMore()}
        onEndReachedThreshold={1}
        onScroll={bar.onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{
          width: "100%",
          maxWidth: 720,
          alignSelf: "center",
          paddingHorizontal: 16,
          paddingBottom: BAR_SPACE,
        }}
        refreshControl={
          <RefreshControl
            refreshing={clips.refreshing}
            onRefresh={clips.refresh}
            tintColor={neon[600]}
          />
        }
      />
      <BottomBar compact={bar.compact} />
    </SafeAreaView>
  );
}
