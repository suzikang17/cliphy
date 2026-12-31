import { useCallback, useEffect, useRef, useState } from "react";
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
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import type { AccountMap, CreatorChecks, MapIdea, MapItem } from "@cliphy/shared";
import { neon } from "@cliphy/shared";
import { deleteMap, followCreator, getMap, markCreatorSeen } from "../../lib/api";
import { checksLine } from "../../lib/creatorChecks";
import { errorText } from "../../lib/errorText";
import {
  itemNoun,
  mapAgainSource,
  mapMetaLine,
  mapSettled,
  progressLine,
  shortDate,
  splitIdeas,
} from "../../lib/maps";
import { usePoll } from "../../lib/usePoll";
import { QueueCardSkeleton } from "../../components/Skeleton";
import { Glass } from "../../components/Glass";
import {
  AskBar,
  Avatar,
  BOLD,
  Bullet,
  FONT,
  ItemLabel,
  MEDIUM,
  PlatformIcon,
  QuietButton,
  Tap,
  TopBar,
  WorkingLine,
  useOpenItem,
  usePalette,
} from "../../components/mapsUi";

/** How long a check started from here is waited for. */
const CHECK_WAIT = 4 * 60_000;
/** New posts shown before "Show all". */
const LATEST_SHOWN = 3;

