import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import type { MapPreview } from "@cliphy/shared";
import { MAP_COUNTS, neon } from "@cliphy/shared";
import { previewMap, startMap } from "../../lib/api";
import { errorText } from "../../lib/errorText";
import {
  estimateLine,
  isIsoDate,
  itemNoun,
  looksLikeSource,
  needsPro,
  scopeFromChoice,
  type ScopeChoice,
} from "../../lib/maps";
import { UpgradePrompt } from "../../components/UpgradePrompt";
import { Avatar, FONT, MainButton, WorkingLine, usePalette } from "../../components/mapsUi";

type Count = (typeof MAP_COUNTS)[number] | "all";
const COUNTS: Count[] = [...MAP_COUNTS, "all"];

/** Start a map: who, how much, and what it costs, before it starts. */
export default function NewMapScreen() {
  const router = useRouter();
  const p = usePalette();
  // Opened from a saved post: its author is filled in.
  const params = useLocalSearchParams<{ source?: string }>();
  const given = typeof params.source === "string" ? params.source : "";
  const [source, setSource] = useState(given);
  const [mode, setMode] = useState<"latest" | "since">("latest");
  const [count, setCount] = useState<Count>(100);
  const [since, setSince] = useState("");
  const [skipReplies, setSkipReplies] = useState(true);
  const [preview, setPreview] = useState<MapPreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<{ text: string; pro: boolean } | null>(null);

  const choice: ScopeChoice = mode === "latest" ? { mode, count } : { mode, date: since };
  const scope = scopeFromChoice(choice);
  const scopeKey = JSON.stringify(scope);
  const trimmed = source.trim();
  const valid = looksLikeSource(trimmed);

  // Once typing stops (and on each change of how much), ask what it would read and cost.
  const seq = useRef(0);
  useEffect(() => {
    const n = ++seq.current;
    if (!valid || !scope) {
      if (!valid) setPreview(null);
      setPreviewing(false);
      return;
    }
    setPreviewing(true);
    const timer = setTimeout(() => {
      previewMap(trimmed, scope)
        .then((res) => {
          if (seq.current !== n) return;
          setPreview(res.preview);
          setProblem(null);
        })
        .catch((err: unknown) => {
          if (seq.current !== n) return;
          setPreview(null);
          setProblem({ text: errorText(err), pro: needsPro(err) });
        })
        .finally(() => {
          if (seq.current === n) setPreviewing(false);
        });
    }, 600);
    return () => clearTimeout(timer);
    // scopeKey stands for scope (a new object each render).
  }, [trimmed, valid, scopeKey]);

  const noun = preview ? itemNoun(preview.platform, 2) : "items";

  async function start() {
    if (!scope || !preview || starting) return;
    setStarting(true);
    setProblem(null);
    try {
      const { map } = await startMap({
        source: trimmed,
        scope,
        ...(preview.platform === "x" ? { skipReplies } : {}),
      });
      router.replace(`/maps/${map.id}` as never);
    } catch (err) {
      setProblem({ text: errorText(err), pro: needsPro(err) });
    } finally {
      setStarting(false);
    }
  }

  const control = {
    borderWidth: 1,
    borderColor: p.control,
  } as const;

  return (
    // A sheet (set in app/_layout.tsx). The scroll view makes room for the
    // keyboard itself; a KeyboardAvoidingView inside a sheet misplaces it.
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 10,
          paddingBottom: 40,
          gap: 16,
        }}
      >
        <View
          aria-hidden
          style={{
            width: 40,
            height: 5,
            borderRadius: 3,
            backgroundColor: p.control,
            alignSelf: "center",
          }}
        />
        <View className="flex-row items-center">
          <Text
            style={{ flex: 1, fontFamily: FONT, fontSize: 22, fontWeight: "700", color: p.text }}
            accessibilityRole="header"
          >
            Map an account
          </Text>
          <Pressable
            onPress={() => router.back()}
            style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={24} color={p.soft} />
          </Pressable>
        </View>

        <View>
          <Text
            style={{
              fontFamily: FONT,
              fontSize: 13,
              fontWeight: "700",
              color: p.text,
              marginBottom: 6,
            }}
          >
            X account or YouTube channel
          </Text>
          <TextInput
            value={source}
            onChangeText={setSource}
            autoFocus={!given}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            // Not "url": the iPhone's URL keyboard has no @ key.
            keyboardType="default"
            textContentType="none"
            returnKeyType="done"
            placeholder="@handle or a link"
            placeholderTextColor="#9ca3af"
            accessibilityLabel="X account or YouTube channel"
            style={{
              ...control,
              minHeight: 48,
              borderRadius: 10,
              paddingHorizontal: 12,
              fontFamily: FONT,
              fontSize: 16,
              color: p.text,
              backgroundColor: p.card,
            }}
          />
          {preview ? (
            <View className="flex-row items-center" style={{ gap: 8, marginTop: 8 }}>
              <Avatar
                name={preview.name}
                handle={preview.handle}
                url={preview.avatarUrl}
                size={24}
              />
              <Text style={{ flex: 1, fontFamily: FONT, fontSize: 13, color: p.soft }}>
                <Text style={{ fontWeight: "700", color: p.text }}>
                  {preview.name ?? preview.handle}
                </Text>
                {preview.platform === "youtube"
                  ? " · YouTube channel"
                  : ` · @${preview.handle} on X`}
              </Text>
            </View>
          ) : previewing ? (
            <View style={{ marginTop: 8 }}>
              <WorkingLine text="Looking it up…" />
            </View>
          ) : null}
        </View>

        <View>
          <Text
            style={{
              fontFamily: FONT,
              fontSize: 13,
              fontWeight: "700",
              color: p.text,
              marginBottom: 6,
            }}
          >
            How much
          </Text>
          <View
            className="flex-row"
            style={{ ...control, borderRadius: 999, overflow: "hidden" }}
            accessibilityRole="tablist"
          >
            {(
              [
                ["latest", `Latest ${noun}`],
                ["since", "Since a date"],
              ] as const
            ).map(([key, label], i) => {
              const on = mode === key;
              return (
                <Pressable
                  key={key}
                  onPress={() => setMode(key)}
                  style={{
                    flex: 1,
                    minHeight: 40,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: on ? neon[600] : p.card,
                    borderLeftWidth: i ? 1 : 0,
                    borderLeftColor: p.control,
                  }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={label}
                >
                  <Text
                    style={{
                      fontFamily: FONT,
                      fontSize: 14,
                      fontWeight: "700",
                      color: on ? "#ffffff" : p.text,
                    }}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {mode === "latest" ? (
            <View className="flex-row" style={{ gap: 8, marginTop: 10 }}>
              {COUNTS.map((c) => {
                const on = count === c;
                const label = c === "all" ? "All" : String(c);
                return (
                  <Pressable
                    key={label}
                    onPress={() => setCount(c)}
                    hitSlop={{ top: 4, bottom: 4 }}
                    style={{
                      flex: 1,
                      minHeight: 36,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: on ? neon[600] : p.control,
                      backgroundColor: on ? neon[600] : p.card,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={c === "all" ? `All ${noun}` : `Latest ${c} ${noun}`}
                  >
                    <Text
                      style={{
                        fontFamily: FONT,
                        fontSize: 14,
                        fontWeight: "700",
                        color: on ? "#ffffff" : p.text,
                      }}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <View style={{ marginTop: 10 }}>
              <TextInput
                value={since}
                onChangeText={setSince}
                placeholder="YYYY-MM-DD"
                placeholderTextColor="#9ca3af"
                autoCorrect={false}
                keyboardType="numbers-and-punctuation"
                maxLength={10}
                accessibilityLabel="Since this date, written year, month, day"
                style={{
                  ...control,
                  minHeight: 44,
                  borderRadius: 10,
                  paddingHorizontal: 12,
                  fontFamily: FONT,
                  fontSize: 16,
                  color: p.text,
                  backgroundColor: p.card,
                }}
              />
              {since.length === 10 && !isIsoDate(since) ? (
                <Text style={{ fontFamily: FONT, fontSize: 12, color: p.muted, marginTop: 6 }}>
                  YYYY-MM-DD
                </Text>
              ) : null}
            </View>
          )}
        </View>

        {preview?.platform === "x" ? (
          <View className="flex-row items-center" style={{ gap: 12, minHeight: 44 }}>
            <Text style={{ flex: 1, fontFamily: FONT, fontSize: 14, color: p.soft }}>
              For X: leave out replies and retweets
            </Text>
            <Switch
              value={skipReplies}
              onValueChange={setSkipReplies}
              trackColor={{ true: neon[600], false: p.control }}
              thumbColor="#ffffff"
              ios_backgroundColor={p.control}
              accessibilityLabel="Leave out replies and retweets"
            />
          </View>
        ) : null}

        {preview && scope ? (
          <View
            style={{
              backgroundColor: p.note,
              borderRadius: 8,
              paddingHorizontal: 12,
              paddingVertical: 10,
              opacity: previewing ? 0.5 : 1,
            }}
          >
            <Text style={{ fontFamily: FONT, fontSize: 13, lineHeight: 19, color: p.soft }}>
              {estimateLine(preview.estimate, preview.platform)}.
            </Text>
          </View>
        ) : null}

        {problem?.pro ? <UpgradePrompt /> : null}
        {problem ? (
          <Text style={{ fontFamily: FONT, fontSize: 13, color: p.soft }} accessibilityRole="alert">
            {problem.text}
          </Text>
        ) : null}

        <MainButton
          label="Map it"
          align="center"
          busy={starting}
          disabled={!preview || !scope || previewing}
          onPress={() => void start()}
        />
      </ScrollView>
    </View>
  );
}
