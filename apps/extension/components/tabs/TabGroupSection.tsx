import { useEffect, useRef, useState } from "react";
import { Kbd } from "./Kbd";
import { labelFor } from "../../lib/tabs/shortcuts";
import type { GroupKey, TabGroup } from "../../lib/tabs/organize";
import type { OpenTab } from "../../lib/tabs/types";
import { normalizeKeywords } from "@cliphy/shared";
import { TabRow } from "./TabRow";
import { TabTile } from "./TabTile";
import { faviconUrl } from "../pins/TileStrip";
import { TAB_SORTS, type TabSort } from "../../lib/tabs/tabSort";
import type { ClosedGroupPage, Summary } from "@cliphy/shared";
import type { SaveStatus } from "../../lib/tabs/useTabOrganizer";
import { nestDuplicates, normalizeUrl } from "../../lib/tabs/dedupe";
import { dropZone, type DropZone } from "../../lib/tabs/merge";
import { getDraggedTab, TAB_DRAG_TYPE } from "../../lib/tabs/dragTab";

export const HINTS_MAX = 500;

interface TabGroupSectionProps {
  group: TabGroup;
  collapsed: boolean;
  onToggle: () => void;
  selectedTabId: number | null;
  moveTargets: GroupKey[];
  canStow: boolean;
  trackingSince: number | null;
  now: number;
  hints?: string;
  /** Saved keywords for a tag group, or Claude's suggestions for a proposed one. */
  keywords?: string[];
  onActivate: (tab: OpenTab) => void;
  onCloseTabs: (tabs: OpenTab[]) => void;
  onStowTabs: (tabs: OpenTab[]) => Promise<number>;
  onMove: (tab: OpenTab, key: GroupKey) => void;
  /** How this group orders its tabs. */
  sort?: TabSort;
  onSetSort?: (sort: TabSort) => void;
  /** Put `tab` before `before` in your order. */
  onReorderTab?: (tab: OpenTab, before: OpenTab) => void;
  onSaveHints: (tag: string, text: string, keywords?: string[]) => Promise<void>;
  onSaveAsTag: (name: string, rename?: string) => Promise<void>;
  /** Why a suggested group belongs together (from Claude). */
  reason?: string;
  onDismiss: (name: string) => void;
  /** Drag-and-drop reorder; undefined for groups that can't move (Probably done). */
  onReorder?: (from: GroupKey, target: GroupKey, position: "before" | "after") => void;
  onNudge?: (key: GroupKey, dir: -1 | 1) => void;
  /** Locally computed keyword ideas for this tag group; one click adds one. */
  keywordSuggestions?: string[];
  /** Merge group `from` into `into` (drag onto the middle of a header, or ⋯ → Merge into…). */
  onMergeInto?: (from: GroupKey, into: GroupKey) => void;
  /** Groups this one can be merged into (for the ⋯ menu). */
  mergeTargets?: TabGroup[];
  /** Changes when ⇧M asks this group to open its Merge picker. */
  mergeNonce?: number;
  /** Tells the list a drag started/ended (it collapses groups while dragging). */
  onDragStateChange?: (dragging: boolean) => void;
  showLabels?: boolean;
  /** Changes when the `e` shortcut asks this group to open its editor. */
  editNonce?: number;
  /** Forwarded to rows: the `m` shortcut asks a row to open its Move picker. */
  moveRequest?: { tabId: number; n: number } | null;
  /** Forwarded to rows: the `r` / `n` shortcuts ask a row to rename / add a note. */
  metaRequest?: { tabId: number; kind: "rename" | "note"; n: number } | null;
  onSetMeta?: (tab: OpenTab, patch: { title?: string; note?: string }) => Promise<void>;
  /** Normalized page keys that are pinned. */
  pinnedKeys?: Set<string>;
  /** "6 open · 2 pinned · 14 in trail" for tag groups. */
  counts?: { open: number; pinned: number; trail: number };
  /** Close the whole group, keeping it to resume later (⇧C). */
  onCloseGroupKeep?: (group: TabGroup) => void;
  /** Whether the group's saved copy is on the server, on its way, or only local. */
  saveStatus?: SaveStatus;
  /** Save the group now (the bottom-right button). */
  onSaveNow?: () => void;
  /** Normalized pages in the group's saved copy — those tabs come back after a restart. */
  savedUrls?: Set<string>;
  /** The group's saved pages that aren't open right now (it works like a bookmark folder). */
  notOpen?: ClosedGroupPage[];
  onOpenSaved?: (page: ClosedGroupPage) => void;
  onRemoveSaved?: (page: ClosedGroupPage) => void;
  /** Your saved Cliphy clips with this group's tag (summaries, saved pages). */
  saved?: Summary[];
  onOpenSummary?: (id: string) => void;
  /** List (default) or tiles. */
  view?: "list" | "tiles";
  /** url → preview image, for tiles. */
  previews?: Record<string, string>;
  /** Your note for this tag group. */
  note?: string;
  onSaveNote?: (tag: string, note: string) => void;
  /** Bumped by the N shortcut to open the note editor. */
  noteNonce?: number;
  /** Open the group's trail pages. */
  onOpenTrail?: (group: TabGroup) => void;
  onTogglePin?: (tab: OpenTab) => void;
}

