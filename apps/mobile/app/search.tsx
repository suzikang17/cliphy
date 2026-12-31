import { useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import type { AccountMap, LibraryCounts, LibraryTopic, Summary } from "@cliphy/shared";
import {
  addClip,
  getLibraryCounts,
  getMaps,
  getPodcastFeeds,
  getTopics,
  searchClips,
} from "../lib/api";
import { clipSaved } from "../lib/clipEvents";
import { errorText } from "../lib/errorText";
import { findIdeas, findTopics, oneEach, pastedLink } from "../lib/home";
import { itemNoun } from "../lib/maps";
import { showQueueError } from "../lib/queueError";
import { readRecent, rememberSearch } from "../lib/recentSearches";
import { BAR_HEIGHT, GlassButton, useBarBottom } from "../components/BottomBar";
import { ClipRow, Heading, TopicChips } from "../components/ClipRow";
import { Glass } from "../components/Glass";
import {
  Avatar,
  BOLD,
  FONT,
  MEDIUM,
  PlatformIcon,
  Tap,
  WorkingLine,
  usePalette,
} from "../components/mapsUi";

type IconName = ComponentProps<typeof Ionicons>["name"];

/** Ideas shown before "Show all". */
const IDEAS = 6;

/** One box for everything: words find clips, creators' ideas and topics; a link is saved. */
export default function SearchScreen() {
  const router = useRouter();
  const p = usePalette();
  const bottom = useBarBottom();
  // Above the keyboard there is no edge to keep clear of.
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const subs = [
      Keyboard.addListener("keyboardWillShow", () => setTyping(true)),
      Keyboard.addListener("keyboardWillHide", () => setTyping(false)),
    ];
    return () => subs.forEach((s) => s.remove());
  }, []);
  const input = useRef<TextInput>(null);
  const [text, setText] = useState("");
  const query = text.trim();
  const link = pastedLink(query);

  const [counts, setCounts] = useState<LibraryCounts | null>(null);
  const [maps, setMaps] = useState<AccountMap[] | null>(null);
  const [topics, setTopics] = useState<LibraryTopic[] | null>(null);
  const [feeds, setFeeds] = useState<number | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  // The clips found, and what for: an answer for older words is not shown.
  const [found, setFound] = useState<{ query: string; clips: Summary[]; problem?: string } | null>(
    null,
  );
  const [allIdeas, setAllIdeas] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const quiet = () => {};
    getLibraryCounts().then(setCounts).catch(quiet);
    getMaps()
      .then((r) => setMaps(oneEach(r.maps)))
      .catch(quiet);
    getTopics()
      .then((r) => setTopics(r.topics))
      .catch(quiet);
    getPodcastFeeds()
      .then((r) => setFeeds(r.length))
      .catch(quiet);
    void readRecent().then(setRecent);
  }, []);

  useEffect(() => {
    setAllIdeas(false);
    if (!query || link) return;
    let current = true;
    const t = setTimeout(() => {
      searchClips(query)
        .then((clips) => current && setFound({ query, clips }))
        .catch((err) => current && setFound({ query, clips: [], problem: errorText(err) }));
    }, 300);
    return () => {
      current = false;
      clearTimeout(t);
    };
    // `link` follows from `query`.
  }, [query]);

  const ideas = useMemo(() => findIdeas(maps ?? [], query), [maps, query]);
  const hits = useMemo(() => findTopics(topics ?? [], query), [topics, query]);
  const answered = found?.query === query ? found : null;
  const clips = answered?.clips ?? [];

  const remember = () => void rememberSearch(query).then(setRecent);
  const close = () => (router.canGoBack() ? router.back() : router.replace("/home"));

  async function saveLink(url: string) {
    setSaving(true);
    try {
      await addClip({ url });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      clipSaved("");
      close();
    } catch (err) {
      showQueueError(err);
      setSaving(false);
    }
  }

  function browse() {
    return (
      <View>
        <View className="flex-row flex-wrap" style={{ gap: 10 }}>
          <Place
            icon="albums-outline"
            label="Clips"
            count={counts?.clips}
            onPress={() => router.push("/clips")}
          />
          <Place
            icon="people-outline"
            label="Creators"
            count={maps?.length}
            onPress={() => router.push("/creators")}
          />
          <Place
            icon="pricetag-outline"
            label="Topics"
            count={topics?.length}
            onPress={() => router.push("/topics")}
          />
          <Place
            icon="mic-outline"
            label="Podcasts"
            count={feeds}
            onPress={() => router.push("/podcasts")}
          />
        </View>
        {recent.length ? (
          <View style={{ marginTop: 16 }}>
            <Heading>Recent searches</Heading>
            {recent.map((r) => (
              <Tap
                key={r}
                onPress={() => setText(r)}
                className="flex-row items-center"
                style={{
                  minHeight: 48,
                  gap: 12,
                  borderBottomWidth: 1,
                  borderBottomColor: p.cardLine,
                }}
                accessibilityRole="button"
              >
                <Ionicons name="time-outline" size={18} color={p.muted} />
                <Text
                  numberOfLines={1}
                  style={{ flex: 1, fontFamily: FONT, fontSize: 15, color: p.text }}
                >
                  {r}
                </Text>
              </Tap>
            ))}
          </View>
        ) : null}
      </View>
    );
  }

  function results() {
    const nothing = !ideas.length && !hits.length && !clips.length;
    return (
      <View style={{ gap: 12 }}>
        {ideas.length ? (
          <View>
            <Heading
              link={ideas.length > IDEAS && !allIdeas ? `Show all ${ideas.length}` : undefined}
              onLink={() => setAllIdeas(true)}
            >
              Creators
            </Heading>
            {(allIdeas ? ideas : ideas.slice(0, IDEAS)).map(({ map, idea }) => {
              const name = map.name ?? map.handle;
              const n = idea ? idea.itemCount : map.itemCount;
              return (
                <Tap
                  key={`${map.id}-${idea?.key ?? ""}`}
                  onPress={() => {
                    remember();
                    router.push(
                      (idea
                        ? {
                            pathname: "/maps/[id]/[idea]",
                            params: { id: map.id, idea: idea.key, name, handle: map.handle },
                          }
                        : `/maps/${map.id}`) as never,
                    );
                  }}
                  className="flex-row items-center"
                  style={{ minHeight: 60, gap: 12 }}
                  accessibilityRole="button"
                >
                  <Avatar name={map.name} handle={map.handle} url={map.avatarUrl} size={40} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      numberOfLines={2}
                      style={{ fontFamily: MEDIUM, fontSize: 15, lineHeight: 20, color: p.text }}
                    >
                      {idea ? idea.title : name}
                    </Text>
                    <View className="flex-row items-center" style={{ gap: 6, marginTop: 1 }}>
                      <PlatformIcon platform={map.platform} />
                      <Text
                        numberOfLines={1}
                        style={{ flexShrink: 1, fontFamily: FONT, fontSize: 13, color: p.muted }}
                      >
                        {[idea ? name : null, `${n} ${itemNoun(map.platform, n)}`]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                    </View>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={p.muted} />
                </Tap>
              );
            })}
          </View>
        ) : null}
        {hits.length ? (
          <View>
            <Heading>Topics</Heading>
            <TopicChips topics={hits} />
          </View>
        ) : null}
        {clips.length ? (
          <View>
            <Heading>Clips</Heading>
            {clips.map((clip) => (
              <ClipRow key={clip.id} clip={clip} onOpen={remember} />
            ))}
          </View>
        ) : null}
        {!answered ? (
          <WorkingLine text="Searching your clips…" />
        ) : answered.problem ? (
          <Text style={{ fontFamily: FONT, fontSize: 15, color: p.soft }}>{answered.problem}</Text>
        ) : nothing ? (
          <Text style={{ fontFamily: FONT, fontSize: 15, color: p.soft }}>
            Nothing saved matches that.
          </Text>
        ) : null}
      </View>
    );
  }

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: p.bg }}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{
            width: "100%",
            maxWidth: 720,
            alignSelf: "center",
            paddingHorizontal: 16,
            paddingBottom: 24,
          }}
        >
          <Text
            style={{
              fontFamily: BOLD,
              fontSize: 18,
              lineHeight: 56,
              color: p.text,
              textAlign: "center",
            }}
            accessibilityRole="header"
          >
            {query && !link ? "Results" : "Search"}
          </Text>
          {link ? (
            <View>
              {link.url ? (
                <LinkRow
                  icon="bookmark-outline"
                  label={saving ? "Saving…" : "Save this link"}
                  disabled={saving}
                  onPress={() => void saveLink(link.url as string)}
                />
              ) : null}
              {link.creator ? (
                <LinkRow
                  icon="person-add-outline"
                  label="Add this creator"
                  onPress={() =>
                    router.push(
                      `/maps/new?source=${encodeURIComponent(link.creator as string)}` as never,
                    )
                  }
                />
              ) : null}
            </View>
          ) : query ? (
            results()
          ) : (
            browse()
          )}
        </ScrollView>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "center",
            gap: 10,
            paddingHorizontal: 16,
            paddingTop: 8,
            paddingBottom: typing ? 10 : bottom,
          }}
        >
          <Glass
            style={{ flex: 1, maxWidth: 560, height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2 }}
          >
            <View
              style={{
                flex: 1,
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                paddingLeft: 16,
                paddingRight: 6,
              }}
            >
              <Ionicons name="search" size={20} color={p.accentText} />
              <TextInput
                ref={input}
                autoFocus
                value={text}
                onChangeText={setText}
                onSubmitEditing={() => {
                  if (link?.url && !link.creator) void saveLink(link.url);
                  else if (query && !link) remember();
                }}
                placeholder="Search or paste a link"
                placeholderTextColor={p.muted}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                accessibilityLabel="Search everything you saved"
                style={[
                  { flex: 1, height: 44, fontFamily: MEDIUM, fontSize: 16, color: p.text },
                  Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null,
                ]}
              />
              {text ? (
                <Pressable
                  onPress={() => {
                    setText("");
                    input.current?.focus();
                  }}
                  style={{ width: 40, height: 44, alignItems: "center", justifyContent: "center" }}
                  accessibilityRole="button"
                  accessibilityLabel="Clear"
                >
                  <Ionicons name="close-circle" size={20} color={p.muted} />
                </Pressable>
              ) : null}
            </View>
          </Glass>
          <GlassButton icon="close" label="Close search" onPress={close} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** A way into one kind of thing, with how many there are. Two to a row. */
