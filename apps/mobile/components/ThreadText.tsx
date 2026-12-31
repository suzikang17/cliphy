import { Text, View } from "react-native";
import { readThreadText } from "@cliphy/shared";
import { BOLD, FONT, usePalette } from "./mapsUi";

/** Replies step in this far, and no further than the fourth. */
const STEP = 12;
const DEEPEST = 4;

/** A Reddit thread: the post, then its comments, replies stepped in beside a thin line. */
export function ThreadText({ content }: { content: string }) {
  const p = usePalette();
  const { text, comments } = readThreadText(content);
  return (
    <View>
      {text ? (
        <Text
          selectable
          style={{
            fontFamily: FONT,
            fontSize: 16,
            lineHeight: 24,
            color: p.body,
            marginBottom: 12,
          }}
        >
          {text}
        </Text>
      ) : null}
      {comments.map((c, i) => (
        <View
          key={i}
          style={{
            marginLeft: Math.min(c.depth, DEEPEST) * STEP,
            marginTop: c.depth ? 0 : 8,
            paddingVertical: 6,
            ...(c.depth ? { paddingLeft: 12, borderLeftWidth: 1, borderLeftColor: p.control } : {}),
          }}
        >
          <Text style={{ fontSize: 13, lineHeight: 18, color: p.muted }}>
            <Text style={{ fontFamily: BOLD }}>{c.author}</Text>
            <Text style={{ fontFamily: FONT }}>
              {` · ${c.score} ${Math.abs(c.score) === 1 ? "point" : "points"}`}
            </Text>
          </Text>
          <Text
            selectable
            style={{ fontFamily: FONT, fontSize: 14, lineHeight: 21, color: p.body, marginTop: 2 }}
          >
            {c.text}
          </Text>
        </View>
      ))}
    </View>
  );
}
