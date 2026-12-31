import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import type { AccountMap, MapChatMessage, MapItem } from "@cliphy/shared";
import { neon } from "@cliphy/shared";
import { askMap, clearMapChat, getMap, getMapChat } from "../../../lib/api";
import { errorText } from "../../../lib/errorText";
import { itemMeta } from "../../../lib/maps";
import { askName, chatSuggestions, indexItems, messageSources } from "../../../lib/mapChat";
import { parseChatText, type ChatSegment } from "../../../lib/chatText";
import { QueueCardSkeleton } from "../../../components/Skeleton";
import {
  Bullet,
  Card,
  FONT,
  QuietButton,
  SectionLabel,
  TopBar,
  usePalette,
  Tap,
} from "../../../components/mapsUi";

/** A turn on screen: a stored message, or a question sent here that may have failed. */
type Row = MapChatMessage & { key: string; error?: string };

let nextKey = 0;
const keyed = (m: MapChatMessage): Row => ({ ...m, key: `m${nextKey++}` });

const openItem = (item: MapItem) => void Linking.openURL(item.url);

/** Ask a map's account anything; answers cite its posts or videos. */
export default function MapChatScreen() {
  const params = useLocalSearchParams<{
    id: string;
    name?: string;
    handle?: string;
    focus?: string;
  }>();
  const id = params.id;
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const [map, setMap] = useState<AccountMap | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [items, setItems] = useState<Record<string, MapItem>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [waiting, setWaiting] = useState(false);
  const [draft, setDraft] = useState("");
  const scroller = useRef<ScrollView>(null);

  const who = askName(map?.name ?? params.name, map?.handle ?? params.handle);
  const title = who ? `Ask ${who}` : "Ask";

  const load = useCallback(async () => {
    setLoading(true);
    // The map only feeds the header and the suggestions: a chat still opens without it.
    void getMap(id)
      .then((res) => setMap(res.map))
      .catch(() => {});
    try {
      const res = await getMapChat(id);
      setRows(res.messages.map(keyed));
      setItems(indexItems({}, res.items));
      setProblem(null);
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Sends the question in `row` (already on screen) and puts the answer after it. */
  async function ask(row: Row) {
    setWaiting(true);
    try {
      const res = await askMap(id, row.text);
      setItems((prev) => indexItems(prev, res.items));
      setRows((prev) => {
        const at = prev.findIndex((r) => r.key === row.key);
        const answer = keyed(res.message);
        if (at < 0) return [...prev, answer];
        return [...prev.slice(0, at + 1), answer, ...prev.slice(at + 1)];
      });
    } catch (err) {
      const error = errorText(err);
      setRows((prev) => prev.map((r) => (r.key === row.key ? { ...r, error } : r)));
    } finally {
      setWaiting(false);
    }
  }

  function send(text: string) {
    const question = text.trim();
    if (!question || waiting) return;
    const row = keyed({
      role: "user",
      text: question,
      sourceIds: [],
      at: new Date().toISOString(),
    });
    setRows((prev) => [...prev, row]);
    setDraft("");
    void ask(row);
  }

  function retry(row: Row) {
    if (waiting) return;
    const fresh = { ...row, error: undefined };
    setRows((prev) => prev.map((r) => (r.key === row.key ? fresh : r)));
    void ask(fresh);
  }

  function confirmClear() {
    Alert.alert("Clear this chat?", undefined, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Clear",
        style: "destructive",
        onPress: () =>
          void clearMapChat(id)
            .then(() => {
              setRows([]);
              setItems({});
            })
            .catch((err: unknown) => Alert.alert("Error", errorText(err))),
      },
    ]);
  }

  function showMenu() {
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        { options: ["Clear chat", "Cancel"], cancelButtonIndex: 1, destructiveButtonIndex: 0 },
        (i) => (i === 0 ? confirmClear() : undefined),
      );
    } else {
      Alert.alert(
        title,
        undefined,
        [{ text: "Clear chat", style: "destructive", onPress: confirmClear }],
        { cancelable: true },
      );
    }
  }

  const suggestions = chatSuggestions(who, map?.ideas ?? [], map?.platform ?? null);
  const canSend = !!draft.trim() && !waiting;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: p.bg }}>
      <TopBar title={title} onMore={rows.length && !waiting ? showMenu : undefined} />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        {loading && !rows.length ? (
          <View className="px-4 py-4 gap-3" style={{ flex: 1 }}>
            <QueueCardSkeleton />
          </View>
        ) : problem && !rows.length ? (
          <View style={{ flex: 1, padding: 16, gap: 12 }}>
            <Text style={{ fontFamily: FONT, fontSize: 14, color: p.soft }}>{problem}</Text>
            <QuietButton label="Retry" onPress={() => void load()} />
          </View>
        ) : (
          <ScrollView
            ref={scroller}
            style={{ flex: 1 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: true })}
            contentContainerStyle={{ padding: 16, paddingBottom: 20, gap: 16, flexGrow: 1 }}
          >
            {rows.length === 0 ? (
              <View style={{ gap: 12 }}>
                <Text style={{ fontFamily: FONT, fontSize: 15, lineHeight: 22, color: p.soft }}>
                  Ask anything about what {who ? `${who} says` : "they say"}. Answers cite their{" "}
                  {map?.platform === "youtube" ? "videos" : "posts"}.
                </Text>
                <View style={{ gap: 8, alignItems: "flex-start" }}>
                  {suggestions.map((s) => (
                    <Tap
                      key={s}
                      onPress={() => send(s)}
                      disabled={waiting}
                      style={{
                        minHeight: 44,
                        justifyContent: "center",
                        paddingHorizontal: 14,
                        paddingVertical: 8,
                        borderRadius: 999,
                        backgroundColor: p.lilac,
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={s}
                    >
                      <Text
                        style={{
                          fontFamily: FONT,
                          fontSize: 14,
                          fontWeight: "600",
                          color: p.lilacMuted,
                        }}
                      >
                        {s}
                      </Text>
                    </Tap>
                  ))}
                </View>
              </View>
            ) : null}

            {rows.map((row) =>
              row.role === "user" ? (
                <UserTurn key={row.key} row={row} onRetry={() => retry(row)} busy={waiting} />
              ) : (
                <AnswerTurn key={row.key} row={row} items={items} />
              ),
            )}

            {waiting ? (
              <View
                className="flex-row items-center"
                style={{ gap: 8 }}
                accessibilityLiveRegion="polite"
              >
                <ActivityIndicator size="small" color={neon[600]} />
                <Text style={{ fontFamily: FONT, fontSize: 14, color: p.muted }}>Thinking…</Text>
              </View>
            ) : null}
          </ScrollView>
        )}

        <View
          className="flex-row items-end"
          style={{
            gap: 8,
            paddingHorizontal: 16,
            paddingTop: 8,
            paddingBottom: Math.max(insets.bottom, 8),
            borderTopWidth: 1,
            borderTopColor: p.cardLine,
            backgroundColor: p.bg,
          }}
        >
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={who ? `Ask ${who}…` : "Ask…"}
            placeholderTextColor={p.muted}
            multiline
            autoFocus={params.focus === "1"}
            maxLength={1000}
            accessibilityLabel="Question"
            style={{
              flex: 1,
              minHeight: 44,
              // About five lines, then it scrolls.
              maxHeight: 5 * 20 + 20,
              paddingHorizontal: 14,
              paddingTop: 11,
              paddingBottom: 11,
              borderWidth: 1,
              borderColor: p.control,
              borderRadius: 22,
              backgroundColor: p.card,
              fontFamily: FONT,
              fontSize: 15,
              lineHeight: 20,
              color: p.text,
            }}
          />
          <Pressable
            onPress={() => send(draft)}
            disabled={!canSend}
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: neon[600],
              opacity: canSend ? 1 : 0.4,
            }}
            accessibilityRole="button"
            accessibilityLabel="Send"
            accessibilityState={{ disabled: !canSend, busy: waiting }}
          >
            <Ionicons name="arrow-up" size={22} color="#ffffff" />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** The person's question: a purple bubble on the right; its error and Retry under it. */
