import { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  Pressable,
  Linking,
  Image,
  Share,
  Platform,
  Alert,
  ActionSheetIOS,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import type { Summary } from "@cliphy/shared";
import { formatTimeSaved, isReddit, neon } from "@cliphy/shared";
import {
  getSummary,
  getRelatedClips,
  archiveClip,
  deleteSummary,
  markRead,
  markUnread,
  readClip,
  retryQueueItem,
  saveClip,
} from "../../lib/api";
import { clipGone, clipRead, clipSaved } from "../../lib/clipEvents";
import { errorText } from "../../lib/errorText";
import { clipSource } from "../../lib/inbox";
import {
  clipTab,
  inProgress,
  isUnsaved,
  needsFull,
  noteFor,
  readingStatus,
  withAnswer,
  type ClipTab,
} from "../../lib/mapClip";
import { Section, SummaryContent } from "../../components/SummaryContent";
import { OriginalText, originalText } from "../../components/OriginalText";
import { ThreadText } from "../../components/ThreadText";
import { LessonCard } from "../../components/LessonCard";
import { ClipCard } from "../../components/ClipCard";
import { QueueCardSkeleton } from "../../components/Skeleton";
import { MainButton, QuietButton, WorkingLine } from "../../components/mapsUi";
import { brutalShadowSm, getColorMode } from "../../lib/theme";
import { VoicePlayer } from "../../components/VoicePlayer";
import { voiceStatus } from "../../lib/voiceNote";
import { tweetImage } from "../../lib/tweet";
import { mapSourceOf } from "../../lib/maps";

export default function SummaryDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [related, setRelated] = useState<Summary[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ClipTab>("summary");

  // A clip only a map holds (ADR 0080): its short note until there is a
  // summary, and where the summary asked for on this visit is.
  const [mapNote] = useState(() => noteFor(id));
  const [following, setFollowing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [askProblem, setAskProblem] = useState<string | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const [saving, setSaving] = useState(false);
  const savedHere = useRef(false);

  const show = useCallback((next: Summary) => {
    setSummary((s) => (s ? withAnswer(s, next, savedHere.current) : next));
  }, []);

  useEffect(() => {
    getSummary(id)
      .then((res) => setSummary(res.summary))
      .catch(console.error)
      .finally(() => setLoading(false));
    getRelatedClips(id)
      .then(setRelated)
      .catch(() => {});
  }, [id]);

  const askFull = useCallback(() => {
    setFollowing(true);
    setAsking(true);
    setAskProblem(null);
    setGaveUp(false);
    readClip(id)
      .then((res) => show(res.summary))
      .catch((err: unknown) => setAskProblem(errorText(err)))
      .finally(() => setAsking(false));
  }, [id, show]);

  // Nothing has summarized it yet: ask, once per visit.
  const askedRef = useRef(false);
  useEffect(() => {
    if (!summary || summary.id !== id || askedRef.current || !needsFull(summary)) return;
    askedRef.current = true;
    // A post is read meanwhile: its summary must not take the page from it.
    if (summary.sourceType === "tweet") setTab("original");
    askFull();
  }, [id, summary, askFull]);

  // Opening a clip takes it out of the Inbox, once per visit (so Mark
  // unread here sticks). One only a map holds is not in the Inbox; saved from
  // here, it is marked then, having been read.
  const markedRef = useRef(false);
  useEffect(() => {
    if (!summary || summary.id !== id || summary.readAt || markedRef.current) return;
    if (isUnsaved(summary)) return;
    markedRef.current = true;
    markRead(id)
      .then((res) => {
        const readAt = res.readAt ?? new Date().toISOString();
        setSummary((s) => (s && s.id === id ? { ...s, readAt } : s));
        clipRead(id, readAt);
      })
      .catch(() => {});
  }, [id, summary]);

  // A voice note fills in over a few seconds: its words first, then its
  // summary, category and tags. Read it again until they are there.
  const voiceWaiting =
    summary?.sourceType === "voice" &&
    summary.status !== "failed" &&
    (summary.status !== "completed" || !summary.summaryJson);
  // So is a map's clip whose full summary was asked for here.
  const fullWaiting =
    following && !asking && !gaveUp && !!summary && !summary.summaryJson && inProgress(summary);
  // And a Reddit thread just saved: reading it takes half a minute.
  const threadWaiting =
    !!summary && isReddit(summary) && summary.status !== "failed" && !summary.summaryJson;
  const waiting = voiceWaiting || fullWaiting || threadWaiting;
  // Give up after a minute and a half; reopening the note reads it again. A
  // video may need its transcript fetched first: three minutes, then Retry.
  const maxTries = fullWaiting ? 60 : 30;
  useEffect(() => {
    if (!waiting) return;
    let tries = 0;
    const timer = setInterval(() => {
      if (++tries > maxTries) {
        clearInterval(timer);
        setGaveUp(true);
        return;
      }
      getSummary(id)
        .then((res) => show(res.summary))
        .catch(() => {});
    }, 3000);
    return () => clearInterval(timer);
  }, [id, waiting, maxTries, show]);

  const postImage = summary
    ? (tweetImage(summary) ??
      (summary.sourceType === "web" && /^https?:/.test(summary.heroImageUrl ?? "")
        ? summary.heroImageUrl
        : null))
    : null;

  // As in the extension: the picture and the title open the original.
  const openUrl = !summary
    ? null
    : summary.sourceType === "image"
      ? null
      : summary.sourceType === "youtube"
        ? summary.videoUrl
        : summary.sourceUrl;
  const open = openUrl ? () => void Linking.openURL(openUrl) : undefined;
  const where =
    summary?.sourceType === "youtube"
      ? { icon: "logo-youtube" as const, color: "#ff0000", label: "Watch on YouTube" }
      : summary?.sourceType === "tweet"
        ? { icon: "logo-x" as const, color: undefined, label: "Open on X" }
        : summary && isReddit(summary)
          ? { icon: "logo-reddit" as const, color: "#ff4500", label: "Open on Reddit" }
          : summary?.sourceType === "podcast"
            ? { icon: "headset-outline" as const, color: neon[600], label: "Open episode" }
            : { icon: "open-outline" as const, color: neon[600], label: "Open link" };

  // The summary first; what it was made from, in full, a tab away. With
  // nothing summarized yet, the original is all there is to show.
  const original = summary ? originalText(summary) : null;
  const note =
    summary?.sourceType === "youtube" && !summary.summaryJson && mapNote ? mapNote : null;
  const shown = summary ? clipTab(tab, summary, note) : "original";
  const unsaved = !!summary && isUnsaved(summary);
  const reading =
    summary && following ? readingStatus(summary, { asking, problem: askProblem, gaveUp }) : null;

  // Share the original's link, or, for a note or a picture, what it says.
  const shareText = openUrl
    ? null
    : summary?.summaryJson?.summary
      ? [summary.videoTitle, summary.summaryJson.summary].filter(Boolean).join("\n\n")
      : null;
  const share =
    openUrl || shareText
      ? () =>
          void Share.share(
            openUrl
              ? Platform.OS === "ios"
                ? { url: openUrl }
                : { message: openUrl }
              : { message: shareText! },
          ).catch(() => {})
      : undefined;

  function failed(err: unknown) {
    Alert.alert("Error", err instanceof Error ? err.message : undefined);
  }

  function save() {
    setSaving(true);
    saveClip(id)
      .then((res) => {
        savedHere.current = true;
        // Saving also starts a summary it doesn't have.
        setFollowing(true);
        setAskProblem(null);
        setGaveUp(false);
        show(res.summary);
        clipSaved(id);
      })
      .catch(failed)
      .finally(() => setSaving(false));
  }

  function retryRead() {
    setGaveUp(false);
    retryQueueItem(id)
      .then((res) => setSummary(res.summary))
      .catch(failed);
  }

  function gone() {
    clipGone(id);
    router.back();
  }

  function archive() {
    archiveClip(id).then(gone).catch(failed);
  }

  function toggleRead() {
    const call = summary?.readAt ? markUnread(id) : markRead(id);
    call
      .then((res) => {
        const readAt = res.readAt ?? undefined;
        setSummary((s) => (s ? { ...s, readAt } : s));
        clipRead(id, res.readAt ?? null);
      })
      .catch(failed);
  }

  function confirmDelete() {
    Alert.alert("Delete this clip?", undefined, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => void deleteSummary(id).then(gone).catch(failed),
      },
    ]);
  }

  // A post on X: map its author's account, the sheet filled in.
  const mapSource = summary ? mapSourceOf(summary) : null;
  function openMap() {
    if (mapSource) router.push(`/maps/new?source=${encodeURIComponent(mapSource.source)}` as never);
  }

  const actions: { label: string; run: () => void; destructive?: boolean }[] = [
    ...(open ? [{ label: where.label, run: open }] : []),
    ...(mapSource ? [{ label: mapSource.label, run: openMap }] : []),
    // These are for a clip in the Library.
    ...(unsaved
      ? []
      : [
          { label: summary?.readAt ? "Mark unread" : "Mark done", run: toggleRead },
          { label: "Archive", run: archive },
          { label: "Delete", run: confirmDelete, destructive: true },
        ]),
  ];

  function showMenu() {
    const destructive = actions.findIndex((a) => a.destructive);
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: [...actions.map((a) => a.label), "Cancel"],
          cancelButtonIndex: actions.length,
          destructiveButtonIndex: destructive < 0 ? undefined : destructive,
        },
        (i) => actions[i]?.run(),
      );
    } else {
      Alert.alert(
        summary?.videoTitle ?? "",
        undefined,
        actions.map((a) => ({
          text: a.label,
          style: a.destructive ? ("destructive" as const) : ("default" as const),
          onPress: a.run,
        })),
        { cancelable: true },
      );
    }
  }

  const dark = getColorMode() === "dark";

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-white dark:bg-[#1e1e1e]">
      {/* The bar stays put: back, share, and the rest in a menu. */}
      <View
        className="flex-row items-center px-1 border-b-2 border-black dark:border-[#505050]"
        style={{ minHeight: 48 }}
      >
        <Pressable
          onPress={() => router.back()}
          style={{ width: 44, height: 44, justifyContent: "center", alignItems: "center" }}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={24} color={neon[600]} />
        </Pressable>
        <View className="flex-1" />
        {summary && share ? (
          <Pressable
            onPress={share}
            style={{ width: 44, height: 44, justifyContent: "center", alignItems: "center" }}
            accessibilityRole="button"
            accessibilityLabel="Share"
          >
            <Ionicons name="share-outline" size={22} color={dark ? "#d1d5db" : "#374151"} />
          </Pressable>
        ) : null}
        {summary && actions.length > 0 ? (
          <Pressable
            onPress={showMenu}
            style={{ width: 44, height: 44, justifyContent: "center", alignItems: "center" }}
            accessibilityRole="button"
            accessibilityLabel="More"
          >
            <Ionicons name="ellipsis-horizontal" size={22} color={dark ? "#d1d5db" : "#374151"} />
          </Pressable>
        ) : null}
      </View>

      {loading ? (
        <View className="px-4 py-4 gap-3">
          <QueueCardSkeleton />
          <QueueCardSkeleton />
        </View>
      ) : summary ? (
        <ScrollView
          stickyHeaderIndices={original ? [1] : undefined}
          contentContainerClassName="pb-8"
        >
          <View className="px-4 pt-4">
            {/* Video info header */}
            <View
              className="border-2 border-black dark:border-[#505050] rounded-lg mb-4 bg-[#f9fafb] dark:bg-[#282828] overflow-hidden"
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
                // One small line under the title says whose it is, how long,
                // and where it opens. The words beside the picture stand
                // exactly as tall as the picture.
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
                const meta = [
                  isReddit(summary) ? clipSource(summary) : summary.videoChannel,
                  length,
                ]
                  .filter(Boolean)
                  .join(" · ");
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
                          accessibilityLabel={
                            thumb.video ? "Video thumbnail" : "Image from the post"
                          }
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

            {/* Only a map holds it: Save puts it in the Library. */}
            {unsaved ? (
              <View className="mb-4">
                <MainButton
                  label="Save"
                  onPress={save}
                  busy={saving}
                  accessibilityLabel="Save to Library"
                />
              </View>
            ) : null}

            {mapSource ? (
              <Pressable
                onPress={openMap}
                accessibilityRole="button"
                accessibilityLabel={mapSource.label}
                className="flex-row items-center self-start mb-3 rounded-full border border-[#d1d5db] dark:border-[#374151]"
                style={{ paddingHorizontal: 12, minHeight: 36, gap: 6 }}
              >
                <Ionicons name="git-network-outline" size={16} color={neon[600]} />
                <Text
                  className="text-sm font-bold text-[#111827] dark:text-white"
                  style={{ fontFamily: "DMSans" }}
                >
                  {mapSource.label}
                </Text>
              </Pressable>
            ) : null}

            {/* The full summary, asked for on opening: above the tabs, so it
                shows beside the note, the transcript and a post alike. */}
            {reading ? (
              <View className="mb-3 gap-3" accessibilityLiveRegion="polite">
                {reading.working && reading.text ? (
                  <WorkingLine text={reading.text} />
                ) : reading.text ? (
                  <Text
                    className="text-sm text-[#374151] dark:text-[#d1d5db]"
                    style={{ fontFamily: "DMSans" }}
                    accessibilityRole="alert"
                  >
                    {reading.text}
                  </Text>
                ) : null}
                {reading.retry ? <QuietButton label="Retry" onPress={askFull} /> : null}
              </View>
            ) : null}

            {/* A page or a thread that is still being read, or couldn't be. */}
            {threadWaiting && !gaveUp ? (
              <View className="mb-3" accessibilityLiveRegion="polite">
                <WorkingLine text="Reading the thread…" />
              </View>
            ) : summary.sourceType === "web" && summary.status === "failed" ? (
              <View className="mb-3 gap-3">
                <Text
                  className="text-sm text-[#374151] dark:text-[#d1d5db]"
                  style={{ fontFamily: "DMSans" }}
                  accessibilityRole="alert"
                >
                  {summary.errorMessage ?? "Couldn't read this page."}
                </Text>
                <QuietButton label="Retry" onPress={retryRead} />
              </View>
            ) : null}

            {/* A voice note: play it back, and say so while its words are still being worked out. */}
            {summary.sourceType === "voice" ? (
              <View className="mb-3 gap-3">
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
          </View>

          {/* The tabs ride under the bar once the header scrolls away. */}
          {original ? (
            <View className="flex-row px-4 bg-white dark:bg-[#1e1e1e]">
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
                    minHeight: 44,
                    borderBottomWidth: 3,
                    borderBottomColor: shown === key ? neon[600] : dark ? "#2a2a2a" : "#f3f4f6",
                  }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: shown === key }}
                >
                  <Text
                    className={`font-bold ${shown === key ? "text-[#111827] dark:text-white" : "text-[#6b7280] dark:text-[#9ca3af]"}`}
                    style={{ fontFamily: "DMSans", fontSize: 15 }}
                  >
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          <View className={`px-4 ${original ? "pt-5" : "pt-1"}`}>
            {original && shown === "original" ? (
              isReddit(summary) ? (
                <ThreadText content={original.text} />
              ) : (
                <OriginalText text={original.text} />
              )
            ) : (
              <>
                {summary.summaryJson?.lesson ? (
                  <LessonCard lesson={summary.summaryJson.lesson} />
                ) : null}
                {note ? (
                  <Section title="Short note">
                    <Text
                      selectable
                      className="text-base text-[#1f2937] dark:text-[#f0f0f0] leading-6"
                      style={{ fontFamily: "DMSans" }}
                    >
                      {note}
                    </Text>
                  </Section>
                ) : null}
                <SummaryContent
                  summary={summary}
                  hideRaw={!!original}
                  onTagsChange={
                    unsaved
                      ? undefined
                      : (patch) => setSummary((prev) => (prev ? { ...prev, ...patch } : prev))
                  }
                />
              </>
            )}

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
          </View>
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