/** One creator: what they say in a line, then their ideas, most talked about first. */
export default function MapScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const p = usePalette();
  const [map, setMap] = useState<AccountMap | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  /** The idea opened in place. */
  const [open, setOpen] = useState<string | null>(null);

  const [latest, setLatest] = useState<MapItem[]>([]);
  const [checks, setChecks] = useState<CreatorChecks>();
  /** When a check started from here: the page is read again until it ends. */
  const [checking, setChecking] = useState<{ since: string | null; at: number } | null>(null);
  /** New when this page was opened: still marked while it is open. */
  const fresh = useRef(new Set<string>());

  const load = useCallback(async () => {
    try {
      const res = await getMap(id);
      const found = res.latest ?? [];
      for (const i of found) if (i.isNew) fresh.current.add(i.id);
      setMap(res.map);
      setLatest(found.map((i) => (fresh.current.has(i.id) ? { ...i, isNew: true } : i)));
      setChecks(res.checks);
      setChecking((c) =>
        c && (res.map.checkedAt !== c.since || Date.now() - c.at > CHECK_WAIT) ? null : c,
      );
      if (res.map.newCount) void markCreatorSeen(id).catch(() => {});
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

  usePoll(() => void load(), (!!map && !mapSettled(map)) || !!checking);

  async function toggleFollow() {
    if (!map) return;
    const before = map;
    setMap({ ...map, followed: !map.followed });
    try {
      const res = await followCreator(id, !before.followed);
      setMap(res.map);
      setChecking(res.checking ? { since: before.checkedAt ?? null, at: Date.now() } : null);
    } catch (err) {
      setMap(before);
      Alert.alert(errorText(err));
    }
  }

  function confirmDelete() {
    Alert.alert("Delete this creator's map?", undefined, [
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

  const openLabel = `Open on ${{ youtube: "YouTube", reddit: "Reddit", x: "X" }[map?.platform ?? "x"]}`;

  function showMenu() {
    if (!map) return;
    const actions = [
      ...(map.status === "ready" ? [{ label: "Share", run: share }] : []),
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
  const ideaRow = (idea: MapIdea) =>
    map ? (
      <IdeaRow
        key={idea.key}
        idea={idea}
        map={map}
        open={open === idea.key}
        onToggle={() => setOpen((k) => (k === idea.key ? null : idea.key))}
      />
    ) : null;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: p.bg }}>
      <TopBar title={map ? <Who map={map} /> : undefined} onMore={map ? showMenu : undefined} />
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
            width: "100%",
            maxWidth: 720,
            alignSelf: "center",
            paddingHorizontal: 16,
            paddingTop: 12,
            paddingBottom: 128,
            gap: 28,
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
          {map.status === "failed" ? (
            <View style={{ gap: 12 }}>
              <Text style={{ fontFamily: FONT, fontSize: 14, color: p.soft }}>{status}</Text>
              <QuietButton label="Delete" onPress={confirmDelete} />
            </View>
          ) : status ? (
            <WorkingLine text={status} />
          ) : null}

          {map.status === "ready" ? (
            <View className="flex-row items-center" style={{ gap: 12 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                {checking ? (
                  <WorkingLine text="Looking for new posts…" />
                ) : (
                  <Text style={{ fontFamily: FONT, fontSize: 13, color: p.muted }}>
                    {checksLine(map, checks)}
                  </Text>
                )}
              </View>
              <FollowButton on={!!map.followed} onPress={() => void toggleFollow()} />
            </View>
          ) : null}

          {latest.length ? <Latest items={latest} map={map} /> : null}

          {map.thesis || main.length ? (
            <View>
              <SectionTitle>Main ideas</SectionTitle>
              {map.thesis ? (
                <Text
                  style={{
                    fontFamily: FONT,
                    fontSize: 16,
                    lineHeight: 24,
                    color: p.body,
                    marginTop: 6,
                  }}
                >
                  {map.thesis}
                </Text>
              ) : null}
              <Text style={{ fontFamily: FONT, fontSize: 13, color: p.muted, marginTop: 6 }}>
                {[
                  mapMetaLine(map),
                  map.duplicateCount > 0
                    ? `${map.duplicateCount} ${map.duplicateCount === 1 ? "repeat" : "repeats"} counted once`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
              <View style={{ marginTop: 8 }}>{main.map(ideaRow)}</View>
            </View>
          ) : null}

          {aside.length ? (
            <View>
              <SectionTitle>Off-topic</SectionTitle>
              <View style={{ marginTop: 4 }}>{aside.map(ideaRow)}</View>
            </View>
          ) : null}
        </ScrollView>
      )}
      {map?.status === "ready" ? <AskBar id={map.id} name={map.name} handle={map.handle} /> : null}
    </SafeAreaView>
  );
}

function FollowButton({ on, onPress }: { on: boolean; onPress: () => void }) {
  const p = usePalette();
  return (
    <Tap
      onPress={onPress}
      hitSlop={4}
      style={{
        height: 36,
        borderRadius: 18,
        paddingHorizontal: 16,
        justifyContent: "center",
        backgroundColor: on ? p.lilac : neon[600],
      }}
      accessibilityRole="button"
      accessibilityLabel={on ? "Following" : "Follow"}
      accessibilityState={{ selected: on }}
    >
      <Text style={{ fontFamily: BOLD, fontSize: 14, color: on ? p.lilacLabel : "#ffffff" }}>
        {on ? "Following" : "Follow"}
      </Text>
    </Tap>
  );
}

/** What checks found in the last two weeks, newest first; new ones have a dot. */
function Latest({ items, map }: { items: MapItem[]; map: AccountMap }) {
  const p = usePalette();
  const openItem = useOpenItem();
  const [all, setAll] = useState(false);
  const titleOf = new Map(map.ideas.map((i) => [i.key, i.title]));
  const shown = all ? items : items.slice(0, LATEST_SHOWN);
  return (
    <View>
      <SectionTitle>{`New ${itemNoun(map.platform, 2)}`}</SectionTitle>
      <View style={{ marginTop: 4 }}>
        {shown.map((item) => {
          const about = [shortDate(item.publishedAt), titleOf.get(item.ideaKey ?? "")]
            .filter(Boolean)
            .join(" · ");
          return (
            <Tap
              key={item.id}
              onPress={() => openItem(item)}
              className="flex-row"
              style={{
                gap: 10,
                paddingVertical: 12,
                borderBottomWidth: 1,
                borderBottomColor: p.cardLine,
              }}
              accessibilityRole="link"
              accessibilityLabel={`${item.title ?? item.text}, ${about}${item.isNew ? ", new" : ""}`}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <ItemLabel item={item} />
                <Text
                  numberOfLines={2}
                  style={{ fontFamily: MEDIUM, fontSize: 15, lineHeight: 21, color: p.text }}
                >
                  {(item.kind === "comment" ? item.text : (item.title ?? item.text)).replace(
                    /\s+/g,
                    " ",
                  )}
                </Text>
                <Text
                  numberOfLines={1}
                  style={{ fontFamily: FONT, fontSize: 13, color: p.muted, marginTop: 2 }}
                >
                  {about}
                </Text>
              </View>
              {item.isNew ? (
                <View
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    marginTop: 7,
                    backgroundColor: neon[600],
                  }}
                />
              ) : null}
            </Tap>
          );
        })}
      </View>
      {items.length > shown.length ? (
        <Tap
          onPress={() => setAll(true)}
          style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
          accessibilityRole="button"
        >
          <Text style={{ fontFamily: BOLD, fontSize: 14, color: p.accentText }}>
            Show all {items.length}
          </Text>
        </Tap>
      ) : null}
    </View>
  );
}

/** Whose page this is, in the middle of the header. */
function Who({ map }: { map: AccountMap }) {
  const p = usePalette();
  return (
    <Glass style={{ height: 44, borderRadius: 22, maxWidth: "100%" }}>
      <View
        style={{
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingLeft: 6,
          paddingRight: 16,
        }}
      >
        <Avatar name={map.name} handle={map.handle} url={map.avatarUrl} size={32} />
        <Text
          numberOfLines={1}
          style={{ flexShrink: 1, fontFamily: BOLD, fontSize: 16, color: p.text }}
          accessibilityRole="header"
        >
          {map.name ?? map.handle}
        </Text>
        <PlatformIcon platform={map.platform} />
      </View>
    </Glass>
  );
}

function SectionTitle({ children }: { children: string }) {
  const p = usePalette();
  return (
    <Text
      style={{ fontFamily: BOLD, fontSize: 20, lineHeight: 26, color: p.text }}
      accessibilityRole="header"
    >
      {children}
    </Text>
  );
}

/** One idea: its title and point; a tap opens what they say about it, in place. */
function IdeaRow({
  idea,
  map,
  open,
  onToggle,
}: {
  idea: MapIdea;
  map: AccountMap;
  open: boolean;
  onToggle: () => void;
}) {
  const p = usePalette();
  const router = useRouter();
  return (
    <View style={{ borderBottomWidth: 1, borderBottomColor: p.cardLine }}>
      <Tap
        onPress={onToggle}
        className="flex-row items-center"
        style={{ minHeight: 64, gap: 12, paddingVertical: 12 }}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontFamily: BOLD, fontSize: 16, lineHeight: 22, color: p.text }}>
            {idea.title}
          </Text>
          <Text style={{ fontFamily: FONT, fontSize: 14, lineHeight: 20, color: p.muted }}>
            {idea.point}
          </Text>
        </View>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={20} color={p.muted} />
      </Tap>
      {open ? (
        <View style={{ gap: 8, paddingBottom: 4 }}>
          {idea.mainPoints.map((point, i) => (
            <Bullet key={i}>{point}</Bullet>
          ))}
          {idea.tryIt ? (
            <Text
              selectable
              style={{ fontFamily: FONT, fontSize: 14, lineHeight: 20, color: p.body }}
            >
              <Text style={{ fontFamily: BOLD }}>Try it: </Text>
              {idea.tryIt}
            </Text>
          ) : null}
          <Tap
            onPress={() =>
              router.push({
                pathname: "/maps/[id]/[idea]",
                params: {
                  id: map.id,
                  idea: idea.key,
                  name: map.name ?? map.handle,
                  handle: map.handle,
                },
              } as never)
            }
            style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
            accessibilityRole="link"
          >
            <Text style={{ fontFamily: BOLD, fontSize: 14, color: p.accentText }}>
              See {idea.itemCount === 1 ? "the" : `all ${idea.itemCount}`}{" "}
              {itemNoun(map.platform, idea.itemCount)}
            </Text>
          </Tap>
        </View>
      ) : null}
    </View>
  );
}