/** dataTransfer type for a dragged group, so tab/text drags are ignored. */
const DRAG_TYPE = "application/x-cliphy-group";
/**
 * The group being dragged. dataTransfer can't be read during dragover, so the
 * key lives here to suppress the drop line on the dragged group itself.
 */
let draggingKey: GroupKey | null = null;

const linkBtn =
  "cursor-pointer border-0 bg-transparent p-0 text-[11px] font-bold text-(--color-text-faint) hover:text-(--color-text) disabled:opacity-50";

export function TabGroupSection({
  group,
  collapsed,
  onToggle,
  selectedTabId,
  moveTargets,
  canStow,
  trackingSince,
  now,
  hints,
  keywords = [],
  onActivate,
  onCloseTabs,
  onStowTabs,
  onMove,
  sort = "manual",
  onSetSort,
  onReorderTab,
  onSaveHints,
  onSaveAsTag,
  onDismiss,
  onReorder,
  onNudge,
  onDragStateChange,
  onMergeInto,
  mergeTargets = [],
  mergeNonce,
  keywordSuggestions = [],
  reason,
  showLabels = false,
  editNonce,
  moveRequest = null,
  metaRequest = null,
  onSetMeta,
  pinnedKeys,
  onTogglePin,
  counts,
  onCloseGroupKeep,
  onOpenTrail,
  saved = [],
  onOpenSummary,
  notOpen = [],
  onOpenSaved,
  onRemoveSaved,
  saveStatus,
  onSaveNow,
  savedUrls,
  view = "list",
  previews,
  note: groupNote,
  onSaveNote,
  noteNonce,
}: TabGroupSectionProps) {
  const [dropAt, setDropAt] = useState<DropZone | null>(null);
  /** A tab row is being dragged over this group (drop = move it here). */
  const [tabDrop, setTabDrop] = useState(false);
  const [mergePicking, setMergePicking] = useState(false);
  // Naming a suggested group before saving it as a tag.
  const [naming, setNaming] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  // True between dragstart and dragend. The fade is applied a frame late (so the
  // drag image is captured un-faded); if the drag already ended by then, skip it.
  const dragActive = useRef(false);
  const sectionRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const movable = !!onReorder;

  function openEditor() {
    setDraft(hints ?? "");
    setKwDraft(keywords);
    setKwInput("");
    setEditingHints(true);
    setMenuOpen(false);
  }
  useEffect(() => {
    if (mergeNonce !== undefined && onMergeInto && !isDone) setMergePicking(true);
  }, [mergeNonce]);
  useEffect(() => {
    if (editNonce !== undefined && isTag) openEditor();
  }, [editNonce]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editingHints, setEditingHints] = useState(false);
  const [draft, setDraft] = useState("");
  const [kwDraft, setKwDraft] = useState<string[]>([]);
  const [kwInput, setKwInput] = useState("");

  function addKeywordsFromInput() {
    const fresh = kwInput
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean);
    if (fresh.length) setKwDraft((d) => normalizeKeywords([...d, ...fresh]));
    setKwInput("");
  }
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const isTag = group.kind === "tag";
  const canNote = isTag && !!onSaveNote;
  const [noteDraft, setNoteDraft] = useState<string | null>(null); // null = not editing
  useEffect(() => {
    if (noteNonce !== undefined && canNote) setNoteDraft(groupNote ?? "");
  }, [noteNonce]);
  const saveNote = () => {
    if (noteDraft === null) return;
    onSaveNote?.(group.value, noteDraft);
    setNoteDraft(null);
  };
  const isProposed = group.kind === "proposed";
  const isDone = group.kind === "done";

  const revealActions = menuOpen || showLabels || group.tabs.some((t) => t.id === selectedTabId);

  async function stowAll() {
    const n = await onStowTabs(group.tabs);
    setNote(n === group.tabs.length ? `Stowed ${n}` : `Stowed ${n} of ${group.tabs.length}`);
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setNote(null);
    try {
      await fn();
    } catch {
      setNote("Something went wrong — try again");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      ref={sectionRef}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(TAB_DRAG_TYPE)) {
          const d = getDraggedTab();
          if (!d || d.fromKey === group.key || !moveTargets.includes(group.key)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setTabDrop(true);
          return;
        }
        if (!movable || !e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        if (draggingKey === group.key) {
          setDropAt(null); // dropping onto itself changes nothing
          return;
        }
        const r = e.currentTarget.getBoundingClientRect();
        // Middle half merges into this group; top/bottom edges reorder.
        const canMerge = !!onMergeInto && !isDone && draggingKey !== "done";
        setDropAt(dropZone(e.clientY, r.top, r.height, canMerge));
      }}
      onDragLeave={(e) => {
        // Moving between child elements fires dragleave too — only clear on a real exit.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDropAt(null);
          setTabDrop(false);
        }
      }}
      onDrop={(e) => {
        if (tabDrop) {
          setTabDrop(false);
          const d = getDraggedTab();
          if (d && d.fromKey !== group.key) {
            e.preventDefault();
            onMove(d.tab, group.key);
          }
          return;
        }
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        const from = e.dataTransfer.getData(DRAG_TYPE);
        const at = dropAt;
        setDropAt(null);
        if (movable && from && at) {
          e.preventDefault();
          if (at === "merge") onMergeInto?.(from as GroupKey, group.key);
          else onReorder?.(from as GroupKey, group.key, at);
        }
      }}
      className={`group/section relative mb-3 rounded-lg border-2 border-(--color-border-hard) bg-(--color-surface) shadow-brutal-sm transition-opacity ${
        isDragging ? "opacity-40" : ""
      }`}
    >
      {(dropAt === "before" || dropAt === "after") && <DropLine at={dropAt} />}
      {tabDrop && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-10 flex items-start justify-center rounded-md ring-4 ring-neon-500"
        >
          <span className="-mt-3 rounded-full border-2 border-(--color-border-hard) bg-neon-400 px-2 text-[10px] font-black uppercase leading-[18px] text-neon-900">
            Move to {group.label}
          </span>
        </div>
      )}
      {dropAt === "merge" && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-10 flex items-start justify-center rounded-md ring-4 ring-neon-500"
        >
          <span className="-mt-3 rounded-full border-2 border-(--color-border-hard) bg-neon-400 px-2 text-[10px] font-black uppercase leading-[18px] text-neon-900">
            Merge into {group.label}
          </span>
        </div>
      )}
      <header
        ref={headerRef}
        draggable={movable}
        onDragStart={(e) => {
          if (!movable) return;
          e.dataTransfer.setData(DRAG_TYPE, group.key);
          e.dataTransfer.effectAllowed = "move";
          // Drag the whole header (name + count), not the tiny grip glyph.
          if (headerRef.current) e.dataTransfer.setDragImage(headerRef.current, 16, 14);
          draggingKey = group.key;
          dragActive.current = true;
          // Change nothing on the page during dragstart: Chromium aborts a drag
          // whose source moves in that event (the list collapsing made upward
          // drags lose the grabber). Fade + collapse one frame later instead.
          requestAnimationFrame(() => {
            if (!dragActive.current) return;
            setIsDragging(true);
            onDragStateChange?.(true);
          });
        }}
        onDragEnd={() => {
          dragActive.current = false;
          draggingKey = null;
          setIsDragging(false);
          setDropAt(null);
          onDragStateChange?.(false);
        }}
        className={`flex items-center gap-2 px-2.5 py-1.5 ${movable ? "cursor-grab active:cursor-grabbing" : ""}`}
      >
        {movable && (
          <span
            title="Drag to reorder (or ⌥↑ / ⌥↓)"
            aria-hidden
            className="shrink-0 select-none text-xs text-(--color-text-faint)"
          >
            ⠿
          </span>
        )}
        <button
          type="button"
          onClick={onToggle}
          onKeyDown={(e) => {
            if (!onNudge || !e.altKey) return;
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              onNudge(group.key, e.key === "ArrowUp" ? -1 : 1);
            }
          }}
          aria-expanded={!collapsed}
          aria-keyshortcuts={movable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
          className="flex min-w-0 flex-1 cursor-pointer items-baseline gap-1.5 border-0 bg-transparent p-0 text-left"
        >
          <span className="text-[10px] text-(--color-text-faint)">{collapsed ? "▸" : "▾"}</span>
          {/* The name gets the full width and wraps — it's the most important thing here. */}
          <span className="min-w-0 break-words text-xs font-extrabold text-(--color-text)">
            {group.label}
          </span>
          <span className="shrink-0 text-[10px] font-bold text-(--color-text-faint)">
            {group.tabs.length}
          </span>
        </button>

        {/* Actions reveal on hover, when this group holds the selected row, while ⌘ is held,
            or while the menu is open — so the header stays quiet otherwise. */}
        <span
          className={`flex shrink-0 items-center gap-1 transition-opacity ${
            revealActions
              ? "opacity-100"
              : "opacity-0 focus-within:opacity-100 group-hover/section:opacity-100"
          }`}
        >
          {canStow && !isDone && (
            <IconButton
              label={`Stow all ${group.tabs.length} tabs in ${group.label} (save to Cliphy, then close)`}
              disabled={busy}
              onClick={() => void run(stowAll)}
              kbd={showLabels ? labelFor("stowGroup") : undefined}
            >
              {busy ? "…" : "⤓"}
            </IconButton>
          )}
          <span className="relative">
            <IconButton
              label={`More actions for ${group.label}`}
              onClick={() => setMenuOpen((o) => !o)}
              expanded={menuOpen}
            >
              ⋯
            </IconButton>
            {menuOpen && (
              <div className="absolute right-0 top-6 z-20 min-w-40 rounded-md border-2 border-(--color-border-hard) bg-(--color-surface) py-1 shadow-brutal-sm">
                {isTag && (
                  <MenuItem onClick={openEditor} kbd="e">
                    Keywords & hints
                  </MenuItem>
                )}
                {onSetSort && (
                  <div className="flex flex-wrap items-center gap-1 px-2 py-1">
                    <span className="mr-0.5 text-[10px] font-bold text-(--color-text-faint)">
                      Sort
                    </span>
                    {TAB_SORTS.map((o) => (
                      <button
                        key={o.value}
                        type="button"
                        aria-pressed={sort === o.value}
                        onClick={() => {
                          onSetSort(o.value);
                          setMenuOpen(false);
                        }}
                        className={`cursor-pointer rounded border-0 px-1.5 py-0.5 text-[10px] font-bold ${
                          sort === o.value
                            ? "bg-neon-100 text-(--color-text) dark:bg-neon-900/50"
                            : "bg-transparent text-(--color-text-faint) hover:text-(--color-text)"
                        }`}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                )}
                {canNote && (
                  <MenuItem
                    onClick={() => {
                      setMenuOpen(false);
                      setNoteDraft(groupNote ?? "");
                    }}
                    kbd={labelFor("noteGroup")}
                  >
                    {groupNote ? "Edit note" : "Add note…"}
                  </MenuItem>
                )}
                {onCloseGroupKeep && !isDone && (
                  <MenuItem
                    onClick={() => {
                      setMenuOpen(false);
                      onCloseGroupKeep(group);
                    }}
                    kbd={labelFor("closeGroupKeep")}
                  >
                    Close group (keep)
                  </MenuItem>
                )}
                {onOpenTrail && isTag && (counts?.trail ?? 0) > 0 && (
                  <MenuItem
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenTrail(group);
                    }}
                    kbd=""
                  >
                    Open {counts!.trail} from trail
                  </MenuItem>
                )}
                {onMergeInto && !isDone && mergeTargets.length > 0 && (
                  <MenuItem
                    onClick={() => {
                      setMenuOpen(false);
                      setMergePicking(true);
                    }}
                    kbd={labelFor("mergeGroup")}
                  >
                    Merge into…
                  </MenuItem>
                )}
                <MenuItem
                  onClick={() => {
                    setMenuOpen(false);
                    onCloseTabs(group.tabs);
                  }}
                  kbd={labelFor("closeGroup")}
                >
                  Close all
                </MenuItem>
                {canStow && !isDone && (
                  <MenuItem
                    onClick={() => {
                      setMenuOpen(false);
                      void run(stowAll);
                    }}
                    kbd={labelFor("stowGroup")}
                  >
                    Stow all
                  </MenuItem>
                )}
              </div>
            )}
          </span>
          <IconButton
            label={`Close all ${group.tabs.length} tabs in ${group.label}`}
            onClick={() => onCloseTabs(group.tabs)}
            kbd={showLabels ? labelFor("closeGroup") : undefined}
          >
            ✕
          </IconButton>
        </span>
      </header>

      {canNote && groupNote && noteDraft === null && (
        <p
          className="m-0 cursor-text whitespace-pre-wrap px-2.5 pb-1 text-[11px] italic text-(--color-text)"
          onClick={() => setNoteDraft(groupNote)}
          title="Click to edit"
        >
          📝 {groupNote}
        </p>
      )}
      {canNote && noteDraft !== null && (
        <form
          className="flex items-start gap-1.5 px-2.5 pb-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            saveNote();
          }}
        >
          <textarea
            autoFocus
            rows={2}
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setNoteDraft(null);
              } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                saveNote();
              }
            }}
            maxLength={4000}
            aria-label={`Note for ${group.label}`}
            placeholder="Note for this group… (⌘↵ to save)"
            className="min-w-0 flex-1 resize-y rounded border border-(--color-border-hard) bg-(--color-surface) px-1.5 py-1 text-[11px] text-(--color-text) outline-none"
          />
          <button
            type="submit"
            aria-label="Save note"
            className="flex h-6 shrink-0 cursor-pointer items-center rounded-md border-0 bg-neon-600 px-2 text-[11px] font-bold text-white hover:bg-neon-700"
          >
            Save
          </button>
        </form>
      )}
      {mergePicking && (
        <div className="mx-2.5 mb-2 flex items-center gap-2">
          <select
            autoFocus
            aria-label={`Merge ${group.label} into`}
            defaultValue=""
            onBlur={() => setMergePicking(false)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setMergePicking(false);
            }}
            onChange={(e) => {
              setMergePicking(false);
              if (e.target.value) onMergeInto?.(group.key, e.target.value);
            }}
            className="h-6 min-w-0 flex-1 rounded border border-(--color-border-hard) bg-(--color-surface) text-[11px] text-(--color-text)"
          >
            <option value="" disabled>
              Merge {group.label} into…
            </option>
            {mergeTargets.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {isProposed && (
        <div className="mx-2.5 mb-2 rounded-md bg-neon-100/60 px-2 py-1.5 dark:bg-neon-900/25">
          {naming ? (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  await onSaveAsTag(group.value, nameDraft);
                  setNaming(false);
                });
              }}
            >
              <input
                autoFocus
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setNaming(false);
                  }
                }}
                maxLength={30}
                aria-label="Tag name"
                placeholder="e.g. freelance:lotus-bech"
                className="h-6 min-w-0 flex-1 rounded border border-(--color-border-hard) bg-(--color-surface) px-1.5 text-[11px] text-(--color-text) outline-none"
              />
              <button
                type="submit"
                disabled={busy || !nameDraft.trim()}
                className="flex h-6 shrink-0 cursor-pointer items-center rounded-md border-0 bg-neon-600 px-2 text-[11px] font-bold text-white hover:bg-neon-700 disabled:opacity-50"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setNaming(false)}
                className="flex h-6 shrink-0 cursor-pointer items-center rounded-md border-0 bg-transparent px-1.5 text-[11px] font-semibold text-(--color-text-faint) hover:text-(--color-text)"
              >
                Cancel
              </button>
            </form>
          ) : (
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 text-[11px] font-semibold text-neon-700 dark:text-neon-400">
                ✨ Suggested group
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setNameDraft(group.value);
                  setNaming(true);
                }}
                title="Keep this as one of your tags (you can rename it first)"
                className="flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md border-0 bg-neon-600 px-2 text-[11px] font-bold text-white hover:bg-neon-700 disabled:opacity-50"
              >
                ＋ Save as tag
                {showLabels && (
                  <Kbd className="ml-0.5 border-white/40 bg-transparent text-white">a</Kbd>
                )}
              </button>
              <button
                type="button"
                onClick={() => onDismiss(group.value)}
                aria-label={`Dismiss suggested group ${group.label}`}
                className="flex h-6 shrink-0 cursor-pointer items-center rounded-md border-0 bg-transparent px-1.5 text-[11px] font-semibold text-(--color-text-faint) hover:text-(--color-text)"
              >
                Dismiss
              </button>
            </div>
          )}
          {reason && (
            <p className="m-0 mt-1 text-[11px] leading-snug text-(--color-text)">
              <span className="text-(--color-text-faint)">Why: </span>
              {reason}
            </p>
          )}
        </div>
      )}

      {(isProposed || (isTag && !editingHints)) &&
        (keywords.length > 0 || (isTag && keywordSuggestions.length > 0)) && (
          <p className="m-0 flex flex-wrap items-center gap-1 px-2.5 pb-1.5 text-[10px] text-(--color-text-faint)">
            {keywords.length > 0 && <span>{isProposed ? "Will match:" : "Matches:"}</span>}
            {keywords.map((k) => (
              <span
                key={k}
                className="rounded border border-(--color-border-soft) px-1 font-semibold text-(--color-text)"
              >
                {k}
              </span>
            ))}
            {isTag &&
              keywordSuggestions.map((k) => (
                <button
                  key={k}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void run(() => onSaveHints(group.value, hints ?? "", [...keywords, k]))
                  }
                  title={`Add "${k}" as a keyword — tabs containing it will always land here`}
                  className="cursor-pointer rounded border border-dashed border-neon-500 bg-transparent px-1 text-[10px] font-semibold text-neon-700 hover:bg-neon-100 disabled:opacity-50 dark:text-neon-400 dark:hover:bg-neon-900/30"
                >
                  ＋ {k}
                </button>
              ))}
          </p>
        )}

      {editingHints && (
        <div className="border-t border-(--color-border-soft) px-2.5 py-2">
          <label className="mb-1 block text-[10px] font-bold uppercase text-(--color-text-faint)">
            Keywords for {group.label}
          </label>
          <p className="m-0 mb-1 text-[10px] leading-snug text-(--color-text-faint)">
            Tabs whose address, title or text contain one of these always land here — instantly, no
            AI. Spaces and punctuation are ignored: “we curate life” matches wecuratelife.app.
          </p>
          <div className="mb-2 flex flex-wrap items-center gap-1 rounded border border-(--color-border-hard) bg-(--color-surface) p-1">
            {kwDraft.map((k) => (
              <span
                key={k}
                className="inline-flex items-center gap-1 rounded bg-neon-100 px-1.5 py-0.5 text-[11px] font-semibold text-neon-700 dark:bg-neon-900/50 dark:text-neon-400"
              >
                {k}
                <button
                  type="button"
                  onClick={() => setKwDraft((d) => d.filter((x) => x !== k))}
                  aria-label={`Remove keyword ${k}`}
                  className="cursor-pointer border-0 bg-transparent p-0 text-[10px] text-inherit opacity-70 hover:opacity-100"
                >
                  ✕
                </button>
              </span>
            ))}
            <input
              autoFocus
              value={kwInput}
              onChange={(e) => setKwInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === ",") {
                  e.preventDefault();
                  addKeywordsFromInput();
                } else if (e.key === "Backspace" && !kwInput && kwDraft.length) {
                  setKwDraft((d) => d.slice(0, -1));
                }
              }}
              onBlur={addKeywordsFromInput}
              placeholder={kwDraft.length ? "Add…" : "e.g. we curate life, lotus"}
              aria-label={`Add keyword for ${group.label}`}
              className="min-w-[6rem] flex-1 border-0 bg-transparent p-0.5 text-xs text-(--color-text) outline-none"
            />
          </div>
          <label className="mb-1 block text-[10px] font-bold uppercase text-(--color-text-faint)">
            Hints (for AI matching)
          </label>
          <textarea
            value={draft}
            maxLength={HINTS_MAX}
            rows={3}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="e.g. Linear team ACME, Notion workspace “Acme Corp”, acme.com"
            className="w-full resize-y rounded border border-(--color-border-hard) bg-(--color-surface) p-1.5 text-xs text-(--color-text)"
          />
          <div className="mt-1 flex items-center justify-between">
            <span className="text-[10px] text-(--color-text-faint)">
              {draft.length}/{HINTS_MAX}
            </span>
            <span className="flex gap-3">
              <button type="button" onClick={() => setEditingHints(false)} className={linkBtn}>
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const pending = kwInput.trim()
                      ? normalizeKeywords([...kwDraft, ...kwInput.split(",")])
                      : kwDraft;
                    await onSaveHints(group.value, draft, pending);
                    setEditingHints(false);
                  })
                }
                className="cursor-pointer rounded-lg border-2 border-(--color-border-hard) bg-neon-100 px-2.5 py-1 text-xs font-bold text-neon-700 shadow-brutal-sm disabled:opacity-50 dark:bg-neon-900/50 dark:text-neon-400"
              >
                Save
              </button>
            </span>
          </div>
        </div>
      )}

      {note && <p className="m-0 px-2.5 pb-1 text-[11px] text-(--color-text-faint)">{note}</p>}

      {!collapsed && view === "tiles" && (
        <ul className="m-0 list-none columns-4 gap-1 border-t border-(--color-border-soft) p-1">
          {group.tabs.map((tab) => (
            <TabTile
              key={tab.id}
              tab={tab}
              selected={tab.id === selectedTabId}
              groupKey={group.key}
              image={previews?.[tab.url]}
              pinned={!!pinnedKeys?.has(normalizeUrl(tab.url) ?? tab.url)}
              persisted={!!savedUrls?.has(normalizeUrl(tab.url) ?? tab.url)}
              dimmed={isDone}
              onActivate={onActivate}
              onClose={(t) => onCloseTabs([t])}
            />
          ))}
        </ul>
      )}
      {!collapsed && view !== "tiles" && (
        <ul className="m-0 list-none border-t border-(--color-border-soft) p-1">
          {nestDuplicates(group.tabs).flatMap(({ parent, children }) =>
            [parent, ...children].map((tab, i) => (
              <TabRow
                key={tab.id}
                tab={tab}
                selected={tab.id === selectedTabId}
                dimmed={isDone}
                nested={i > 0}
                dupCount={i === 0 ? children.length : 0}
                onCloseDupes={i === 0 ? () => onCloseTabs(children) : undefined}
                trackingSince={trackingSince}
                now={now}
                showLabels={showLabels}
                moveNonce={moveRequest?.tabId === tab.id ? moveRequest.n : undefined}
                renameNonce={
                  metaRequest?.tabId === tab.id && metaRequest.kind === "rename"
                    ? metaRequest.n
                    : undefined
                }
                noteNonce={
                  metaRequest?.tabId === tab.id && metaRequest.kind === "note"
                    ? metaRequest.n
                    : undefined
                }
                onSetMeta={onSetMeta}
                pinned={!!pinnedKeys?.has(normalizeUrl(tab.url) ?? tab.url)}
                persisted={!!savedUrls?.has(normalizeUrl(tab.url) ?? tab.url)}
                onTogglePin={onTogglePin}
                groupKey={group.key}
                moveTargets={moveTargets}
                onActivate={onActivate}
                onClose={(t) => onCloseTabs([t])}
                onMove={onMove}
                onReorderOnto={onReorderTab ? (dragged) => onReorderTab(dragged, tab) : undefined}
              />
            )),
          )}
        </ul>
      )}
      {!collapsed && isTag && notOpen.length > 0 && onOpenSaved && (
        <NotOpenList pages={notOpen} onOpen={onOpenSaved} onRemove={onRemoveSaved} />
      )}
      {!collapsed && isTag && saved.length > 0 && (
        <div className="border-t border-(--color-border-soft) px-1 pt-1 pb-1">
          <p className="m-0 px-1.5 pb-0.5 text-[10px] font-bold uppercase text-(--color-text-faint)">
            Saved <span className="font-normal">{saved.length}</span>
          </p>
          <ul className="m-0 list-none p-0">
            {saved.map((s) => (
              <SavedRow key={s.id} summary={s} onOpen={() => onOpenSummary?.(s.id)} />
            ))}
          </ul>
        </div>
      )}
      {isTag && (counts || onSaveNow) && (
        <div className="flex items-center gap-2 border-t border-(--color-border-soft) px-2.5 py-1">
          {counts && (
            <p className="m-0 min-w-0 flex-1 truncate text-[10px] text-(--color-text-faint)">
              {counts.open} open · {counts.pinned} pinned · {counts.trail} in trail
              {saved.length > 0 ? ` · ${saved.length} saved` : ""}
            </p>
          )}
          {onSaveNow && <SaveButton status={saveStatus} onClick={onSaveNow} />}
        </div>
      )}
    </section>
  );
}

