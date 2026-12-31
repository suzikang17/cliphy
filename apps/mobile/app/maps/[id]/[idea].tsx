import { useCallback, useEffect, useRef, useState } from "react";
import { Image, Linking, Pressable, ScrollView, Share, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import type { MapIdea, MapItem } from "@cliphy/shared";
import { getMapIdea } from "../../../lib/api";
import { errorText } from "../../../lib/errorText";
import { itemMeta, startWithItems } from "../../../lib/maps";
import { QueueCardSkeleton } from "../../../components/Skeleton";
import {
  AskBar,
  Bullet,
  Card,
  FONT,
  QuietButton,
  SectionLabel,
  TopBar,
  TryItCard,
  usePalette,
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

  const video = items.some((i) => i.kind === "video") || items.length === 0;
  const noun = (n: number) => (video ? (n === 1 ? "video" : "videos") : n === 1 ? "post" : "posts");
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
          contentContainerStyle={{ padding: 16, paddingBottom: 24, gap: 18 }}
        >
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
                <Text
                  style={{ fontFamily: FONT, fontSize: 13, fontWeight: "700", color: p.accentText }}
                >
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

/** A video (thumbnail, title, views, length) or a post (its words, likes). Opens the original. */
function ItemRow({ item, why }: { item: MapItem; why?: string }) {
  const p = usePalette();
  const meta = [itemMeta(item), why].filter(Boolean).join(" · ");
  const open = () => void Linking.openURL(item.url);

  if (item.kind === "tweet") {
    return (
      <Card
        onPress={open}
        accessibilityLabel={item.text}
        style={{ paddingHorizontal: 12, paddingVertical: 10 }}
      >
        <Text
          numberOfLines={12}
          style={{ fontFamily: FONT, fontSize: 14, lineHeight: 20, color: p.body }}
        >
          {item.text}
        </Text>
        {meta ? (
          <Text style={{ fontFamily: FONT, fontSize: 12, color: p.muted, marginTop: 4 }}>
            {meta}
          </Text>
        ) : null}
      </Card>
    );
  }

  return (
    <Card onPress={open} accessibilityLabel={item.title ?? item.text} style={{ padding: 8 }}>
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
              fontFamily: FONT,
              fontSize: 14,
              lineHeight: 18,
              fontWeight: "700",
              color: p.text,
            }}
          >
            {item.title ?? item.text}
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
