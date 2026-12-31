import { useCallback, useEffect, useRef, useState } from "react";
import { Image, Pressable, ScrollView, Share, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import type { MapIdea, MapItem } from "@cliphy/shared";
import { neon } from "@cliphy/shared";
import { getMapIdea } from "../../../lib/api";
import { onClipGone, onClipSaved } from "../../../lib/clipEvents";
import { errorText } from "../../../lib/errorText";
import { markSaved } from "../../../lib/mapClip";
import { itemLabel, itemMeta, itemNoun, startWithItems } from "../../../lib/maps";
import { QueueCardSkeleton } from "../../../components/Skeleton";
import {
  AskBar,
  Bullet,
  Card,
  FONT,
  ItemLabel,
  QuietButton,
  SectionLabel,
  TopBar,
  TryItCard,
  useOpenItem,
  usePalette,
  BOLD,
} from "../../../components/mapsUi";

/** One idea from a map: its points, what to start with, a prompt, and all its items. */
export default function MapIdeaScreen() {
  const {
    id,
    idea: key,
    name,
    handle,
  } = useLocalSearchParams<{ id: string; idea: string; name?: string; handle?: string }>();
  const p = usePalette();
  const [idea, setIdea] = useState<MapIdea | null>(null);
  const [items, setItems] = useState<MapItem[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const scroller = useRef<ScrollView>(null);
  const allAt = useRef(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getMapIdea(id, key);
      setIdea(res.idea);
      setItems(res.items);
      setProblem(null);
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [id, key]);

  useEffect(() => {
    void load();
  }, [load]);

  // Saved from its own page: marked here. Deleted there, a map's clip goes
  // back to being unsaved, so the items are read again.
  useEffect(() => onClipSaved((clip) => setItems((prev) => markSaved(prev, clip))), []);
  useEffect(
    () =>
      onClipGone(() => {
        getMapIdea(id, key)
          .then((res) => setItems(res.items))
          .catch(() => {});
      }),
    [id, key],
  );

  const kind = items[0]?.kind ?? "video";
  const platform =
    kind === "video" ? "youtube" : kind === "post" || kind === "comment" ? "reddit" : "x";
  const noun = (n: number) => itemNoun(platform, n);
  const picks = idea ? startWithItems(idea, items) : [];

  function share() {
    if (!idea) return;
    const message = [idea.title, idea.point, ...idea.mainPoints.map((m) => `• ${m}`)]
      .filter(Boolean)
      .join("\n");
    void Share.share({ message }).catch(() => {});
  }

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: p.bg }}>
      <TopBar title={name} onShare={idea ? share : undefined} />
      {loading ? (
        <View className="px-4 py-4 gap-3">
          <QueueCardSkeleton />
          <QueueCardSkeleton />
        </View>
      ) : !idea ? (
        <View style={{ padding: 16, gap: 12 }}>
          <Text style={{ fontFamily: FONT, fontSize: 14, color: p.soft }}>
            {problem ?? "Error"}
          </Text>
          <QuietButton label="Retry" onPress={() => void load()} />
        </View>
      ) : (
        <ScrollView
          ref={scroller}
          contentContainerStyle={{ padding: 16, paddingBottom: 128, gap: 18 }}
        >
          <View>
            <Text
              style={{
                fontFamily: BOLD,
                fontSize: 22,
                lineHeight: 28,
                color: p.text,
              }}
              accessibilityRole="header"
            >
              {idea.title}
            </Text>
            <View className="flex-row items-center" style={{ marginTop: 2 }}>
              <Text style={{ fontFamily: FONT, fontSize: 13, color: p.muted }}>
                {idea.itemCount} {noun(idea.itemCount)} ·{" "}
              </Text>
              <Pressable
                onPress={() => scroller.current?.scrollTo({ y: allAt.current, animated: true })}
                hitSlop={14}
                accessibilityRole="button"
                accessibilityLabel={`See all ${idea.itemCount}`}
              >
                <Text style={{ fontFamily: BOLD, fontSize: 13, color: p.accentText }}>
                  See all ›
                </Text>
              </Pressable>
            </View>
          </View>

          {idea.mainPoints.length ? (
            <View>
              <SectionLabel>Main points</SectionLabel>
              <View style={{ gap: 8 }}>
                {idea.mainPoints.map((point, i) => (
                  <Bullet key={i}>{point}</Bullet>
                ))}
              </View>
            </View>
          ) : null}

          {picks.length ? (
            <View>
              <SectionLabel>Start with</SectionLabel>
              <View style={{ gap: 8 }}>
                {picks.map(({ item, why }) => (
                  <ItemRow key={item.id} item={item} why={why} />
                ))}
              </View>
            </View>
          ) : null}

          {idea.tryIt ? <TryItCard prompt={idea.tryIt} /> : null}

          {items.length ? (
            <View onLayout={(e) => (allAt.current = e.nativeEvent.layout.y)}>
              <SectionLabel>All {items.length}</SectionLabel>
              <View style={{ gap: 8 }}>
                {items.map((item) => (
                  <ItemRow key={item.id} item={item} />
                ))}
              </View>
            </View>
          ) : null}
        </ScrollView>
      )}
      {idea ? <AskBar id={id} name={name ?? null} handle={handle ?? ""} /> : null}
    </SafeAreaView>
  );
}