/** Bold insertion line between groups while dragging. */
function DropLine({ at }: { at: "before" | "after" }) {
  return (
    <div
      aria-hidden
      className={`pointer-events-none absolute -left-1 -right-1 z-10 flex items-center ${
        at === "before" ? "-top-[9px]" : "-bottom-[9px]"
      }`}
    >
      <span className="h-2.5 w-2.5 shrink-0 rounded-full border-2 border-(--color-border-hard) bg-neon-400" />
      <span className="h-[3px] flex-1 bg-neon-500" />
      <span className="mx-1 shrink-0 rounded-full border-2 border-(--color-border-hard) bg-neon-400 px-1.5 text-[9px] font-black uppercase leading-[14px] text-neon-900">
        Move here
      </span>
      <span className="h-[3px] w-4 shrink-0 bg-neon-500" />
    </div>
  );
}

const iconBtn =
  "flex h-6 min-w-6 cursor-pointer items-center justify-center gap-0.5 rounded border-0 bg-transparent px-1 text-xs font-bold text-(--color-text-faint) hover:bg-neon-100 hover:text-(--color-text) disabled:opacity-50 dark:hover:bg-neon-900/30";

function IconButton({
  label,
  onClick,
  disabled,
  expanded,
  kbd,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  expanded?: boolean;
  kbd?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      aria-expanded={expanded}
      className={iconBtn}
    >
      {children}
      {kbd && <Kbd className="ml-0.5">{kbd}</Kbd>}
    </button>
  );
}

