import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import {
  clipImage,
  feedColumns,
  sourceGlyph,
  splitColumns,
  tweetImages,
  type ImageClipMetadata,
  type Summary,
  type TweetClipMetadata,
  type WebClipMetadata,
} from "@cliphy/shared";

// The Library as the phone shows it: a masonry grid of cards, one look per
// kind of clip (apps/mobile/components/*Card.tsx). More columns as the
// window widens, by the same rule as the phone and the Mac app.

const CARD =
  "block w-full text-left bg-(--color-surface-secondary) border-2 border-(--color-border-hard) rounded-lg p-3 shadow-brutal-sm cursor-pointer hover:shadow-brutal-pressed press-down transition-all";
const PICTURE =
  "block w-full object-cover rounded-md border-2 border-(--color-border-hard) bg-(--color-surface-raised)";
const MUTED = "text-xs text-(--color-text-muted)";

/** How long a recording runs, as a clock shows it: "1:05". */
function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The kind of note, under its card: 🎙️ and its length, or 📝. */
export function noteBadge(sourceType: string, seconds?: unknown): string {
  if (sourceType !== "voice") return "📝";
  return typeof seconds === "number" ? `🎙️ ${clock(seconds)}` : "🎙️";
}

export function LibraryGrid({ clips }: { clips: Summary[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const columns = splitColumns(clips, feedColumns(width || window.innerWidth));
  return (
    <div ref={ref} className="flex gap-3 items-start">
      {columns.map((column, i) => (
        <div key={i} className="flex-1 min-w-0 flex flex-col gap-3">
          {column.map((clip) => (
            <GridCard key={clip.id} clip={clip} />
          ))}
        </div>
      ))}
    </div>
  );
}

function Tags({ tags, max }: { tags?: string[]; max: number }) {
  if (!tags?.length) return null;
  return (
    <div className="flex flex-wrap gap-1 mt-2">
      {tags.slice(0, max).map((tag) => (
        <span
          key={tag}
          className="text-[11px] px-2 py-0.5 rounded-md bg-neon-100 dark:bg-neon-900 text-neon-700 dark:text-neon-200"
        >
          {tag}
        </span>
      ))}
    </div>
  );
}

/** A picture that falls back to the next candidate, then to nothing, when one fails to load. */
function Picture({
  urls,
  ratio,
  className = "",
}: {
  urls: (string | undefined)[];
  ratio: number;
  className?: string;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const url = urls.find((u): u is string => !!u && !failed.includes(u));
  if (!url) return null;
  return (
    <img
      src={url}
      alt=""
      loading="lazy"
      style={{ aspectRatio: ratio }}
      className={`${PICTURE} ${className}`}
      onError={() => setFailed((f) => [...f, url])}
    />
  );
}

function GridCard({ clip }: { clip: Summary }) {
  const navigate = useNavigate();
  const ready = clip.status === "completed";
  const open = () => {
    const web = clip.sourceMetadata as Partial<WebClipMetadata> | undefined;
    // A saved page that isn't an article opens the page itself, as on the phone.
    if (clip.sourceType === "web" && web?.kind !== "article" && clip.sourceUrl) {
      window.open(clip.sourceUrl, "_blank", "noopener,noreferrer");
    } else if (ready || clip.sourceType !== "youtube") {
      navigate(`/summary/${clip.id}`);
    }
  };
  const card = (children: ReactNode, label: string) => (
    <button
      type="button"
      onClick={open}
      aria-label={label}
      className={`${CARD} ${!ready && clip.sourceType === "youtube" ? "opacity-60" : ""}`}
    >
      {children}
    </button>
  );

  if (clip.sourceType === "image") {
    const meta = (clip.sourceMetadata ?? {}) as Partial<ImageClipMetadata>;
    const processing = clip.status === "pending" || clip.status === "processing";
    return card(
      <>
        <Picture urls={[clip.heroImageUrl]} ratio={3 / 4} className="mb-2" />
        {meta.tweet ? <p className={`${MUTED} m-0 mb-1`}>🐦 @{meta.tweet.handle}</p> : null}
        <p className="text-sm text-(--color-text) m-0 line-clamp-3">
          {processing ? "Processing…" : (clip.excerpt ?? clip.content ?? "Image")}
        </p>
      </>,
      "Image clip",
    );
  }

  if (clip.sourceType === "tweet") {
    const meta = (clip.sourceMetadata ?? {}) as Partial<TweetClipMetadata>;
    const author = meta.handle || clip.author;
    const label = author ? `@${author}` : clip.videoTitle || "Saved post";
    const thread = meta.threadTweetIds?.length ?? 1;
    return card(
      <>
        <div className="flex items-center gap-2 mb-1">
          {meta.avatarUrl ? (
            <img
              src={meta.avatarUrl}
              alt=""
              className="w-8 h-8 rounded-full border border-(--color-border-hard)"
            />
          ) : null}
          <span className="text-sm font-bold text-(--color-text) truncate">{label}</span>
          {thread > 1 ? <span className={MUTED}>🧵 {thread}</span> : null}
        </div>
        <p className="text-sm text-(--color-text) m-0 line-clamp-5 whitespace-pre-line">
          {clip.content}
        </p>
        <Picture urls={tweetImages(clip)} ratio={4 / 3} className="mt-2" />
      </>,
      label,
    );
  }

  if (clip.sourceType === "web") {
    const meta = (clip.sourceMetadata ?? {}) as Partial<WebClipMetadata>;
    return card(
      <>
        <Picture urls={[clip.heroImageUrl]} ratio={16 / 10} className="mb-2" />
        <p className="text-base font-bold text-(--color-text) m-0 line-clamp-2">
          {clip.videoTitle ?? clip.sourceUrl}
        </p>
        <p className={`${MUTED} m-0 mt-0.5 truncate`}>
          {sourceGlyph(clip.sourceType)} {meta.siteName ?? "Link"}
          {meta.readingTimeMin ? ` · ${meta.readingTimeMin} min read` : ""}
        </p>
        {clip.excerpt ? (
          <p className="text-sm text-(--color-text-secondary) m-0 mt-1 line-clamp-2">
            {clip.excerpt}
          </p>
        ) : null}
      </>,
      clip.videoTitle ?? clip.sourceUrl ?? "Web clip",
    );
  }

  if (clip.sourceType === "note" || clip.sourceType === "voice") {
    const voice = clip.sourceType === "voice";
    const seconds = clip.sourceMetadata?.seconds;
    const body = clip.summaryJson?.summary || clip.content?.trim();
    const titled = clip.videoTitle && clip.videoTitle !== "Voice note";
    const pending = voice && clip.status !== "completed" && !body;
    return (
      <div>
        {card(
          <>
            {titled ? (
              <p className="text-[15px] font-bold text-(--color-text) m-0 line-clamp-2">
                {clip.videoTitle}
              </p>
            ) : null}
            {pending ? (
              <p className={`text-sm text-(--color-text-muted) m-0 ${titled ? "mt-1" : ""}`}>
                Transcribing
              </p>
            ) : body ? (
              <p
                className={`text-sm text-(--color-text-secondary) m-0 line-clamp-3 ${titled ? "mt-1" : ""}`}
              >
                {body}
              </p>
            ) : null}
            <Tags tags={clip.tags} max={3} />
          </>,
          `${voice ? "Voice note" : "Note"}${titled ? `: ${clip.videoTitle}` : ""}`,
        )}
        <p className={`${MUTED} m-0 mt-1.5 px-0.5`} aria-hidden>
          {noteBadge(clip.sourceType, seconds)}
        </p>
      </div>
    );
  }

  // YouTube, and anything else: its picture, where it's from, its title.
  return card(
    <>
      <Picture urls={[clipImage(clip) ?? undefined]} ratio={16 / 9} className="mb-2" />
      <p className={`${MUTED} m-0 mb-0.5`}>
        {sourceGlyph(clip.sourceType)} {clip.videoChannel || "YouTube"}
      </p>
      <p className="text-[15px] font-bold text-(--color-text) m-0 line-clamp-3">
        {clip.videoTitle || clip.sourceUrl || `Video ${clip.videoId}`}
      </p>
      <Tags tags={clip.tags} max={2} />
    </>,
    clip.videoTitle || clip.videoId || "Clip",
  );
}
