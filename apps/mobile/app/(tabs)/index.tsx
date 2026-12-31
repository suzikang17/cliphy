import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  AppState,
  Pressable,
  Animated,
  TextInput,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import type { Summary, ClipCategory } from "@cliphy/shared";
import { neon, CLIP_CATEGORIES, tagPath } from "@cliphy/shared";
import {
  getQueuePage,
  refreshSubscriptions,
  searchClips,
  archiveClip,
  unarchiveClip,
  updateClipTags,
  retryQueueItem,
  TagLimitError,
} from "../../lib/api";
import { showQueueError } from "../../lib/queueError";
import { ClipboardPasteButton } from "expo-clipboard";
import {
  clipboardHasLink,
  linkIn,
  pasteButtonAvailable,
  readClipboardLink,
  shouldOffer,
} from "../../lib/clipboard";
import { shareOutbox } from "../../lib/savedShares";
import { supabase } from "../../lib/supabase";
import { MasonryFeed } from "../../components/MasonryFeed";
import { CaptureSheet } from "../../components/CaptureSheet";
import { ClipLoader } from "../../components/ClipLoader";
import { peekStoredSession } from "../../lib/storedSession";
import {
  appendPage,
  grouped,
  libraryChange,
  nearEnd,
  PAGE_SIZE,
  replaceFirstPage,
} from "../../lib/libraryPages";
import { withoutId } from "../../lib/inbox";
import { EmptyState } from "../../components/EmptyState";
import { Logo } from "../../components/Logo";
import { brutalShadowSm } from "../../lib/theme";
import { onCaptureRequested } from "../../lib/captureBus";
import { onClipGone, onClipRead, onClipSaved } from "../../lib/clipEvents";
import { readLibraryCache, writeLibraryCache } from "../../lib/libraryCache";
import { getColorMode } from "../../lib/theme";
import { TopicsList } from "../../components/TopicsList";
import { MapsList } from "../../components/MapsList";

type LibraryTab = "clips" | "topics" | "maps";

