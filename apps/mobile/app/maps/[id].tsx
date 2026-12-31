import { useCallback, useEffect, useState } from "react";
import {
  ActionSheetIOS,
  Alert,
  Linking,
  Platform,
  RefreshControl,
  ScrollView,
  Share,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { AccountMap, MapIdea } from "@cliphy/shared";
import { neon } from "@cliphy/shared";
import { deleteMap, getMap } from "../../lib/api";
import { errorText } from "../../lib/errorText";
import {
  ideaShare,
  mapAgainSource,
  mapMetaLine,
  mapSettled,
  progressLine,
  splitIdeas,
} from "../../lib/maps";
import { askName } from "../../lib/mapChat";
import { usePoll } from "../../lib/usePoll";
import { QueueCardSkeleton } from "../../components/Skeleton";
import {
  Avatar,
  Card,
  FONT,
  LilacCard,
  PlatformIcon,
  QuietButton,
  SectionLabel,
  TopBar,
  WorkingLine,
  usePalette,
} from "../../components/mapsUi";

/** One account's map: its thesis, and its ideas by how much it says about each. */
export default function MapScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const p = usePalette();
  const [map, setMap] = useState<AccountMap | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await getMap(id);
      setMap(res.map);
      setProblem(null);
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  usePoll(() => void load(), !!map && !mapSettled(map));

  function confirmDelete() {
    Alert.alert("Delete this map?", undefined, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () =>
          void deleteMap(id)
            .then(() => router.back())
            .catch((err: unknown) => Alert.alert("Error", errorText(err))),
      },
    ]);
  }

  const openLabel = map?.platform === "youtube" ? "Open on YouTube" : "Open on X";

  function showMenu() {
    if (!map) return;
    const actions = [
      { label: openLabel, run: () => void Linking.openURL(map.url) },
      {
        label: "Map again",
        run: () =>
          router.push(`/maps/new?source=${encodeURIComponent(mapAgainSource(map))}` as never),
      },
      { label: "Delete", run: confirmDelete, destructive: true },
    ];
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: [...actions.map((a) => a.label), "Cancel"],
          cancelButtonIndex: actions.length,
          destructiveButtonIndex: actions.findIndex((a) => a.destructive),
        },
        (i) => actions[i]?.run(),
      );
    } else {
      Alert.alert(
        map.name ?? map.handle,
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

  function share() {
    if (!map) return;
    const message = [map.name ?? map.handle, map.thesis, map.url].filter(Boolean).join("\n\n");
    void Share.share({ message }).catch(() => {});
  }

  const { main, aside } = splitIdeas(map?.ideas ?? []);
  const status = map ? progressLine(map) : null;

  function ideaCard(idea: MapIdea) {
    if (!map) return null;
    const part = ideaShare(idea, map);
    return (
      <Card
        key={idea.key}
        dashed={idea.aside}
        onPress={() =>
          router.push({
            pathname: "/maps/[id]/[idea]",
            params: { id: map.id, idea: idea.key, name: map.name ?? map.handle },
          } as never)
        }
        accessibilityLabel={`${idea.title}, ${idea.itemCount}`}
        style={{ paddingHorizontal: 12, paddingVertical: 10 }}
      >
        <View className="flex-row items-baseline" style={{ gap: 8 }}>
          <Text
            style={{ flex: 1, fontFamily: FONT, fontSize: 15, fontWeight: "700", color: p.text }}
          >
            {idea.title}
          </Text>
          <Text style={{ fontFamily: FONT, fontSize: 13, fontWeight: "500", color: p.muted }}>
            {idea.itemCount}
          </Text>
        </View>
        <View
          style={{ height: 4, borderRadius: 2, backgroundColor: p.track, marginVertical: 6 }}
          aria-hidden
        >
          <View
            style={{
              width: `${Math.round(part * 100)}%`,
              height: 4,
              borderRadius: 2,
              backgroundColor: idea.aside ? p.muted : neon[600],
            }}
          />
        </View>
        <Text style={{ fontFamily: FONT, fontSize: 13, lineHeight: 18, color: p.soft }}>
          {idea.point}
        </Text>
      </Card>
    );
  }

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: p.bg }}>
      <TopBar
        onShare={map?.status === "ready" ? share : undefined}
        onMore={map ? showMenu : undefined}
      />
      {loading ? (
        <View className="px-4 py-4 gap-3">
          <QueueCardSkeleton />
          <QueueCardSkeleton />
        </View>
      ) : !map ? (
        <View style={{ padding: 16, gap: 12 }}>
          <Text style={{ fontFamily: FONT, fontSize: 14, color: p.soft }}>
            {problem ?? "Error"}
          </Text>
          <QuietButton label="Retry" onPress={() => void load()} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: 14,
            paddingBottom: 40,
            gap: 12,
          }}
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
          <View className="flex-row items-center" style={{ gap: 12 }}>
            <Avatar name={map.name} handle={map.handle} url={map.avatarUrl} size={52} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                style={{
                  fontFamily: FONT,
                  fontSize: 20,
                  lineHeight: 24,
                  fontWeight: "700",
                  color: p.text,
                }}
                accessibilityRole="header"
              >
                {map.name ?? map.handle}
              </Text>
              <View className="flex-row items-center" style={{ gap: 6, marginTop: 2 }}>
                <PlatformIcon platform={map.platform} />
                <Text style={{ flex: 1, fontFamily: FONT, fontSize: 13, color: p.muted }}>
                  {mapMetaLine(map)}
                </Text>
              </View>
            </View>
          </View>

          {map.status === "failed" ? (
            <View style={{ gap: 12 }}>
              <Text style={{ fontFamily: FONT, fontSize: 14, color: p.soft }}>{status}</Text>
              <QuietButton label="Delete map" onPress={confirmDelete} />
            </View>
          ) : status ? (
            <WorkingLine text={status} />
          ) : null}

          {map.thesis ? (
            <LilacCard style={{ paddingHorizontal: 16, paddingVertical: 14 }}>
              <SectionLabel lilac>Thesis</SectionLabel>
              <Text
                style={{
                  fontFamily: FONT,
                  fontSize: 17,
                  lineHeight: 24,
                  fontWeight: "500",
                  color: p.text,
                }}
              >
                {map.thesis}
              </Text>
            </LilacCard>
          ) : null}

          {map.status === "ready" ? (
            <Card
              onPress={() =>
                router.push({
                  pathname: "/maps/[id]/chat",
                  params: { id: map.id, name: map.name ?? "", handle: map.handle },
                } as never)
              }
              accessibilityLabel={`Ask ${askName(map.name, map.handle)}`}
              style={{
                minHeight: 48,
                paddingHorizontal: 14,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
              }}
            >
              <Ionicons name="chatbubble-ellipses-outline" size={19} color={neon[600]} />
              <Text style={{ fontFamily: FONT, fontSize: 15, fontWeight: "700", color: p.text }}>
                Ask {askName(map.name, map.handle)}
              </Text>
            </Card>
          ) : null}

          {main.length ? (
            <View className="flex-row items-baseline justify-between" style={{ gap: 8 }}>
              <Text style={{ fontFamily: FONT, fontSize: 15, fontWeight: "700", color: p.text }}>
                {main.length} {main.length === 1 ? "idea" : "ideas"}
              </Text>
              {map.duplicateCount > 0 ? (
                <Text style={{ fontFamily: FONT, fontSize: 12, color: p.muted }}>
                  {map.duplicateCount} {map.duplicateCount === 1 ? "repeat" : "repeats"} counted
                  once
                </Text>
              ) : null}
            </View>
          ) : null}
          <View style={{ gap: 8 }}>{main.map(ideaCard)}</View>

          {aside.length ? (
            <View style={{ gap: 8, marginTop: 4 }}>
              <SectionLabel>Off-topic</SectionLabel>
              {aside.map(ideaCard)}
            </View>
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