function MenuItem({
  onClick,
  kbd,
  children,
}: {
  onClick: () => void;
  kbd?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full cursor-pointer items-center justify-between gap-3 whitespace-nowrap border-0 bg-transparent px-3 py-1 text-left text-xs text-(--color-text) hover:bg-neon-100 dark:hover:bg-neon-900/30"
    >
      {children}
      {kbd ? <Kbd>{kbd}</Kbd> : null}
    </button>
  );
}

/** First sentence of a summary, for a one-line preview. */
function firstSentence(text: string): string {
  const m = text.match(/^.*?[.!?](\s|$)/);
  return (m ? m[0] : text).trim();
}

function SavedRow({ summary, onOpen }: { summary: Summary; onOpen: () => void }) {
  const title = summary.videoTitle || summary.sourceUrl || summary.videoUrl || "Saved clip";
  const gist = summary.summaryJson?.summary ? firstSentence(summary.summaryJson.summary) : "";
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        title="Open in Cliphy"
        className="flex w-full cursor-pointer items-start gap-2 rounded-md border-0 bg-transparent px-1.5 py-1 text-left hover:bg-(--color-surface-raised)"
      >
        <span aria-hidden className="mt-px w-4 shrink-0 text-center text-[11px]">
          {summary.sourceType === "youtube" ? "▶" : "📄"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-semibold text-(--color-text)">{title}</span>
          {gist && (
            <span className="block truncate text-[10px] text-(--color-text-faint)">{gist}</span>
          )}
        </span>
      </button>
    </li>
  );
}

