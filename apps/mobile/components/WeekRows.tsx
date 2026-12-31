import { useState } from "react";
import { Alert, Image, Linking, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import type { InboxSuggestion, VideoDigestItem, WeekRecap } from "@cliphy/shared";
import { errorText } from "../lib/errorText";
import { suggestionMeta } from "../lib/inbox";
import { SourceIcon } from "./ClipRow";
import {
  Avatar,
  Bullet,
  FONT,
  MEDIUM,
  MainButton,
  PlatformIcon,
  QuietButton,
  Tap,
  usePalette,
} from "./mapsUi";

// The rows of "Your week" that no other screen has.

const openUrl = (url: string) =>
  void Linking.openURL(url).catch((err) => Alert.alert(errorText(err)));

/** A creator added this week: who, and their main idea in one line. */
export function CreatorRow({ creator }: { creator: WeekRecap["creators"][number] }) {
  const p = usePalette();
  const router = useRouter();
  const name = creator.name ?? creator.handle;
  return (
    <Tap
      onPress={() => router.push(`/maps/${creator.mapId}`)}
      style={{ flexDirection: "row", gap: 12, paddingVertical: 8, minHeight: 60 }}
      accessibilityRole="button"
      accessibilityLabel={[name, creator.idea].filter(Boolean).join(". ")}
    >
      <Avatar name={creator.name} handle={creator.handle} url={creator.avatarUrl} size={44} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View className="flex-row items-center" style={{ gap: 6 }}>
          <Text
            numberOfLines={1}
            style={{
              flexShrink: 1,
              fontFamily: MEDIUM,
              fontSize: 15,
              lineHeight: 20,
              color: p.text,
            }}
          >
            {name}
          </Text>
          <PlatformIcon platform={creator.platform} />
        </View>
        {creator.idea ? (
          <Text style={{ fontFamily: FONT, fontSize: 14, lineHeight: 20, color: p.soft }}>
            {creator.idea}
          </Text>
        ) : null}
      </View>
    </Tap>
  );
}

interface Choice {
  busy: boolean;
  onSave: () => void;
  onSkip: () => void;
}

/** A new video, summarized. A tap on it opens YouTube; More shows its main points. */
export function VideoRow({ item, ...choice }: { item: VideoDigestItem } & Choice) {
  const p = usePalette();
  const [open, setOpen] = useState(false);
  const points = item.summaryJson.keyPoints ?? [];
  return (
    <View style={{ paddingVertical: 8 }}>
      <NewHead
        title={item.title}
        from={item.channel ?? "YouTube"}
        source="youtube"
        picture={`https://i.ytimg.com/vi/${item.videoId}/mqdefault.jpg`}
        onPress={() => openUrl(item.videoUrl)}
      />
      <Text style={{ fontFamily: FONT, fontSize: 14, lineHeight: 20, color: p.soft, marginTop: 6 }}>
        {item.summaryJson.summary}
      </Text>
      {open ? (
        <View style={{ gap: 6, marginTop: 8 }}>
          {points.map((point, i) => (
            <Bullet key={i}>{point}</Bullet>
          ))}
        </View>
      ) : null}
      <Choices
        {...choice}
        kept={!!item.keptClipId}
        more={points.length && !open ? () => setOpen(true) : undefined}
      />
    </View>
  );
}

/** A podcast episode waiting for a yes. */
export function EpisodeRow({
  episode,
  ...choice
}: { episode: Extract<InboxSuggestion, { kind: "episode" }> } & Choice) {
  return (
    <View style={{ paddingVertical: 8 }}>
      <NewHead
        title={episode.title}
        from={suggestionMeta(episode)}
        source="podcast"
        picture={episode.artworkUrl}
        square
        onPress={() => openUrl(episode.url)}
      />
      <Choices {...choice} />
    </View>
  );
}

function NewHead({
  title,
  from,
  source,
  picture,
  square,
  onPress,
}: {
  title: string;
  from: string;
  source: "youtube" | "podcast";
  picture: string | null;
  square?: boolean;
  onPress: () => void;
}) {
  const p = usePalette();
  return (
    <Tap
      onPress={onPress}
      style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52 }}
      accessibilityRole="link"
      accessibilityLabel={`${title}, ${from}`}
    >
      {picture ? (
        <Image
          source={{ uri: picture }}
          style={{
            width: square ? 52 : 76,
            height: 52,
            borderRadius: 10,
            backgroundColor: p.track,
          }}
          accessibilityIgnoresInvertColors
          aria-hidden
        />
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          numberOfLines={2}
          style={{ fontFamily: MEDIUM, fontSize: 15, lineHeight: 20, color: p.text }}
        >
          {title}
        </Text>
        <View className="flex-row items-center" style={{ gap: 6, marginTop: 1 }}>
          <SourceIcon source={source} />
          <Text
            numberOfLines={1}
            style={{
              flexShrink: 1,
              fontFamily: FONT,
              fontSize: 13,
              lineHeight: 18,
              color: p.muted,
            }}
          >
            {from}
          </Text>
        </View>
      </View>
    </Tap>
  );
}

function Choices({
  busy,
  kept,
  more,
  onSave,
  onSkip,
}: Choice & { kept?: boolean; more?: () => void }) {
  const p = usePalette();
  return (
    <View className="flex-row items-center" style={{ gap: 8, marginTop: 10 }}>
      {kept ? (
        <View className="flex-row items-center" style={{ gap: 6, minHeight: 36 }}>
          <Ionicons name="checkmark" size={18} color={p.accentText} />
          <Text style={{ fontFamily: MEDIUM, fontSize: 14, color: p.accentText }}>Saved</Text>
        </View>
      ) : (
        <>
          <MainButton label="Save" busy={busy} onPress={onSave} />
          <QuietButton label="Skip" onPress={onSkip} />
        </>
      )}
      {more ? (
        <Tap
          onPress={more}
          style={{ minHeight: 44, justifyContent: "center", marginLeft: "auto" }}
          accessibilityRole="button"
        >
          <Text style={{ fontFamily: MEDIUM, fontSize: 14, color: p.accentText }}>More</Text>
        </Tap>
      ) : null}
    </View>
  );
}
