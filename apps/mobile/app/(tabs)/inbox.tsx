import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import type { InboxResponse, InboxSuggestion, Summary } from "@cliphy/shared";
import { neon } from "@cliphy/shared";
import {
  dismissDigestItem,
  getInbox,
  keepDigestItem,
  markRead,
  queuePodcastEpisode,
  skipPodcastEpisode,
} from "../../lib/api";
import { errorText } from "../../lib/errorText";
import { clipRead, onClipGone, onClipRead } from "../../lib/clipEvents";
import {
  clipMeta,
  hasNoSources,
  inboxCount,
  isWorking,
  putBack,
  setInboxCount,
  suggestionMeta,
  withoutId,
} from "../../lib/inbox";
import { clipThumb, clipTitle } from "../../lib/topics";
import { ClipLoader } from "../../components/ClipLoader";
import { Logo } from "../../components/Logo";
import { Card, FONT, QuietButton, SectionLabel, usePalette } from "../../components/mapsUi";

function failed(err: unknown) {
  Alert.alert(errorText(err));
}

export default function InboxScreen() {
  const router = useRouter();
  const p = usePalette();
  const [data, setData] = useState<InboxResponse | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [markingAll, setMarkingAll] = useState(false);
  // Rows done/saved/skipped while a load was in flight stay gone.
  const removed = useRef(new Set<string>());

  const load = useCallback(async () => {
    try {
      const next = await getInbox();
      setData({
        ...next,
        unread: next.unread.filter((c) => !removed.current.has(c.id)),
        suggestions: next.suggestions.filter((s) => !removed.current.has(s.id)),
      });
      removed.current.clear();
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

  // The bottom bar's badge follows what is shown here.
  useEffect(() => {
    if (data) setInboxCount(inboxCount(data));
  }, [data]);

  const dropClip = useCallback((id: string) => {
    removed.current.add(id);
    setData((d) => (d ? { ...d, unread: withoutId(d.unread, id) } : d));
  }, []);

  // Opened, archived or deleted from its own page: off the list.
  useEffect(
    () =>
      onClipRead((id, readAt) => {
        if (readAt) dropClip(id);
        else void load();
      }),
    [dropClip, load],
  );
  useEffect(() => onClipGone(dropClip), [dropClip]);

  function setRowBusy(id: string, on: boolean) {
    setBusy((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function done(clip: Summary) {
    const index = data?.unread.findIndex((c) => c.id === clip.id) ?? 0;
    dropClip(clip.id);
    markRead(clip.id)
      .then((res) => clipRead(clip.id, res.readAt ?? new Date().toISOString()))
      .catch((err) => {
        removed.current.delete(clip.id);
        setData((d) => (d ? { ...d, unread: putBack(d.unread, clip, index) } : d));
        failed(err);
      });
  }

  function markAllDone() {
    const clips = data?.unread ?? [];
    if (!clips.length) return;
    Alert.alert(`Mark ${clips.length} done?`, undefined, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Mark done",
        onPress: () => {
          setMarkingAll(true);
          void (async () => {
            let firstError: unknown = null;
            for (let i = 0; i < clips.length; i += 8) {
              const batch = clips.slice(i, i + 8);
              const results = await Promise.allSettled(batch.map((c) => markRead(c.id)));
              results.forEach((r, j) => {
                if (r.status === "fulfilled") {
                  clipRead(batch[j].id, r.value.readAt ?? new Date().toISOString());
                } else firstError ??= r.reason;
              });
            }
            setMarkingAll(false);
            if (firstError) failed(firstError);
          })();
        },
      },
    ]);
  }

  function act(s: InboxSuggestion, save: boolean) {
    setRowBusy(s.id, true);
    const call =
      s.kind === "digest"
        ? save
          ? keepDigestItem(s.id)
          : dismissDigestItem(s.id)
        : save
          ? queuePodcastEpisode(s.id)
          : skipPodcastEpisode(s.id);
    call
      .then(() => {
        removed.current.add(s.id);
        setData((d) => (d ? { ...d, suggestions: withoutId(d.suggestions, s.id) } : d));
      })
      .catch(failed)
      .finally(() => setRowBusy(s.id, false));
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
    return (
      <View style={{ gap: 24 }}>
        {problem ? (
          <Text style={{ fontFamily: FONT, fontSize: 13, color: p.soft }}>{problem}</Text>
        ) : null}

        <View>
          <View className="flex-row items-center" style={{ marginBottom: 0 }}>
            <View style={{ flex: 1 }}>
              <SectionLabel>To read</SectionLabel>
            </View>
            {data.unread.length > 0 ? (
              <Pressable
                onPress={markAllDone}
                disabled={markingAll}
                style={{
                  minHeight: 44,
                  justifyContent: "center",
                  paddingHorizontal: 4,
                  marginTop: -8,
                }}
                accessibilityRole="button"
                accessibilityLabel="Mark all done"
              >
                {markingAll ? (
                  <ActivityIndicator size="small" color={neon[600]} />
                ) : (
                  <Text
                    style={{
                      fontFamily: FONT,
                      fontSize: 13,
                      fontWeight: "700",
                      color: p.accentText,
                    }}
                  >
                    Mark all done
                  </Text>
                )}
              </Pressable>
            ) : null}
          </View>
          {data.unread.length === 0 ? (
            <Text style={{ fontFamily: FONT, fontSize: 14, color: p.soft }}>All caught up.</Text>
          ) : (
            <View style={{ gap: 8 }}>
              {data.unread.map((clip) => (
                <ClipRow
                  key={clip.id}
                  clip={clip}
                  onOpen={() => router.push(`/summary/${clip.id}`)}
                  onDone={() => done(clip)}
                />
              ))}
            </View>
          )}
        </View>

        <View>
          <SectionLabel>Suggested</SectionLabel>
          {data.suggestions.length === 0 ? (
            hasNoSources(data.sources) ? (
              <View style={{ gap: 4 }}>
                <Text style={{ fontFamily: FONT, fontSize: 14, color: p.soft }}>
                  Nothing to suggest yet. Turn on a source:
                </Text>
                <SourceLink label="Weekly digest" onPress={() => router.push("/weekly-digest")} />
                <SourceLink label="Podcasts" onPress={() => router.push("/podcasts")} />
                <SourceLink
                  label="YouTube subscriptions"
                  onPress={() => router.push("/subscriptions")}
                />
              </View>
            ) : (
              <Text style={{ fontFamily: FONT, fontSize: 14, color: p.soft }}>
                Nothing new from your sources.
              </Text>
            )
          ) : (
            <View style={{ gap: 8 }}>
              {data.suggestions.map((s) => (
                <SuggestionRow
                  key={`${s.kind}-${s.id}`}
                  s={s}
                  busy={busy.has(s.id)}
                  onSave={() => act(s, true)}
                  onSkip={() => act(s, false)}
                />
              ))}
            </View>
          )}
        </View>
      </View>
    );
  })();

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-white dark:bg-[#1e1e1e]">
      <View className="flex-row items-center px-4 py-3 border-b border-[#e5e7eb] dark:border-[#2a2a2a]">
        <Logo size={28} />
        <Text
          className="text-lg font-bold ml-2 text-[#111827] dark:text-white"
          style={{ fontFamily: FONT }}
        >
          Inbox
        </Text>
      </View>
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
    </SafeAreaView>
  );
}

function ClipRow({
  clip,
  onOpen,
  onDone,
}: {
  clip: Summary;
  onOpen: () => void;
  onDone: () => void;
}) {
  const p = usePalette();
  const thumb = clipThumb(clip);
  const title = clipTitle(clip);
  return (
    <Card style={{ flexDirection: "row", alignItems: "center", paddingLeft: 10 }}>
      <Pressable
        onPress={onOpen}
        style={({ pressed }) => [
          { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10 },
          pressed ? { opacity: 0.6 } : null,
        ]}
        accessibilityRole="button"
        accessibilityLabel={title}
      >
        {thumb ? (
          <Image
            source={{ uri: thumb }}
            style={{ width: 64, height: 40, borderRadius: 4, backgroundColor: p.track }}
            aria-hidden
          />
        ) : null}
        <View style={{ flex: 1 }}>
          <Text
            numberOfLines={2}
            style={{ fontFamily: FONT, fontSize: 15, fontWeight: "700", color: p.text }}
          >
            {title}
          </Text>
          <Text
            numberOfLines={1}
            style={{ fontFamily: FONT, fontSize: 12, color: p.muted, marginTop: 2 }}
          >
            {clipMeta(clip)}
            {isWorking(clip) ? " · Working…" : ""}
          </Text>
        </View>
      </Pressable>
      <Pressable
        onPress={onDone}
        style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}
        accessibilityRole="button"
        accessibilityLabel={`Done: ${title}`}
      >
        <Ionicons name="checkmark-circle-outline" size={26} color={neon[600]} />
      </Pressable>
    </Card>
  );
}

function SuggestionRow({
  s,
  busy,
  onSave,
  onSkip,
}: {
  s: InboxSuggestion;
  busy: boolean;
  onSave: () => void;
  onSkip: () => void;
}) {
  const p = usePalette();
  const meta = suggestionMeta(s);
  return (
    <Card style={{ padding: 12 }}>
      <Pressable
        onPress={() => void Linking.openURL(s.url).catch(failed)}
        style={({ pressed }) => (pressed ? { opacity: 0.6 } : null)}
        accessibilityRole="link"
        accessibilityLabel={s.title}
      >
        <Text
          numberOfLines={2}
          style={{ fontFamily: FONT, fontSize: 15, fontWeight: "700", color: p.text }}
        >
          {s.title}
        </Text>
        {meta ? (
          <Text
            numberOfLines={1}
            style={{ fontFamily: FONT, fontSize: 12, color: p.muted, marginTop: 2 }}
          >
            {meta}
          </Text>
        ) : null}
        {s.kind === "digest" && s.why ? (
          <Text
            numberOfLines={1}
            style={{ fontFamily: FONT, fontSize: 12, color: p.accentText, marginTop: 2 }}
          >
            {s.why}
          </Text>
        ) : null}
      </Pressable>
      <View className="flex-row" style={{ gap: 8, marginTop: 10 }}>
        <SmallButton label="Save" primary disabled={busy} onPress={onSave} />
        <SmallButton label="Skip" disabled={busy} onPress={onSkip} />
        {busy ? <ActivityIndicator size="small" color={neon[600]} /> : null}
      </View>
    </Card>
  );
}

function SmallButton({
  label,
  primary,
  disabled,
  onPress,
}: {
  label: string;
  primary?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={{
        minHeight: 36,
        paddingHorizontal: 16,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: primary ? neon[600] : p.control,
        backgroundColor: primary ? neon[600] : p.card,
        justifyContent: "center",
        opacity: disabled ? 0.5 : 1,
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
    >
      <Text
        style={{
          fontFamily: FONT,
          fontSize: 14,
          fontWeight: "700",
          color: primary ? "#ffffff" : p.text,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function SourceLink({ label, onPress }: { label: string; onPress: () => void }) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      className="flex-row items-center"
      style={{ minHeight: 40, gap: 4 }}
      accessibilityRole="link"
      accessibilityLabel={label}
    >
      <Text style={{ fontFamily: FONT, fontSize: 14, fontWeight: "700", color: p.accentText }}>
        {label}
      </Text>
      <Ionicons name="chevron-forward" size={14} color={p.accentText} />
    </Pressable>
  );
}
