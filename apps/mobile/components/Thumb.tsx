import { useState } from "react";
import { Image, View, type ImageLoadEventData } from "react-native";
import { fillsFrame } from "../lib/home";
import { usePalette } from "./mapsUi";

const FILL = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;

/** Near a video's own shape, so most pictures fill it. */
export const THUMB = { width: 88, height: 50, borderRadius: 10 } as const;

/**
 * A small picture, whole: what it leaves of the frame is the same picture,
 * blurred. One that nearly fits fills the frame instead.
 */
export function Thumb({
  uri,
  frame = THUMB,
}: {
  uri: string;
  frame?: { width: number; height: number; borderRadius: number };
}) {
  const p = usePalette();
  const [fills, setFills] = useState(false);
  return (
    <View style={{ ...frame, overflow: "hidden", backgroundColor: p.track }} aria-hidden>
      {fills ? null : (
        <Image
          source={{ uri }}
          blurRadius={12}
          resizeMode="cover"
          style={{ ...FILL, opacity: 0.6 }}
          accessibilityIgnoresInvertColors
        />
      )}
      <Image
        source={{ uri }}
        resizeMode={fills ? "cover" : "contain"}
        onLoad={(e) => {
          const fit = (width: number, height: number) =>
            setFills(fillsFrame({ width, height }, frame));
          // Missing in a browser, which the Mac app is.
          const size = (e.nativeEvent as Partial<ImageLoadEventData>).source;
          if (size) fit(size.width, size.height);
          else Image.getSize(uri, fit, () => {});
        }}
        style={FILL}
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}
