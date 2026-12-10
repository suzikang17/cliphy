import type { AutoTagSuggestion, Summary } from "@cliphy/shared";
import {
  SuggestedTags,
  clipImage,
  TagSuggestions,
  formatTimeSaved,
  parseDurationToSeconds,
} from "@cliphy/shared";
import { Fragment, Suspense, lazy, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { Nav } from "../components/Nav";
import { TagLimitNotice } from "../components/TagLimitNotice";
import { YouTubePlayer, type YouTubePlayerHandle } from "../components/YouTubePlayer";
import type { DesignSection } from "../components/DesignPlayground";
import * as api from "../lib/api";

// Design mode is a separate layout component — code-split, loaded only when used.
const DesignPlayground = lazy(() =>
  import("../components/DesignPlayground").then((m) => ({ default: m.DesignPlayground })),
);

function extractTimestamp(text: string): { time: string; seconds: number; label: string } | null {
  const match = text.match(/^[[(\s]*(\d{1,2}:\d{2}(?::\d{2})?)[)\]\s]*[-–—:\s]*(.*)/);
  if (!match) return null;
  const time = match[1];
  const seconds = parseDurationToSeconds(time);
  if (seconds === null) return null;
  return { time, seconds, label: match[2].trim() || time };
}

export function SummaryPage() {
  const { id } = useParams<{ id: string }>();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tagLimitMessage, setTagLimitMessage] = useState<string | null>(null);
  const [upgradeLoading, setUpgradeLoading] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [autoTagResult, setAutoTagResult] = useState<AutoTagSuggestion | null>(null);
  const [autoTagLoading, setAutoTagLoading] = useState(false);
  const [showTagPicker, setShowTagPicker] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const [playerError, setPlayerError] = useState(false);
  const [currentSeconds, setCurrentSeconds] = useState(0);
  const playerRef = useRef<YouTubePlayerHandle>(null);
  const playerWrapRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<"plain" | "design">(() => {
    const saved =
      typeof localStorage !== "undefined" ? localStorage.getItem("summaryLayout") : null;
    return saved === "design" ? "design" : "plain";
  });
  useEffect(() => {
    try {
      localStorage.setItem("summaryLayout", layout);
    } catch {
      /* ignore */
    }
  }, [layout]);

  function handleSeek(seconds: number) {
    playerRef.current?.seekTo(seconds);
    playerWrapRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  const [notesEditing, setNotesEditing] = useState(false);
  const [notesDraft, setNotesDraft] = useState("");
  const [notesSaving, setNotesSaving] = useState(false);

  function startEditNotes() {
    setNotesDraft(summary?.userNotes ?? "");
    setNotesEditing(true);
  }

  async function saveNotes() {
    if (!id || !summary) return;
    setNotesSaving(true);
    try {
      const res = await api.updateSummaryNotes(id, notesDraft.trim());
      setSummary((prev) => (prev ? { ...prev, userNotes: res.summary.userNotes } : prev));
      setNotesEditing(false);
    } catch {
      // keep the editor open so the draft isn't lost
    } finally {
      setNotesSaving(false);
    }
  }

  useEffect(() => {
    if (!id) return;
    Promise.all([api.getSummary(id), api.getAllTags().catch(() => ({ tags: [] as string[] }))])
      .then(([res, tagsRes]) => {
        setSummary(res.summary);
        setAllTags(tagsRes.tags);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load"))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    if (!showTagPicker) return;
    const onClick = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setShowTagPicker(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [showTagPicker]);

  async function handleTagsChange(newTags: string[]) {
    if (!summary || !id) return;
    const rollback = summary.tags;
    setSummary((prev) => (prev ? { ...prev, tags: newTags } : prev));
    try {
      const res = await api.updateSummaryTags(id, newTags);
      setSummary((prev) =>
        prev ? { ...prev, tags: res.tags, suggestedTags: res.suggestedTags } : prev,
      );
      const tagsRes = await api.getAllTags().catch(() => null);
      if (tagsRes) setAllTags(tagsRes.tags);
    } catch (err) {
      if (api.isTagLimitError(err)) setTagLimitMessage(err.message);
      setSummary((prev) => (prev ? { ...prev, tags: rollback } : prev));
    }
  }

  async function handleUpgrade() {
    setUpgradeLoading(true);
    try {
      const { url } = await api.createCheckout();
      window.location.href = url;
    } catch {
      setUpgradeLoading(false);
    }
  }

  async function handleAcceptSuggestedTag(tag: string) {
    if (!summary) return;
    const rollbackSuggested = summary.suggestedTags ?? [];
    setSummary((prev) =>
      prev ? { ...prev, suggestedTags: (prev.suggestedTags ?? []).filter((t) => t !== tag) } : prev,
    );
    // handleTagsChange applies the tag optimistically and rolls tags back on failure
    // (incl. 403 TAG_LIMIT); restore the suggestion too if the save didn't stick.
    await handleTagsChange(summary.tags.includes(tag) ? summary.tags : [...summary.tags, tag]);
    setSummary((prev) =>
      prev && !prev.tags.includes(tag) ? { ...prev, suggestedTags: rollbackSuggested } : prev,
    );
  }

  async function handleDismissSuggestedTag(tag: string) {
    if (!summary || !id) return;
    const rollback = summary.suggestedTags ?? [];
    setSummary((prev) =>
      prev ? { ...prev, suggestedTags: (prev.suggestedTags ?? []).filter((t) => t !== tag) } : prev,
    );
    try {
      const res = await api.dismissSuggestedTag(id, tag);
      setSummary((prev) => (prev ? { ...prev, suggestedTags: res.suggestedTags } : prev));
    } catch {
      setSummary((prev) => (prev ? { ...prev, suggestedTags: rollback } : prev));
    }
  }

  async function handleRetry() {
    if (!id) return;
    setRetrying(true);
    try {
      await api.retryQueueItem(id);
      setSummary((prev) => (prev ? { ...prev, status: "pending", summaryJson: undefined } : prev));
      const interval = setInterval(async () => {
        try {
          const res = await api.getSummary(id);
          setSummary(res.summary);
          if (res.summary.status === "completed" || res.summary.status === "failed") {
            clearInterval(interval);
            setRetrying(false);
          }
        } catch {
          clearInterval(interval);
          setRetrying(false);
        }
      }, 3000);
    } catch {
      setRetrying(false);
    }
  }

  async function handleAutoTag() {
    if (!id) return;
    setAutoTagLoading(true);
    try {
      const result = await api.autoTagSummary(id);
      setAutoTagResult(result);
    } catch (err) {
      console.error("Auto-tag failed:", err);
    } finally {
      setAutoTagLoading(false);
    }
  }

  function handleAutoTagApplyOne(tag: string) {
    if (!summary) return;
    handleTagsChange([...summary.tags, tag]);
    setAutoTagResult((prev) => {
      if (!prev) return null;
      const remaining = {
        existing: prev.existing.filter((t) => t !== tag),
        new: prev.new.filter((t) => t !== tag),
      };
      return remaining.existing.length === 0 && remaining.new.length === 0 ? null : remaining;
    });
  }

  function handleAutoTagApplyAll(tags: string[]) {
    if (!summary) return;
    handleTagsChange([...summary.tags, ...tags]);
    setAutoTagResult(null);
  }

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto px-6">
        <Nav />
        <div className="flex justify-center py-16">
          <div className="w-8 h-8 border-3 border-neon-500 border-t-transparent rounded-full animate-spin" />
        </div>
      </div>
    );
  }

  if (error || !summary) {
    return (
      <div className="max-w-3xl mx-auto px-6">
        <Nav />
        <div className="text-center py-16">
          <p className="text-sm text-red-600 dark:text-red-400">{error || "Summary not found"}</p>
          <Link
            to="/dashboard"
            className="inline-block mt-4 text-sm font-semibold text-neon-600 hover:underline"
          >
            &larr; Back to dashboard
          </Link>
        </div>
      </div>
    );
  }

  const json = summary.summaryJson;
  const ctx =
    json?.contextSection ??
    (json?.actionItems?.length
      ? { title: "Action Items", icon: "→", items: json.actionItems, groups: undefined }
      : null);

  // Which chapter is currently playing: the last one whose start time has passed.
  let activeChapterSeconds: number | null = null;
  if (json) {
    for (const ts of json.timestamps) {
      const p = extractTimestamp(ts);
      if (p && p.seconds <= currentSeconds + 0.5) activeChapterSeconds = p.seconds;
    }
  }

  // ── Reusable section fragments — arranged differently per layout ──────────

  const sourceUrl =
    summary.sourceUrl ||
    (summary.videoId ? `https://youtube.com/watch?v=${summary.videoId}` : undefined);
  const isVideo = summary.sourceType === "youtube" && !!summary.videoId;
  const playerEl = !isVideo ? (
    <section>
      {clipImage(summary) && (
        <img
          src={clipImage(summary)!}
          alt=""
          className="mb-4 max-h-96 w-full rounded-xl object-contain"
        />
      )}
      {summary.content && <p className="whitespace-pre-wrap leading-relaxed">{summary.content}</p>}
    </section>
  ) : playerError ? (
    <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="block no-underline">
      <img
        src={`https://i.ytimg.com/vi/${summary.videoId}/hqdefault.jpg`}
        alt=""
        className="w-full aspect-video rounded-xl border-2 border-(--color-border-hard) shadow-brutal-sm object-cover"
      />
      <span className="block text-xs text-(--color-text-muted) mt-1.5">
        Embedding is disabled for this video — open on YouTube ↗
      </span>
    </a>
  ) : (
    <div
      ref={playerWrapRef}
      className="scroll-mt-4 rounded-xl overflow-hidden border-2 border-(--color-border-hard) shadow-brutal-sm bg-black"
    >
      <YouTubePlayer
        ref={playerRef}
        videoId={summary.videoId!}
        onTimeUpdate={setCurrentSeconds}
        onError={() => setPlayerError(true)}
      />
    </div>
  );

  const metaEl = (
    <div className="min-w-0">
      {/* Title, then channel · duration on the next line */}
      <a
        href={sourceUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="no-underline text-(--color-text)"
      >
        <h1 className="text-lg font-bold leading-snug m-0 hover:text-neon-600 transition-colors">
          {summary.videoTitle || summary.sourceUrl || summary.videoId}
        </h1>
      </a>
      <div className="flex items-center gap-2 text-sm text-(--color-text-muted) mt-1">
        {summary.videoChannel && <span>{summary.videoChannel}</span>}
        {summary.videoDurationSeconds != null && summary.videoDurationSeconds > 0 && (
          <>
            <span>&middot;</span>
            <span>{formatTimeSaved(summary.videoDurationSeconds)}</span>
          </>
        )}
      </div>

      {/* Row 2: tags + editing */}
      <div className="flex flex-wrap items-center gap-1.5 mt-2">
        {summary.tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-(--color-surface-raised) text-(--color-text-secondary) border-2 border-(--color-border-soft)"
          >
            {tag}
            <button
              onClick={() => handleTagsChange(summary.tags.filter((t) => t !== tag))}
              className="bg-transparent border-0 p-0 cursor-pointer text-neon-500 hover:text-red-500 transition-colors leading-none"
              title={`Remove "${tag}"`}
            >
              &times;
            </button>
          </span>
        ))}
        <div className="relative" ref={pickerRef}>
          <button
            onClick={() => setShowTagPicker((v) => !v)}
            className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-(--color-surface-raised) text-(--color-text-secondary) border-2 border-(--color-border-soft) hover:border-neon-300 hover:text-neon-600 cursor-pointer transition-colors"
          >
            + tag
          </button>
          {showTagPicker && (
            <div className="absolute top-full left-0 mt-1 z-50 bg-(--color-surface) border-2 border-(--color-border-hard) rounded-lg shadow-brutal-sm py-1 min-w-[140px]">
              {allTags.filter((t) => !summary.tags.includes(t)).length > 0 ? (
                allTags
                  .filter((t) => !summary.tags.includes(t))
                  .map((t) => (
                    <button
                      key={t}
                      onClick={() => {
                        handleTagsChange([...summary.tags, t]);
                        setShowTagPicker(false);
                      }}
                      className="w-full text-left text-xs font-bold px-3 py-1.5 bg-transparent border-0 cursor-pointer text-(--color-text-secondary) hover:bg-neon-100 hover:text-neon-600 dark:hover:bg-neon-900/30 dark:hover:text-neon-300 transition-colors"
                    >
                      {t}
                    </button>
                  ))
              ) : (
                <span className="block text-xs text-(--color-text-faint) px-3 py-1.5">
                  No more tags
                </span>
              )}
            </div>
          )}
        </div>

        {!autoTagResult && json && (
          <button
            onClick={handleAutoTag}
            disabled={autoTagLoading}
            className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-neon-100 dark:bg-neon-900/30 text-neon-700 dark:text-neon-400 border-2 border-neon-300 dark:border-neon-700 hover:bg-neon-200 dark:hover:bg-neon-900/50 cursor-pointer transition-colors disabled:opacity-50"
          >
            {autoTagLoading ? "..." : "✨ Auto-tag"}
          </button>
        )}
      </div>

      <SuggestedTags
        tags={summary.suggestedTags ?? []}
        onAccept={(tag) => handleAcceptSuggestedTag(tag).catch(() => {})}
        onDismiss={(tag) => handleDismissSuggestedTag(tag).catch(() => {})}
        className="mt-2"
      />

      {tagLimitMessage && (
        <div className="mt-2">
          <TagLimitNotice
            message={tagLimitMessage}
            onUpgrade={handleUpgrade}
            upgradeLoading={upgradeLoading}
            onDismiss={() => setTagLimitMessage(null)}
          />
        </div>
      )}

      {autoTagResult && (
        <div className="mt-2">
          <TagSuggestions
            existing={autoTagResult.existing}
            new={autoTagResult.new}
            currentTags={summary.tags}
            onApplyOne={handleAutoTagApplyOne}
            onApply={handleAutoTagApplyAll}
            onDismiss={() => setAutoTagResult(null)}
          />
        </div>
      )}
    </div>
  );

  const statusEl = !json ? (
    summary.status === "pending" || summary.status === "processing" ? (
      <div className="flex flex-col items-center justify-center py-16 gap-3">
        <div className="w-8 h-8 border-3 border-neon-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm text-(--color-text-muted)">
          {summary.status === "pending" ? "Queued..." : "Generating summary..."}
        </p>
      </div>
    ) : summary.status === "failed" ? (
      <div className="flex flex-col items-center justify-center py-16 gap-3">
        <p className="text-sm text-red-600 dark:text-red-400">Summary generation failed.</p>
        <button
          onClick={handleRetry}
          disabled={retrying}
          className="text-sm font-bold px-4 py-2 border-2 border-(--color-border-hard) rounded-lg shadow-brutal-sm hover:shadow-brutal-pressed press-down cursor-pointer disabled:opacity-50 transition-all"
        >
          {retrying ? "Retrying..." : "Retry"}
        </button>
      </div>
    ) : (
      <p className="text-(--color-text-muted)">No summary data available.</p>
    )
  ) : null;

  const truncatedEl = json?.truncated ? (
    <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 rounded-xl px-4 py-3 text-sm text-amber-700 dark:text-amber-400">
      This summary is based on a partial transcript. The video was too long to process in full.
    </div>
  ) : null;

  const tldrEl = json ? (
    <section className="bg-(--color-surface-raised) rounded-xl p-5">
      <h2 className="text-xs font-bold uppercase tracking-wide text-neon-600 mb-2">TL;DR</h2>
      <p className="text-base text-(--color-text-body) leading-relaxed m-0 italic">
        {json.summary}
      </p>
    </section>
  ) : null;

  const highlightsEl =
    json && json.keyPoints.length > 0 ? (
      <section className="bg-(--color-surface-raised) rounded-xl p-5">
        <h2 className="text-xs font-bold uppercase tracking-wide text-neon-600 mb-2">Highlights</h2>
        <ul className="list-none p-0 m-0 space-y-2">
          {json.keyPoints.map((point, i) => (
            <li key={i} className="flex gap-2 text-sm text-(--color-text-body)">
              <span className="text-neon-500 font-bold shrink-0">•</span>
              <span>{point}</span>
            </li>
          ))}
        </ul>
      </section>
    ) : null;

  const jumpToEl =
    json && json.timestamps.length > 0 ? (
      <section className="bg-(--color-surface-raised) rounded-xl px-3 py-4">
        <h2 className="text-xs font-bold uppercase tracking-wide text-neon-600 mb-2 px-1">
          Jump To
        </h2>
        {/* auto-width timestamp column: right-aligned (keeps the colons lined up)
            but only as wide as the longest timestamp — no wasted indent */}
        <div className="grid grid-cols-[auto_1fr] gap-y-0.5 text-sm">
          {json.timestamps.map((ts, i) => {
            const parsed = extractTimestamp(ts);
            if (!parsed) {
              return (
                <div key={i} className="col-span-2 text-(--color-text-body) px-1 py-1">
                  {ts}
                </div>
              );
            }
            const isActive = parsed.seconds === activeChapterSeconds;
            const rowBg = isActive ? "bg-neon-100 dark:bg-neon-900/30" : "";
            const timeCls = `text-right font-mono text-xs font-bold py-1 pl-1 pr-2 rounded-l-md ${rowBg}`;
            const labelCls = `text-left py-1 pr-1 rounded-r-md ${rowBg}`;
            // No player to drive → fall back to opening YouTube at the timestamp.
            if (playerError) {
              return (
                <Fragment key={i}>
                  <a
                    href={`https://youtube.com/watch?v=${summary.videoId}&t=${parsed.seconds}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${timeCls} no-underline text-neon-600 hover:text-neon-800 transition-colors`}
                  >
                    {parsed.time}
                  </a>
                  <span className={`${labelCls} text-(--color-text-body)`}>{parsed.label}</span>
                </Fragment>
              );
            }
            return (
              <Fragment key={i}>
                <button
                  onClick={() => handleSeek(parsed.seconds)}
                  className={`${timeCls} bg-transparent border-0 cursor-pointer transition-colors ${
                    isActive
                      ? "text-neon-700 dark:text-neon-300"
                      : "text-neon-600 hover:text-neon-800"
                  } ${rowBg}`}
                >
                  {parsed.time}
                </button>
                <button
                  onClick={() => handleSeek(parsed.seconds)}
                  className={`${labelCls} border-0 cursor-pointer transition-colors ${
                    isActive
                      ? "text-(--color-text) font-semibold"
                      : "text-(--color-text-body) hover:text-neon-700"
                  }`}
                >
                  {parsed.label}
                </button>
              </Fragment>
            );
          })}
        </div>
      </section>
    ) : null;

  const contextEl = ctx ? (
    <section className="bg-(--color-surface-raised) rounded-xl p-5">
      <h2 className="text-xs font-bold uppercase tracking-wide text-neon-600 mb-2">{ctx.title}</h2>
      {ctx.groups?.length ? (
        <div className="space-y-4">
          {ctx.groups.map((group, gi) => (
            <div key={gi}>
              <h3 className="text-xs font-semibold text-(--color-text-secondary) uppercase tracking-wide mb-1">
                {group.label}
              </h3>
              <ul className="list-none p-0 m-0 space-y-1.5">
                {group.items.map((item, i) => (
                  <li key={i} className="flex gap-2 text-sm text-(--color-text-body)">
                    <span className="text-neon-500 font-bold shrink-0">•</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <ul className="list-none p-0 m-0 space-y-1.5">
          {ctx.items.map((item, i) => (
            <li key={i} className="flex gap-2 text-sm text-(--color-text-body)">
              <span className="text-neon-500 font-bold shrink-0">•</span>
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  ) : null;

  const notesEl = (
    <section className="bg-(--color-surface-raised) rounded-xl p-5">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-xs font-bold uppercase tracking-wide text-neon-600">My Notes</h2>
        {!notesEditing && (
          <button
            onClick={startEditNotes}
            className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-(--color-surface-raised) text-(--color-text-secondary) border-2 border-(--color-border-soft) hover:border-neon-300 hover:text-neon-600 cursor-pointer transition-colors"
          >
            {summary.userNotes ? "Edit" : "+ Add note"}
          </button>
        )}
      </div>

      {notesEditing ? (
        <div>
          <textarea
            value={notesDraft}
            onChange={(e) => setNotesDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setNotesEditing(false);
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") saveNotes();
            }}
            rows={6}
            autoFocus
            placeholder="Add your own notes, takeaways, or reminders…"
            className="w-full resize-y rounded-lg border-2 border-(--color-border-hard) bg-(--color-surface) px-3 py-2 text-sm text-(--color-text-body) leading-relaxed focus:outline-none focus:border-neon-400"
          />
          <div className="flex items-center gap-2 mt-2">
            <button
              onClick={saveNotes}
              disabled={notesSaving}
              className="text-sm font-bold px-4 py-1.5 border-2 border-(--color-border-hard) rounded-lg shadow-brutal-sm hover:shadow-brutal-pressed press-down cursor-pointer disabled:opacity-50 transition-all"
            >
              {notesSaving ? "Saving..." : "Save"}
            </button>
            <button
              onClick={() => setNotesEditing(false)}
              disabled={notesSaving}
              className="text-sm font-semibold px-3 py-1.5 text-(--color-text-muted) hover:text-(--color-text) bg-transparent border-0 cursor-pointer disabled:opacity-50 transition-colors"
            >
              Cancel
            </button>
            <span className="ml-auto text-xs text-(--color-text-faint)">⌘↵ to save</span>
          </div>
        </div>
      ) : summary.userNotes ? (
        <p className="whitespace-pre-wrap text-sm text-(--color-text-body) leading-relaxed m-0">
          {summary.userNotes}
        </p>
      ) : (
        <p className="text-sm text-(--color-text-faint) italic m-0">
          No notes yet — add your own takeaways.
        </p>
      )}
    </section>
  );

  const layoutToggle = (
    <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg border-2 border-(--color-border-soft) bg-(--color-surface-raised)">
      {(["plain", "design"] as const).map((mode) => (
        <button
          key={mode}
          onClick={() => setLayout(mode)}
          className={`text-xs font-bold px-3 py-1 rounded-md cursor-pointer transition-colors ${
            layout === mode
              ? "bg-neon-500 text-white"
              : "bg-transparent text-(--color-text-secondary) hover:text-neon-600"
          }`}
        >
          {mode === "plain" ? "Standard" : "Design"}
        </button>
      ))}
    </div>
  );

  const designSections: DesignSection[] = (
    [
      { id: "player", label: "Video", node: playerEl, sticky: true },
      { id: "meta", label: "Details", node: metaEl },
      jumpToEl ? { id: "jumpTo", label: "Jump To", node: jumpToEl } : null,
      tldrEl ? { id: "tldr", label: "TL;DR", node: tldrEl } : null,
      highlightsEl ? { id: "highlights", label: "Highlights", node: highlightsEl } : null,
      contextEl ? { id: "context", label: ctx?.title ?? "Context", node: contextEl } : null,
      { id: "notes", label: "My Notes", node: notesEl },
    ] as (DesignSection | null)[]
  ).filter((s): s is DesignSection => s !== null);

  return layout === "design" ? (
    // Design: full-height 3-column layout — the nav lives in the center column
    <Suspense
      fallback={
        <div className="flex justify-center py-16">
          <div className="w-8 h-8 border-3 border-neon-500 border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <DesignPlayground sections={designSections} nav={<Nav right={layoutToggle} />} />
    </Suspense>
  ) : (
    <>
      {/* Nav centered exactly like the dashboard */}
      <div className="max-w-3xl mx-auto px-6">
        <Nav right={layoutToggle} />
      </div>

      <div className="px-4 pb-12">
        {/* Standard: left pane (TL;DR + timestamps) + main pane (sticky video + content) */}
        <div className="flex flex-col lg:flex-row gap-6 lg:h-[calc(100vh-11rem)]">
          {/* left pane: TL;DR + timestamps, scrolls on its own */}
          <aside className="lg:w-1/3 lg:shrink-0 lg:overflow-y-auto lg:pr-1 space-y-5">
            {tldrEl}
            {jumpToEl}
          </aside>
          {/* main pane: scrolls on its own, video pinned to its top */}
          <div className="flex-1 min-w-0 lg:overflow-y-auto lg:pr-1">
            <div className="sticky top-0 z-10 bg-(--color-surface) pb-3">{playerEl}</div>
            <div className="space-y-5">
              {metaEl}
              {statusEl}
              {truncatedEl}
              {highlightsEl}
              {contextEl}
              {notesEl}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