function Place({
  icon,
  label,
  count,
  onPress,
}: {
  icon: IconName;
  label: string;
  count?: number | null;
  onPress: () => void;
}) {
  const p = usePalette();
  return (
    <Tap
      onPress={onPress}
      style={{
        flexGrow: 1,
        flexBasis: "45%",
        minHeight: 56,
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 14,
        borderRadius: 14,
        backgroundColor: p.lilac,
      }}
      accessibilityRole="button"
      accessibilityLabel={count == null ? label : `${label}, ${count}`}
    >
      <Ionicons name={icon} size={20} color={p.accentText} />
      <Text style={{ flex: 1, fontFamily: BOLD, fontSize: 15, color: p.text }}>{label}</Text>
      {count == null ? null : (
        <Text style={{ fontFamily: FONT, fontSize: 13, color: p.muted }}>{count}</Text>
      )}
    </Tap>
  );
}

function LinkRow({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: IconName;
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const p = usePalette();
  return (
    <Tap
      onPress={onPress}
      disabled={disabled}
      className="flex-row items-center"
      style={{ minHeight: 56, gap: 12, borderBottomWidth: 1, borderBottomColor: p.cardLine }}
      accessibilityRole="button"
    >
      <Ionicons name={icon} size={20} color={p.accentText} />
      <Text style={{ flex: 1, fontFamily: MEDIUM, fontSize: 16, color: p.text }}>{label}</Text>
    </Tap>
  );
}