function UserTurn({ row, onRetry, busy }: { row: Row; onRetry: () => void; busy: boolean }) {
  const p = usePalette();
  return (
    <View style={{ alignItems: "flex-end", gap: 4 }}>
      <View
        style={{
          maxWidth: "85%",
          paddingHorizontal: 14,
          paddingVertical: 9,
          borderRadius: 18,
          borderBottomRightRadius: 4,
          backgroundColor: neon[600],
        }}
      >
        <Text
          selectable
          style={{ fontFamily: FONT, fontSize: 15, lineHeight: 21, color: "#ffffff" }}
        >
          {row.text}
        </Text>
      </View>
      {row.error ? (
        <View className="flex-row items-center" style={{ gap: 4, maxWidth: "85%" }}>
          <Text
            accessibilityRole="alert"
            style={{ flexShrink: 1, fontFamily: FONT, fontSize: 13, color: p.differ }}
          >
            {row.error}
          </Text>
          {!busy ? (
            <Pressable
              onPress={onRetry}
              hitSlop={8}
              style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Retry"
            >
              <Text
                style={{ fontFamily: FONT, fontSize: 13, fontWeight: "700", color: p.accentText }}
              >
                Retry
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** The answer: formatted text with [n] marks, then its numbered sources. */
function AnswerTurn({ row, items }: { row: Row; items: Record<string, MapItem> }) {
  const p = usePalette();
  const blocks = parseChatText(row.text, row.sourceIds.length);
  const sources = messageSources(row, items);
  const openMark = (n: number) => {
    const item = items[row.sourceIds[n - 1]];
    if (item) openItem(item);
  };

  function runs(segments: ChatSegment[]) {
    return segments.map((s, i) =>
      s.kind === "source" ? (
        <Text
          key={i}
          onPress={() => openMark(s.n)}
          accessibilityRole="link"
          accessibilityLabel={`Source ${s.n}`}
          style={{
            fontFamily: FONT,
            fontSize: 11,
            fontWeight: "700",
            color: p.accentText,
            backgroundColor: p.lilac,
          }}
        >
          {` ${s.n} `}
        </Text>
      ) : (
        <Text key={i} style={s.bold ? { fontWeight: "700", color: p.text } : undefined}>
          {s.text}
        </Text>
      ),
    );
  }

  return (
    <View style={{ gap: 10, paddingRight: 8 }}>
      {blocks.map((b, i) =>
        b.kind === "bullet" ? (
          <Bullet key={i}>{runs(b.segments)}</Bullet>
        ) : (
          <Text
            key={i}
            selectable
            style={{ fontFamily: FONT, fontSize: 15, lineHeight: 22, color: p.body }}
          >
            {runs(b.segments)}
          </Text>
        ),
      )}
      {sources.length ? (
        <View style={{ marginTop: 4 }}>
          <SectionLabel>Sources</SectionLabel>
          <View style={{ gap: 6 }}>
            {sources.map(({ n, item }) => (
              <SourceRow key={n} n={n} item={item} />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** A numbered source: a video's thumbnail and title, or a post's words; opens the original. */
function SourceRow({ n, item }: { n: number; item: MapItem }) {
  const p = usePalette();
  const meta = itemMeta(item);
  const words = item.kind === "video" ? (item.title ?? item.text) : item.text;
  return (
    <Card
      onPress={() => openItem(item)}
      accessibilityLabel={`Source ${n}: ${words}`}
      style={{ padding: 8 }}
    >
      <View className="flex-row items-center" style={{ gap: 10 }}>
        <View
          style={{
            minWidth: 22,
            height: 22,
            borderRadius: 11,
            paddingHorizontal: 4,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: p.lilac,
          }}
        >
          <Text style={{ fontFamily: FONT, fontSize: 12, fontWeight: "700", color: p.accentText }}>
            {n}
          </Text>
        </View>
        {item.kind === "video" && item.thumbnailUrl ? (
          <Image
            source={{ uri: item.thumbnailUrl }}
            style={{ width: 64, height: 36, borderRadius: 4, backgroundColor: p.track }}
            accessibilityIgnoresInvertColors
          />
        ) : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            numberOfLines={2}
            style={{
              fontFamily: FONT,
              fontSize: 13,
              lineHeight: 18,
              fontWeight: item.kind === "video" ? "700" : "400",
              color: item.kind === "video" ? p.text : p.body,
            }}
          >
            {words}
          </Text>
          {meta ? (
            <Text style={{ fontFamily: FONT, fontSize: 12, color: p.muted, marginTop: 2 }}>
              {meta}
            </Text>
          ) : null}
        </View>
      </View>
    </Card>
  );
}