/** A video (thumbnail, title, views, length) or a post (its words, likes). Opens its clip. */
function ItemRow({ item, why }: { item: MapItem; why?: string }) {
  const p = usePalette();
  const meta = [itemMeta(item), why].filter(Boolean).join(" · ");
  const openItem = useOpenItem();
  const open = () => openItem(item);
  const saved = item.saved ? ", saved" : "";
  const under = (top: number) =>
    meta || item.saved ? (
      <View className="flex-row items-center" style={{ gap: 8, marginTop: top }}>
        {meta ? (
          <Text style={{ flexShrink: 1, fontFamily: FONT, fontSize: 12, color: p.muted }}>
            {meta}
          </Text>
        ) : null}
        {item.saved ? (
          <View className="flex-row items-center" style={{ gap: 3 }}>
            <Ionicons name="bookmark" size={11} color={neon[600]} />
            <Text style={{ fontFamily: BOLD, fontSize: 12, color: p.accentText }}>Saved</Text>
          </View>
        ) : null}
      </View>
    ) : null;

  if (item.kind === "post" || item.kind === "comment") {
    const words = item.text.trim();
    return (
      <Card
        onPress={open}
        accessibilityLabel={`${itemLabel(item)}: ${item.kind === "post" ? item.title : words}${saved}`}
        style={{ paddingHorizontal: 12, paddingVertical: 10 }}
      >
        <ItemLabel item={item} />
        {item.kind === "post" ? (
          <Text style={{ fontFamily: BOLD, fontSize: 15, lineHeight: 20, color: p.text }}>
            {item.title}
          </Text>
        ) : null}
        {words ? (
          <Text
            numberOfLines={item.kind === "post" ? 4 : 12}
            style={{ fontFamily: FONT, fontSize: 14, lineHeight: 20, color: p.body, marginTop: 2 }}
          >
            {words}
          </Text>
        ) : null}
        {under(4)}
      </Card>
    );
  }

  if (item.kind === "tweet") {
    return (
      <Card
        onPress={open}
        accessibilityLabel={`${item.text}${saved}`}
        style={{ paddingHorizontal: 12, paddingVertical: 10 }}
      >
        <Text
          numberOfLines={12}
          style={{ fontFamily: FONT, fontSize: 14, lineHeight: 20, color: p.body }}
        >
          {item.text}
        </Text>
        {under(4)}
      </Card>
    );
  }

  return (
    <Card
      onPress={open}
      accessibilityLabel={`${item.title ?? item.text}${saved}`}
      style={{ padding: 8 }}
    >
      <View className="flex-row items-center" style={{ gap: 10 }}>
        {item.thumbnailUrl ? (
          <View>
            <Image
              source={{ uri: item.thumbnailUrl }}
              style={{ width: 96, height: 54, borderRadius: 5, backgroundColor: p.track }}
              accessibilityIgnoresInvertColors
            />
            <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
              <View
                className="rounded-full items-center justify-center"
                style={{ width: 22, height: 22, backgroundColor: "rgba(0,0,0,0.55)" }}
              >
                <Ionicons name="play" size={11} color="#ffffff" />
              </View>
            </View>
          </View>
        ) : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            numberOfLines={3}
            style={{
              fontFamily: BOLD,
              fontSize: 14,
              lineHeight: 18,
              color: p.text,
            }}
          >
            {item.title ?? item.text}
          </Text>
          {under(2)}
        </View>
      </View>
    </Card>
  );
}
