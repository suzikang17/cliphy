import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AppState } from "react-native";
import * as Haptics from "expo-haptics";
import type { Summary } from "@cliphy/shared";
import { tagPath } from "@cliphy/shared";
import {
  archiveClip,
  getQueuePage,
  refreshSubscriptions,
  retryQueueItem,
  TagLimitError,
  unarchiveClip,
  updateClipTags,
} from "./api";
import { onClipGone, onClipRead, onClipSaved } from "./clipEvents";
import { clipQuery, type ClipFilter } from "./home";
import { withoutId } from "./inbox";
import { readLibraryCache, writeLibraryCache } from "./libraryCache";
import { appendPage, grouped, libraryChange, PAGE_SIZE, replaceFirstPage } from "./libraryPages";
import { showQueueError } from "./queueError";
import { peekStoredSession } from "./storedSession";
import { supabase } from "./supabase";

/** Home and All clips can both be open: each listens on a channel of its own. */
let channels = 0;

/**
 * Saved clips, newest first: a page at a time, kept up to date, with what a
 * long press on one offers. `main` is Home's, which also asks for new videos
 * from the channels followed.
 */
export function useClips({
  main = false,
  start = "all",
}: { main?: boolean; start?: ClipFilter } = {}) {
  const [items, setItems] = useState<Summary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [filter, setFilterShown] = useState<ClipFilter>(start);

  // Off the list, and the next page starts one earlier, or it would skip a clip.
  const drop = useCallback((id: string) => {
    if (!itemsRef.current.some((i) => i.id === id)) return;
    setItems((prev) => withoutId(prev, id));
    setNextOffset((n) => (n == null ? n : Math.max(0, n - 1)));
  }, []);

  // A clip archived or deleted from its own page leaves the list too.
  useEffect(() => onClipGone(drop), [drop]);

  // Opened, done or marked unread elsewhere: the unread dot follows.
  useEffect(
    () =>
      onClipRead((id, readAt) => {
        // Read: off the unread list.
        if (readAt && filterRef.current === "unread") {
          drop(id);
          return;
        }
        const patch = (i: Summary) => (i.id === id ? { ...i, readAt: readAt ?? undefined } : i);
        setItems((prev) => prev.map(patch));
      }),
    [drop],
  );

  // Who is signed in, from the session saved on the phone (no network call,
  // even when its token needs refreshing).
  const [userId, setUserId] = useState<string | null>(null);
  useEffect(() => {
    void peekStoredSession().then((saved) => {
      const user = saved?.user;
      if (user?.id) setUserId(user.id);
    });
  }, []);

  // Open on the Library as last loaded; the server's answer replaces it.
  useEffect(() => {
    if (!userId) return;
    void readLibraryCache(userId).then((cached) => {
      if (!cached?.length || filterRef.current !== "all") return;
      setItems((current) => (current.length ? current : cached));
      setLoading(false);
    });
  }, [userId]);

  const hasItemsRef = useRef(false);
  hasItemsRef.current = items.length > 0;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  // Paging: where the next page starts (null: nothing more), and the
  // filter the pages are of. Refs, so a late answer for another filter
  // is dropped instead of mixed in.
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const filterRef = useRef<ClipFilter>(start);
  const nextOffsetRef = useRef<number | null>(null);
  nextOffsetRef.current = nextOffset;
  const loadingMoreRef = useRef(false);

  // The first page, put on top of what is shown (or in its place).
  const fetchData = useCallback(async () => {
    const wanted = filterRef.current;
    try {
      setError(false);
      const page = await getQueuePage({ offset: 0, limit: PAGE_SIZE, ...clipQuery(wanted) });
      if (filterRef.current !== wanted) return;
      const more = page.nextOffset != null;
      setItems((shown) => replaceFirstPage(shown, page.items, more));
      setNextOffset((prev) => (more ? Math.max(prev ?? 0, page.nextOffset ?? 0) : null));
      if (wanted === "all") {
        const { data } = await supabase.auth.getSession();
        const id = data.session?.user.id;
        if (id) void writeLibraryCache(id, page.items);
      }
    } catch (err) {
      console.error("Failed to fetch queue:", err);
      // With the last list on screen, a failed refresh isn't worth an error page.
      if (!hasItemsRef.current) setError(true);
    } finally {
      // A late answer for the filter before says nothing about this one.
      if (filterRef.current === wanted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  // Changes come in bursts: the list is read again at most once a second.
  const refetch = useMemo(() => grouped(() => void fetchData()), [fetchData]);
  useEffect(() => refetch.cancel, [refetch]);

  // A map's clip saved from its own page comes in at the top.
  useEffect(() => onClipSaved(refetch.run), [refetch]);

  // The next page, as the end of the list comes into view.
  const loadMore = useCallback(async () => {
    const offset = nextOffsetRef.current;
    if (offset == null || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const wanted = filterRef.current;
    try {
      const page = await getQueuePage({ offset, limit: PAGE_SIZE, ...clipQuery(wanted) });
      if (filterRef.current !== wanted) return;
      setItems((shown) => appendPage(shown, page.items));
      setNextOffset(page.nextOffset);
    } catch {
      // Scrolling to the end again tries again.
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, []);

  // Another filter: start its list from the top.
  const setFilter = useCallback(
    (next: ClipFilter) => {
      if (next === filterRef.current) return;
      filterRef.current = next;
      setFilterShown(next);
      setItems([]);
      setNextOffset(null);
      setLoading(true);
      void fetchData();
    },
    [fetchData],
  );

  useEffect(() => {
    void fetchData();
    if (!main) return;
    // Kick subscription polls so fresh likes/saves land without waiting for
    // the cron — results stream in via Realtime. Server-throttled, best-effort.
    // After the list has had the network to itself for a moment.
    const t = setTimeout(() => refreshSubscriptions().catch(() => {}), 3000);
    return () => clearTimeout(t);
  }, [fetchData, main]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    refreshSubscriptions().catch(() => {});
    fetchData();
  }, [fetchData]);

  // Supabase Realtime — live queue updates
  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;

    supabase.auth.getSession().then(({ data }) => {
      const userId = data.session?.user.id;
      if (!userId) return;

      channel = supabase
        .channel(`queue-${userId}-${++channels}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "clips",
            filter: `user_id=eq.${userId}`,
          },
          (payload) => {
            // Realtime delivers raw snake_case DB rows, not mapped camelCase
            // Summary objects. Deletes only need the id (same in both shapes),
            // so remove locally for snappiness; inserts/updates resync from the
            // API so cards get correctly-mapped fields.
            const change = libraryChange(payload, (id) =>
              itemsRef.current.some((i) => i.id === id),
            );
            if (change === "refetch") refetch.run();
            if (change === "remove") {
              const row = (payload.eventType === "DELETE" ? payload.old : payload.new) as {
                id: string;
              };
              drop(row.id);
            }
          },
        )
        .subscribe();
    });

    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, [refetch, drop]);

  // Back in front: look for new videos (Realtime brings them in).
  useEffect(() => {
    if (!main) return;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshSubscriptions().catch(() => {});
    });
    return () => subscription.remove();
  }, [main]);

  function doArchive(id: string) {
    const snapshot = items;
    setItems((prev) => prev.filter((i) => i.id !== id));
    archiveClip(id).catch(() => {
      setItems(snapshot); // restore on failure
      showQueueError(new Error("Couldn't archive — try again"));
    });
    Alert.alert("Archived", "Removed from your feed.", [
      {
        text: "Undo",
        onPress: () =>
          unarchiveClip(id)
            .then(fetchData)
            .catch(() => {}),
      },
      { text: "OK", style: "cancel" },
    ]);
  }

  function findClip(id: string) {
    return items.find((i) => i.id === id);
  }

  // Merge one tag into a clip (optimistic), dropping it from suggestions too.
  function addTag(id: string, tag: string) {
    const clip = findClip(id);
    const next = [...new Set([...(clip?.tags ?? []), tag])];
    const patch = (i: Summary) =>
      i.id === id
        ? { ...i, tags: next, suggestedTags: (i.suggestedTags ?? []).filter((t) => t !== tag) }
        : i;
    setItems((prev) => prev.map(patch));
    updateClipTags(id, next)
      .then(fetchData)
      .catch((err) => {
        fetchData(); // roll back to server state
        showQueueError(err instanceof TagLimitError ? err : new Error("Couldn't add tag"));
      });
  }

  function promptCustomTag(id: string) {
    Alert.prompt?.(
      "Apply tag",
      "Use design:color to nest",
      (text) => {
        const tag = (text ?? "")
          .trim()
          .toLowerCase()
          .replace(/\s*:\s*/g, ":")
          .replace(/^:+|:+$/g, "");
        if (!tag) return;
        addTag(id, tag);
      },
      "plain-text",
    );
  }

  // Offer AI suggestions as quick picks; "Custom…" falls through to the text prompt.
  function applyTag(id: string) {
    const suggestions = findClip(id)?.suggestedTags ?? [];
    if (suggestions.length === 0) {
      promptCustomTag(id);
      return;
    }
    Alert.alert("Apply tag", "Suggested for this clip", [
      ...suggestions.map((tag) => ({
        text: tagPath(tag).join(" › "),
        onPress: () => addTag(id, tag),
      })),
      { text: "Custom…", onPress: () => promptCustomTag(id) },
      { text: "Cancel", style: "cancel" as const },
    ]);
  }

  function reSummarize(id: string) {
    retryQueueItem(id)
      .then(() => Alert.alert("Re-summarizing", "This clip is being processed again."))
      .catch(() => showQueueError(new Error("Couldn't re-summarize this clip")));
  }

  // Long-press a card to open an action menu.
  function handleLongPress(id: string) {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert("Clip options", undefined, [
      { text: "Apply tag", onPress: () => applyTag(id) },
      { text: "Re-summarize", onPress: () => reSummarize(id) },
      { text: "Archive", style: "destructive", onPress: () => doArchive(id) },
      { text: "Cancel", style: "cancel" },
    ]);
  }

  return {
    items,
    loading,
    error,
    refreshing,
    refresh: onRefresh,
    retry: () => {
      setLoading(true);
      void fetchData();
    },
    reload: fetchData,
    loadMore,
    loadingMore,
    filter,
    setFilter,
    openMenu: handleLongPress,
  };
}