const SAVE_LABEL: Record<SaveStatus | "none", { text: string; aria: string }> = {
  saved: { text: "✓ Saved", aria: "Saved to your account — click to save again" },
  saving: { text: "Saving…", aria: "Saving the group" },
  local: { text: "Saved on this device", aria: "Saved on this device only — click to retry" },
  none: { text: "💾 Save", aria: "Save this group" },
};

/** Bottom-right: the group's save state; click saves now. */
function SaveButton({ status, onClick }: { status?: SaveStatus; onClick: () => void }) {
  const l = SAVE_LABEL[status ?? "none"];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={l.aria}
      title={`${l.aria}. Its tabs come back with the group after a restart.`}
      className={`ml-auto shrink-0 cursor-pointer rounded-md border-0 px-1.5 py-0.5 text-[10px] font-bold ${
        status === "local"
          ? "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
          : status === "saved"
            ? "bg-transparent text-neon-700 hover:bg-neon-100 dark:text-neon-400 dark:hover:bg-neon-900/40"
            : "bg-transparent text-(--color-text-faint) hover:text-(--color-text)"
      }`}
    >
      {l.text}
    </button>
  );
}

const NOT_OPEN_PREVIEW = 5;

/** The group's saved pages whose tabs aren't open: click to reopen into the group. */
function NotOpenList({
  pages,
  onOpen,
  onRemove,
}: {
  pages: ClosedGroupPage[];
  onOpen: (page: ClosedGroupPage) => void;
  onRemove?: (page: ClosedGroupPage) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? pages : pages.slice(0, NOT_OPEN_PREVIEW);
  return (
    <div className="border-t border-(--color-border-soft) px-1 pt-1 pb-1">
      <p className="m-0 px-1.5 pb-0.5 text-[10px] font-bold uppercase text-(--color-text-faint)">
        Not open <span className="font-normal">{pages.length}</span>
      </p>
      <ul className="m-0 list-none p-0">
        {shown.map((p) => (
          <li
            key={p.url}
            className="group/saved flex items-center gap-1.5 rounded-md px-1.5 py-0.5 hover:bg-(--color-surface-raised)"
          >
            <img
              src={faviconUrl(p.url)}
              alt=""
              width={14}
              height={14}
              className="shrink-0 opacity-70"
            />
            <button
              type="button"
              onClick={() => onOpen(p)}
              title={`Open ${p.url}`}
              className="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[11px] text-(--color-text-faint) hover:text-(--color-text)"
            >
              {p.title || p.url}
            </button>
            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(p)}
                aria-label={`Remove ${p.title || p.url} from this group`}
                title="Remove from this group"
                className="shrink-0 cursor-pointer border-0 bg-transparent px-1 text-[10px] text-(--color-text-faint) opacity-0 group-hover/saved:opacity-100 hover:text-red-600 focus:opacity-100"
              >
                ✕
              </button>
            )}
          </li>
        ))}
      </ul>
      {pages.length > NOT_OPEN_PREVIEW && !all && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="cursor-pointer border-0 bg-transparent px-1.5 py-0.5 text-[10px] font-bold text-(--color-text-faint) hover:text-(--color-text)"
        >
          Show all {pages.length}
        </button>
      )}
    </div>
  );
}
