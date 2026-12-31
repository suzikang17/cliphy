import { useCallback, useState } from "react";
import { RefreshControl, ScrollView, Text, View, type ScrollViewProps } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import type { AccountMap } from "@cliphy/shared";
import { neon } from "@cliphy/shared";
import { getMaps } from "../lib/api";
import { newLabel } from "../lib/creatorChecks";
import { errorText } from "../lib/errorText";
import { mapCountLabel, mapSettled, needsPro, progressLine } from "../lib/maps";
import { usePoll } from "../lib/usePoll";
import { BAR_SPACE } from "./BottomBar";
import { ClipLoader } from "./ClipLoader";
import { UpgradePrompt } from "./UpgradePrompt";
import {
  Avatar,
  Card,
  FONT,
  BOLD,
  MainButton,
  PlatformIcon,
  QuietButton,
  usePalette,
} from "./mapsUi";

/** The creators you mapped: X accounts, YouTube channels and Reddit users. */
export function MapsList({ onScroll }: Pick<ScrollViewProps, "onScroll">) {
  const router = useRouter();
  const p = usePalette();
  const [maps, setMaps] = useState<AccountMap[] | null>(null);
  const [problem, setProblem] = useState<{ text: string; pro: boolean } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await getMaps();
      setMaps(res.maps);
      setProblem(null);
    } catch (err) {
      setProblem({ text: errorText(err), pro: needsPro(err) });
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  usePoll(() => void load(), !!maps?.some((m) => !mapSettled(m)));

  const newMap = () => router.push("/maps/new" as never);

  return (
    <ScrollView
      onScroll={onScroll}
      scrollEventThrottle={16}
      contentContainerStyle={{
        width: "100%",
        maxWidth: 720,
        alignSelf: "center",
        padding: 16,
        paddingBottom: BAR_SPACE,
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
      {maps?.length ? (
        <View className="flex-row items-center justify-between" style={{ gap: 12 }}>
          <Text style={{ fontFamily: FONT, fontSize: 13, color: p.muted }}>
            {maps.length} {maps.length === 1 ? "creator" : "creators"}
          </Text>
          <MainButton label="Add" icon="add" onPress={newMap} />
        </View>
      ) : null}
      {problem?.pro ? <UpgradePrompt /> : null}
      {problem ? (
        <View style={{ gap: 12 }}>
          <Text style={{ fontFamily: FONT, fontSize: 14, color: p.soft }}>{problem.text}</Text>
          {maps ? null : <QuietButton label="Retry" onPress={() => void load()} />}
        </View>
      ) : null}
      {!maps && !problem ? <ClipLoader /> : null}
      {maps && maps.length === 0 ? (
        <View style={{ gap: 14 }}>
          <Text style={{ fontFamily: FONT, fontSize: 14, lineHeight: 20, color: p.soft }}>
            Paste an X account, a YouTube channel or a Reddit user to see their ideas, grouped, with
            what to read or watch first.
          </Text>
          <MainButton label="Add a creator" icon="add" onPress={newMap} />
        </View>
      ) : null}
      {maps?.map((map) => {
        const status = progressLine(map);
        const fresh = newLabel(map);
        const ideas = map.ideas.filter((i) => !i.aside).length;
        return (
          <Card
            key={map.id}
            onPress={() => router.push(`/maps/${map.id}` as never)}
            accessibilityLabel={[map.name ?? map.handle, fresh].filter(Boolean).join(", ")}
            style={{ padding: 12 }}
          >
            <View className="flex-row items-center" style={{ gap: 12 }}>
              <Avatar name={map.name} handle={map.handle} url={map.avatarUrl} size={40} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <View className="flex-row items-center" style={{ gap: 6 }}>
                  <Text
                    numberOfLines={1}
                    style={{
                      flexShrink: 1,
                      fontFamily: BOLD,
                      fontSize: 16,
                      color: p.text,
                    }}
                  >
                    {map.name ?? map.handle}
                  </Text>
                  <PlatformIcon platform={map.platform} />
                </View>
                <Text
                  numberOfLines={2}
                  style={{ fontFamily: FONT, fontSize: 13, color: p.muted, marginTop: 2 }}
                >
                  {fresh && !status ? (
                    <Text style={{ fontFamily: BOLD, color: p.accentText }}>{fresh} · </Text>
                  ) : null}
                  {status ?? `${ideas} ${ideas === 1 ? "idea" : "ideas"} · ${mapCountLabel(map)}`}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={p.muted} />
            </View>
          </Card>
        );
      })}
    </ScrollView>
  );
}
