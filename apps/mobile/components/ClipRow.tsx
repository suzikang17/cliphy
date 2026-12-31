import type { ComponentProps, ReactNode } from "react";
import { Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import type { LibraryTopic, SourceType, Summary } from "@cliphy/shared";
import { isReddit, neon } from "@cliphy/shared";
import { rowPicture } from "../lib/home";
import { clipSource, isWorking } from "../lib/inbox";
import { clipTitle } from "../lib/topics";
import { BOLD, FONT, MEDIUM, Tap, usePalette } from "./mapsUi";
import { THUMB, Thumb } from "./Thumb";

const ICON: Record<SourceType, { name: ComponentProps<typeof Ionicons>["name"]; label: string }> = {
  youtube: { name: "logo-youtube", label: "YouTube" },
  tweet: { name: "logo-x", label: "X" },
  web: { name: "document-text-outline", label: "Article" },
  podcast: { name: "mic-outline", label: "Podcast" },
  image: { name: "image-outline", label: "Image" },
  note: { name: "create-outline", label: "Note" },
  voice: { name: "mic-circle-outline", label: "Voice note" },
};

const REDDIT = { name: "logo-reddit", label: "Reddit" } as const;

/** Where a clip is from, as its logo. */
export function SourceIcon({
  source,
  reddit,
  size = 16,
  color,
}: {
  source: SourceType;
  /** A web clip that is a Reddit thread. */
  reddit?: boolean;
  size?: number;
  color?: string;
}) {
  const p = usePalette();
  const { name, label } = reddit ? REDDIT : ICON[source];
  const own = reddit
    ? "#ff4500"
    : source === "youtube"
      ? "#ff0000"
      : source === "tweet"
        ? p.text
        : p.muted;
  return (
    <Ionicons
      name={name}
      size={source === "tweet" ? size - 2 : size}
      color={color ?? own}
      accessibilityLabel={label}
    />
  );
}

/** One clip in a list: picture, title, where it is from, and a dot while it is unread. */
export function ClipRow({
  clip,
  onOpen,
  onLongPress,
  note,
}: {
  clip: Summary;
  /** Why it is worth opening, under it. */
  note?: string;
  onOpen?: () => void;
  onLongPress?: (id: string) => void;
}) {
  const p = usePalette();
  const router = useRouter();
  const picture = rowPicture(clip);
  const title = clipTitle(clip);
  const reddit = isReddit(clip);
  const from = clipSource(clip) || ICON[clip.sourceType].label;
  const state = isWorking(clip) ? "Working…" : clip.status === "failed" ? "Error" : null;
  return (
    <Tap
      onPress={() => {
        onOpen?.();
        router.push(`/summary/${clip.id}`);
      }}
      onLongPress={onLongPress ? () => onLongPress(clip.id) : undefined}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 8,
        minHeight: 60,
      }}
      accessibilityRole="button"
      accessibilityLabel={[title, from, state, note, clip.readAt ? null : "unread"]
        .filter(Boolean)
        .join(", ")}
    >
      {picture ? (
        <Thumb uri={picture} />
      ) : (
        <View
          style={{
            ...THUMB,
            backgroundColor: reddit ? "#ff45001f" : p.lilac,
            alignItems: "center",
            justifyContent: "center",
          }}
          aria-hidden
        >
          <SourceIcon
            source={clip.sourceType}
            reddit={reddit}
            size={reddit ? 28 : 22}
            color={reddit ? undefined : p.lilacLabel}
          />
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          numberOfLines={2}
          style={{ fontFamily: MEDIUM, fontSize: 15, lineHeight: 20, color: p.text }}
        >
          {title}
        </Text>
        <View className="flex-row items-center" style={{ gap: 6, marginTop: 1 }}>
          <SourceIcon source={clip.sourceType} reddit={reddit} />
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
            {[from, state].filter(Boolean).join(" · ")}
          </Text>
        </View>
        {note ? (
          <Text
            style={{ fontFamily: FONT, fontSize: 14, lineHeight: 20, color: p.soft, marginTop: 2 }}
          >
            {note}
          </Text>
        ) : null}
      </View>
      {clip.readAt ? null : (
        <View
          style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: neon[600] }}
          aria-hidden
        />
      )}
    </Tap>
  );
}

/** A section's name, with where to see all of it. */
export function Heading({
  children,
  link,
  onLink,
}: {
  children: ReactNode;
  link?: string;
  onLink?: () => void;
}) {
  const p = usePalette();
  return (
    <View className="flex-row items-center" style={{ minHeight: 44 }}>
      <Text
        style={{ flex: 1, fontFamily: BOLD, fontSize: 16, color: p.text }}
        accessibilityRole="header"
      >
        {children}
      </Text>
      {link ? (
        <Tap
          onPress={onLink}
          style={{ minHeight: 44, justifyContent: "center" }}
          accessibilityRole="link"
        >
          <Text style={{ fontFamily: BOLD, fontSize: 14, color: p.accentText }}>{link}</Text>
        </Tap>
      ) : null}
    </View>
  );
}

/** A round lilac chip: a filter, or a topic with its count. */
export function Chip({
  children,
  label,
  selected,
  small,
  onPress,
}: {
  children: ReactNode;
  label: string;
  selected?: boolean;
  /** A topic: smaller to look at, as easy to tap. */
  small?: boolean;
  onPress: () => void;
}) {
  const p = usePalette();
  return (
    <Tap
      onPress={onPress}
      hitSlop={small ? 6 : undefined}
      style={{
        height: small ? 32 : 44,
        paddingHorizontal: small ? 12 : 16,
        borderRadius: 22,
        flexDirection: "row",
        alignItems: "center",
        gap: small ? 6 : 8,
        backgroundColor: selected ? neon[600] : p.lilac,
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected == null ? undefined : { selected }}
    >
      {children}
    </Tap>
  );
}

export function TopicChips({ topics }: { topics: LibraryTopic[] }) {
  const p = usePalette();
  const router = useRouter();
  return (
    <View className="flex-row flex-wrap" style={{ gap: 8 }}>
      {topics.map((t) => (
        <Chip
          small
          key={t.key}
          label={`${t.title}, ${t.clipCount} ${t.clipCount === 1 ? "clip" : "clips"}`}
          onPress={() => router.push(`/topics/${encodeURIComponent(t.key)}` as never)}
        >
          <Text
            numberOfLines={1}
            style={{ flexShrink: 1, fontFamily: MEDIUM, fontSize: 13, color: p.lilacLabel }}
          >
            {t.title}
          </Text>
          <Text style={{ fontFamily: FONT, fontSize: 13, color: p.lilacLabel }}>{t.clipCount}</Text>
        </Chip>
      ))}
    </View>
  );
}