export default function QueueScreen() {
  const router = useRouter();
  const [initial, setInitial] = useState("·");
  const [items, setItems] = useState<Summary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [clipboardBanner, setClipboardBanner] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<ClipCategory | null>(null);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Summary[] | null>(null);
  const bannerOpacity = useRef(new Animated.Value(0)).current;
  // Clips is the Library as it always was; Topics and Maps sit beside it.
  const [tab, setTab] = useState<LibraryTab>("clips");

  // The bottom bar's plus opens the capture sheet that lives here.
  useEffect(() => onCaptureRequested(() => setCaptureOpen(true)), []);

  // A clip archived or deleted from its own page leaves the list too.
  useEffect(
    () =>
      onClipGone((id) => {
        setItems((prev) => prev.filter((i) => i.id !== id));
        setSearchResults((prev) => (prev ? prev.filter((i) => i.id !== id) : prev));
      }),
    [],
  );

  // Opened, done or marked unread elsewhere: the unread dot follows.
  useEffect(
    () =>
      onClipRead((id, readAt) => {
        const patch = (i: Summary) => (i.id === id ? { ...i, readAt: readAt ?? undefined } : i);
        setItems((prev) => prev.map(patch));
        setSearchResults((prev) => (prev ? prev.map(patch) : prev));
      }),
    [],
  );

  // Who is signed in, from the session saved on the phone (no network call,
  // even when its token needs refreshing).
  const [userId, setUserId] = useState<string | null>(null);
  useEffect(() => {
    void peekStoredSession().then((saved) => {
      const user = saved?.user;
      if (user?.email) setInitial(user.email[0].toUpperCase());
      if (user?.id) setUserId(user.id);
    });
  }, []);

  // Open on the Library as last loaded; the server's answer replaces it.
  useEffect(() => {
    if (!userId) return;
    void readLibraryCache(userId).then((cached) => {
      if (!cached?.length || categoryRef.current) return;
      setItems((current) => (current.length ? current : cached));
      setLoading(false);
    });
  }, [userId]);

  // The server filters by category (the list is paged, so the phone can't).
  const listData = searchResults ?? items;

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults(null);
      return;
    }
    const t = setTimeout(() => {
      searchClips(q)
        .then(setSearchResults)
        .catch(() => setSearchResults([]));
    }, 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const hasItemsRef = useRef(false);
  hasItemsRef.current = items.length > 0;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  // Paging: where the next page starts (null: nothing more), and the
  // category the pages are of. Refs, so a late answer for another category
  // is dropped instead of mixed in.
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const categoryRef = useRef<ClipCategory | null>(null);
  const nextOffsetRef = useRef<number | null>(null);
  nextOffsetRef.current = nextOffset;
  const loadingMoreRef = useRef(false);

  // The first page, put on top of what is shown (or in its place).
  const fetchData = useCallback(async () => {
    const category = categoryRef.current;
    try {
      setError(false);
      const page = await getQueuePage({ offset: 0, limit: PAGE_SIZE, category });
      if (categoryRef.current !== category) return;
      const more = page.nextOffset != null;
      setItems((shown) => replaceFirstPage(shown, page.items, more));
      setNextOffset((prev) => (more ? Math.max(prev ?? 0, page.nextOffset ?? 0) : null));
      if (!category) {
        const { data } = await supabase.auth.getSession();
        const id = data.session?.user.id;
        if (id) void writeLibraryCache(id, page.items);
      }
    } catch (err) {
      console.error("Failed to fetch queue:", err);
      // With the last list on screen, a failed refresh isn't worth an error page.
      if (!hasItemsRef.current) setError(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Changes come in bursts: the list is read again at most once a second.
  const refetch = useMemo(() => grouped(() => void fetchData()), [fetchData]);
  useEffect(() => refetch.cancel, [refetch]);

  // A map's clip saved from its own page comes in at the top.
  useEffect(() => onClipSaved(refetch.run), [refetch]);

  // The next page, as the end of the list comes into view.
  const loadMore = useCallback(async () => {
    const offset = nextOffsetRef.current;
    if (offset == null || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const category = categoryRef.current;
    try {
      const page = await getQueuePage({ offset, limit: PAGE_SIZE, category });
      if (categoryRef.current !== category) return;
      setItems((shown) => appendPage(shown, page.items));
      setNextOffset(page.nextOffset);
    } catch {
      // Scrolling to the end again tries again.
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, []);

  // Another category: start its list from the top.
  const chooseCategory = useCallback(
    (category: ClipCategory | null) => {
      if (category === categoryRef.current) return;
      categoryRef.current = category;
      setSelectedCategory(category);
      setItems([]);
      setNextOffset(null);
      setLoading(true);
      void fetchData();
    },
    [fetchData],
  );

  useEffect(() => {
    fetchData();
    // Kick subscription polls so fresh likes/saves land without waiting for
    // the cron — results stream in via Realtime. Server-throttled, best-effort.
    // After the list has had the network to itself for a moment.
    const t = setTimeout(() => refreshSubscriptions().catch(() => {}), 3000);
    return () => clearTimeout(t);
  }, [fetchData]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    refreshSubscriptions().catch(() => {});
    fetchData();
  }, [fetchData]);

  // Supabase Realtime — live queue updates
  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;

    supabase.auth.getSession().then(({ data }) => {
      const userId = data.session?.user.id;
      if (!userId) return;

      channel = supabase
        .channel(`queue-${userId}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "clips",
            filter: `user_id=eq.${userId}`,
          },
          (payload) => {
            // Realtime delivers raw snake_case DB rows, not mapped camelCase
            // Summary objects. Deletes only need the id (same in both shapes),
            // so remove locally for snappiness; inserts/updates resync from the
            // API so cards get correctly-mapped fields.
            const change = libraryChange(payload, (id) =>
              itemsRef.current.some((i) => i.id === id),
            );
            if (change === "refetch") refetch.run();
            if (change === "remove") {
              const row = (payload.eventType === "DELETE" ? payload.old : payload.new) as {
                id: string;
              };
              setItems((prev) => withoutId(prev, row.id));
            }
          },
        )
        .subscribe();
    });

    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, [refetch]);

  // A copied link, offered on opening without reading it (see lib/clipboard).
  const answeredAt = useRef<number | null>(null);

  function showBanner() {
    setClipboardBanner(true);
    Animated.timing(bannerOpacity, {
      toValue: 1,
      duration: 250,
      useNativeDriver: true,
    }).start();
  }

  function dismissBanner() {
    Animated.timing(bannerOpacity, {
      toValue: 0,
      duration: 200,
      useNativeDriver: true,
    }).start(() => setClipboardBanner(false));
  }

  function skipClipboard() {
    answeredAt.current = Date.now();
    dismissBanner();
  }

  // The link goes the way a shared one does: kept on the phone, then sent.
  async function saveCopiedLink(url: string | null) {
    answeredAt.current = Date.now();
    dismissBanner();
    if (!url) return;
    await shareOutbox.add(url, "link");
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await shareOutbox.flush();
    fetchData();
  }

  function doArchive(id: string) {
    const snapshot = items;
    setItems((prev) => prev.filter((i) => i.id !== id));
    setSearchResults((prev) => (prev ? prev.filter((i) => i.id !== id) : prev));
    archiveClip(id).catch(() => {
      setItems(snapshot); // restore on failure
      showQueueError(new Error("Couldn't archive — try again"));
    });
    Alert.alert("Archived", "Removed from your feed.", [
      {
        text: "Undo",
        onPress: () =>
          unarchiveClip(id)
            .then(fetchData)
            .catch(() => {}),
      },
      { text: "OK", style: "cancel" },
    ]);
  }

  function findClip(id: string) {
    return items.find((i) => i.id === id) ?? searchResults?.find((i) => i.id === id);
  }

  // Merge one tag into a clip (optimistic), dropping it from suggestions too.
  function addTag(id: string, tag: string) {
    const clip = findClip(id);
    const next = [...new Set([...(clip?.tags ?? []), tag])];
    const patch = (i: Summary) =>
      i.id === id
        ? { ...i, tags: next, suggestedTags: (i.suggestedTags ?? []).filter((t) => t !== tag) }
        : i;
    setItems((prev) => prev.map(patch));
    setSearchResults((prev) => (prev ? prev.map(patch) : prev));
    updateClipTags(id, next)
      .then(fetchData)
      .catch((err) => {
        fetchData(); // roll back to server state
        showQueueError(err instanceof TagLimitError ? err : new Error("Couldn't add tag"));
      });
  }

  function promptCustomTag(id: string) {
    Alert.prompt?.(
      "Apply tag",
      "Use design:color to nest",
      (text) => {
        const tag = (text ?? "")
          .trim()
          .toLowerCase()
          .replace(/\s*:\s*/g, ":")
          .replace(/^:+|:+$/g, "");
        if (!tag) return;
        addTag(id, tag);
      },
      "plain-text",
    );
  }

  // Offer AI suggestions as quick picks; "Custom…" falls through to the text prompt.
  function applyTag(id: string) {
    const suggestions = findClip(id)?.suggestedTags ?? [];
    if (suggestions.length === 0) {
      promptCustomTag(id);
      return;
    }
    Alert.alert("Apply tag", "Suggested for this clip", [
      ...suggestions.map((tag) => ({
        text: tagPath(tag).join(" › "),
        onPress: () => addTag(id, tag),
      })),
      { text: "Custom…", onPress: () => promptCustomTag(id) },
      { text: "Cancel", style: "cancel" as const },
    ]);
  }

  function reSummarize(id: string) {
    retryQueueItem(id)
      .then(() => Alert.alert("Re-summarizing", "This clip is being processed again."))
      .catch(() => showQueueError(new Error("Couldn't re-summarize this clip")));
  }

  // Long-press a card to open an action menu.
  function handleLongPress(id: string) {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert("Clip options", undefined, [
      { text: "Apply tag", onPress: () => applyTag(id) },
      { text: "Re-summarize", onPress: () => reSummarize(id) },
      { text: "Archive", style: "destructive", onPress: () => doArchive(id) },
      { text: "Cancel", style: "cancel" },
    ]);
  }

  useEffect(() => {
    const subscription = AppState.addEventListener("change", async (state) => {
      if (state !== "active") return;

      refreshSubscriptions().catch(() => {});

      const hasLink = await clipboardHasLink();
      if (!shouldOffer({ hasLink, answeredAt: answeredAt.current, now: Date.now() })) return;
      showBanner();

      // Auto-dismiss after 8 seconds
      setTimeout(() => {
        dismissBanner();
      }, 8000);
    });

    return () => subscription.remove();
  }, [fetchData]);

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-white dark:bg-[#1e1e1e]">
      <View className="flex-row items-center px-4 py-3 border-b border-[#e5e7eb] dark:border-[#2a2a2a]">
        <Logo size={28} />
        <Text
          className="text-lg font-bold ml-2 text-[#111827] dark:text-white"
          style={{ fontFamily: "DMSans" }}
        >
          Library
        </Text>
        <Pressable
          onPress={() => router.push("/settings")}
          className="ml-auto w-9 h-9 items-center justify-center rounded-full bg-[#d5b8f0]"
          style={{ borderWidth: 1.5, borderColor: "#000" }}
          accessibilityRole="button"
          accessibilityLabel="Settings"
        >
          <Text className="text-sm font-bold text-[#111827]" style={{ fontFamily: "DMSans" }}>
            {initial}
          </Text>
        </Pressable>
      </View>

      <LibraryTabs tab={tab} onChange={setTab} />

      {tab === "topics" ? <TopicsList clips={items} /> : null}
      {tab === "maps" ? <MapsList /> : null}

      {tab === "clips" ? (
        <>
          <View className="px-4 pt-3">
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search your clips"
              placeholderTextColor="#9ca3af"
              className="border-2 border-black dark:border-[#505050] rounded-lg px-3 py-2 text-[#111827] dark:text-white bg-[#f9fafb] dark:bg-[#282828]"
              style={{ fontFamily: "DMSans" }}
              accessibilityLabel="Search clips"
            />
          </View>

          {loading ? (
            <ClipLoader />
          ) : error ? (
            <View className="flex-1 items-center justify-center py-20 px-6">
              <Text className="text-4xl mb-4">😵</Text>
              <Text
                className="text-lg font-bold text-[#111827] dark:text-white text-center"
                style={{ fontFamily: "DMSans" }}
              >
                Couldn't load your queue
              </Text>
              <Text
                className="text-base text-[#6b7280] text-center mt-2"
                style={{ fontFamily: "DMSans" }}
              >
                Check your connection and try again
              </Text>
              <Pressable
                onPress={() => {
                  setLoading(true);
                  fetchData();
                }}
                className="mt-5 px-6 py-3 border-2 border-black dark:border-[#505050] rounded-lg"
                style={{ backgroundColor: neon[600], ...brutalShadowSm() }}
                accessibilityRole="button"
                accessibilityLabel="Retry loading queue"
              >
                <Text className="text-white font-bold text-base" style={{ fontFamily: "DMSans" }}>
                  Retry
                </Text>
              </Pressable>
            </View>
          ) : (
            <>
              {searchResults === null ? (
                <Pressable
                  onPress={() => router.push("/subscriptions")}
                  className="flex-row items-center justify-between mx-4 mt-3 py-3 border-b border-[#e5e7eb] dark:border-[#2a2a2a]"
                  accessibilityRole="button"
                  accessibilityLabel="Following"
                >
                  <Text
                    className="text-base font-medium text-[#111827] dark:text-white"
                    style={{ fontFamily: "DMSans" }}
                  >
                    Following
                  </Text>
                  <Text className="text-base font-bold text-[#111827] dark:text-white">›</Text>
                </Pressable>
              ) : null}
              {searchResults === null ? (
                <View className="flex-row flex-wrap gap-2 px-4 pt-3">
                  <CategoryChip
                    label="All"
                    active={selectedCategory === null}
                    onPress={() => chooseCategory(null)}
                  />
                  {Object.values(CLIP_CATEGORIES).map((cat) => (
                    <CategoryChip
                      key={cat}
                      label={cat}
                      active={selectedCategory === cat}
                      onPress={() => chooseCategory(cat)}
                    />
                  ))}
                  <CategoryChip
                    label="Podcasts"
                    active={false}
                    onPress={() => router.push("/podcasts")}
                  />
                </View>
              ) : null}
              <ScrollView
                refreshControl={
                  <RefreshControl
                    refreshing={refreshing}
                    onRefresh={onRefresh}
                    tintColor={neon[600]}
                  />
                }
                scrollEventThrottle={200}
                onScroll={(e) => {
                  if (searchResults === null && nearEnd(e.nativeEvent)) void loadMore();
                }}
              >
                {listData.length === 0 ? (
                  <EmptyState />
                ) : (
                  <MasonryFeed items={listData} onArchive={handleLongPress} />
                )}
                {searchResults === null && loadingMore ? <ClipLoader compact /> : null}
              </ScrollView>
            </>
          )}
        </>
      ) : null}

      {/* Clipboard detection banner */}
      {clipboardBanner && (
        <Animated.View
          style={{ opacity: bannerOpacity }}
          className="absolute bottom-24 left-4 right-4"
        >
          <View
            className="flex-row items-center justify-between p-3 border-2 border-black dark:border-[#505050] rounded-lg bg-[#f9fafb] dark:bg-[#282828]"
            style={brutalShadowSm()}
          >
            <View className="flex-1 mr-3">
              <Text
                className="text-sm font-bold text-[#111827] dark:text-white"
                style={{ fontFamily: "DMSans" }}
              >
                Save the link you copied?
              </Text>
            </View>
            <View className="flex-row gap-2">
              <Pressable
                onPress={skipClipboard}
                style={{ minHeight: 36, justifyContent: "center", paddingHorizontal: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Dismiss"
              >
                <Text className="text-sm text-[#6b7280]" style={{ fontFamily: "DMSans" }}>
                  Skip
                </Text>
              </Pressable>
              {pasteButtonAvailable ? (
                // Apple's button: pressing it is the permission, so iOS does not ask.
                <ClipboardPasteButton
                  onPress={(data) => {
                    void saveCopiedLink(data.type === "text" ? linkIn(data.text) : null);
                  }}
                  acceptedContentTypes={["url", "plain-text"]}
                  displayMode="iconAndLabel"
                  cornerStyle="medium"
                  backgroundColor={neon[600]}
                  foregroundColor="#ffffff"
                  style={{ height: 36, width: 96 }}
                />
              ) : (
                <Pressable
                  onPress={() => {
                    void readClipboardLink().then(saveCopiedLink);
                  }}
                  className="px-3 py-2 rounded-md"
                  style={{ backgroundColor: neon[600], minHeight: 36, justifyContent: "center" }}
                  accessibilityRole="button"
                  accessibilityLabel="Save the copied link"
                >
                  <Text className="text-white font-bold text-sm" style={{ fontFamily: "DMSans" }}>
                    Add
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        </Animated.View>
      )}

      <CaptureSheet
        visible={captureOpen}
        onClose={() => setCaptureOpen(false)}
        onCaptured={fetchData}
      />
    </SafeAreaView>
  );
}

function CategoryChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      className="px-3 py-1 rounded-full border-2 border-black dark:border-[#505050]"
      style={active ? { backgroundColor: neon[600] } : undefined}
      accessibilityRole="button"
      accessibilityLabel={`Filter by ${label}`}
    >
      <Text
        className={
          active ? "text-white text-xs font-bold" : "text-[#111827] dark:text-white text-xs"
        }
        style={{ fontFamily: "DMSans", textTransform: "capitalize" }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function LibraryTabs({ tab, onChange }: { tab: LibraryTab; onChange: (t: LibraryTab) => void }) {
  const dark = getColorMode() === "dark";
  return (
    <View className="flex-row px-4" accessibilityRole="tablist">
      {(
        [
          ["clips", "Clips"],
          ["topics", "Topics"],
          ["maps", "Maps"],
        ] as const
      ).map(([key, label]) => (
        <Pressable
          key={key}
          onPress={() => onChange(key)}
          className="flex-1 items-center justify-center"
          style={{
            minHeight: 44,
            borderBottomWidth: 3,
            borderBottomColor: tab === key ? neon[600] : dark ? "#2a2a2a" : "#f3f4f6",
          }}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === key }}
          accessibilityLabel={label}
        >
          <Text
            className={`font-bold ${tab === key ? "text-[#111827] dark:text-white" : "text-[#6b7280] dark:text-[#9ca3af]"}`}
            style={{ fontFamily: "DMSans", fontSize: 15 }}
          >
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
