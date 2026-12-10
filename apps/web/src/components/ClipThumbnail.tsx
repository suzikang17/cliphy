import { useState } from "react";
import { clipImage, tweetImages, type Summary } from "@cliphy/shared";
export function ClipThumbnail({ clip, className }: { clip: Summary; className?: string }) {
  const [failed, setFailed] = useState<string[]>([]);
  const candidates = clip.sourceType === "tweet" ? tweetImages(clip) : [clipImage(clip)];
  const image = candidates.find((url): url is string => !!url && !failed.includes(url));
  return image ? (
    <img
      src={image}
      alt=""
      loading="lazy"
      className={className}
      onError={() => setFailed((urls) => [...urls, image])}
    />
  ) : null;
}
