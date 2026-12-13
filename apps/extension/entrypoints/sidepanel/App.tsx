import { linkAccount, track } from "../../lib/analytics";
import type { ExtensionMessage, Summary, UsageInfo, VideoInfo } from "@cliphy/shared";
import type { Runtime } from "wxt/browser";
import { parseDurationToSeconds, WEB_ROUTES } from "@cliphy/shared";
import { useEffect, useRef, useState } from "react";
import { BatchTabsButton } from "../../components/BatchTabsButton";
import { ImageCapture } from "../../components/ImageCapture";
import { PageCard } from "../../components/PageCard";
import { PinsBoard } from "../../components/pins/PinsBoard";
import { Logo } from "../../components/Logo";
import { Onboarding } from "../../components/Onboarding";
import { QueueList } from "../../components/QueueList";
import { SummaryDetail, ExportBar, toMarkdown, toPlainText } from "../../components/SummaryDetail";
import { UpgradePrompt } from "../../components/UpgradePrompt";
import { UsageBar } from "../../components/UsageBar";
import {
  addToQueueBatch,
  AuthError,
  chatWithSummary,
  getChatHistory,
  createPortal,
  deleteQueueItem,
  deleteSummary,
  getQueue,
  getSummary,
  getUsage,
  getUser,
  ProRequiredError,
  RateLimitError,
  retryQueueItem,
  updateSummaryJson,
} from "../../lib/api";
import {
  getAccessToken,
  getUserIdFromToken,
  signUpWithEmail,
  signInWithEmail,
} from "../../lib/auth";
import { isActiveTab } from "../../lib/is-active-tab";
import { openWebApp } from "../../lib/webApp";
import { LanguageSelector } from "./LanguageSelector";
import { openCheckout } from "../../lib/checkout";
import { get as storageGet, set as storageSet } from "../../lib/storage";
import { startRealtimeSubscription, stopRealtimeSubscription } from "../../lib/supabase";
import { useOpenTabsViewSignal } from "../../lib/tabs/openSignal";
import { TabsView } from "../../components/tabs/TabsView";

type View = "dashboard" | "detail" | "pins" | "tabs";

async function seekVideo(seconds: number, videoId?: string) {
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;

    // If on a different video (or not on YouTube), navigate to the right one
    const isOnVideo = tab.url?.includes(`youtube.com/watch`) && tab.url.includes(`v=${videoId}`);
    if (videoId && !isOnVideo) {
      await browser.tabs.update(tab.id, {
        url: `https://www.youtube.com/watch?v=${videoId}&t=${seconds}`,
      });
      return;
    }

    await browser.tabs.sendMessage(tab.id, { type: "SEEK_VIDEO", seconds });
  } catch {
    // Content script not available — open the video in the current tab
    if (videoId) {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (tab?.id) {
        await browser.tabs.update(tab.id, {
          url: `https://www.youtube.com/watch?v=${videoId}&t=${seconds}`,
        });
      }
    }
  }
}

interface UserInfo {
  email: string;
  plan: string;
}

export function App() {
  const [user, setUser] = useState<UserInfo | null>(null);
  const [view, setView] = useState<View>("dashboard");
  const [summaries, setSummaries] = useState<Summary[]>([]);
  const [selectedSummary, setSelectedSummary] = useState<Summary | null>(null);
  const [usage, setUsage] = useState<UsageInfo | null>(null);
  const [video, setVideo] = useState<VideoInfo | null>(null);
  const [videoLoading, setVideoLoading] = useState(false);
  const dismissedVideoRef = useRef<string | null>(null);
  const [loadingVideoId, setLoadingVideoId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [addStatus, setAddStatus] = useState<"idle" | "queued" | "processing" | "error">("idle");
  const [addError, setAddError] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [upgradePrompt, setUpgradePrompt] = useState<string | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [copyMarkdown, setCopyMarkdown] = useState(false);
  const [copied, setCopied] = useState<"idle" | "copied">("idle");
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [chatActive, setChatActive] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [emailInput, setEmailInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [emailLoading, setEmailLoading] = useState(false);

  const [tabsFocusSignal, setTabsFocusSignal] = useState(0);

  const realtimeStarted = useRef(false);

  // Keyboard command (Cmd/Ctrl+Shift+K): jump to Tabs with search focused.
  useOpenTabsViewSignal(() => {
    setView("tabs");
    setTabsFocusSignal((n) => n + 1);
  });
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    init();
  }, []);

  // Direct Supabase realtime subscription (survives background service worker shutdown)
  useEffect(() => {
    if (!user || realtimeStarted.current) return;

    (async () => {
      const token = await getAccessToken();
      if (!token) return;
      const userId = getUserIdFromToken(token);
      if (!userId) return;

      realtimeStarted.current = true;
      startRealtimeSubscription(
        userId,
        (updated) => {
          // Soft-deleted summaries: remove from list, don't re-add
          if (updated.deletedAt) {
            setSummaries((prev) => prev.filter((s) => s.id !== updated.id));
            return;
          }

          const statusPriority: Record<string, number> = {
            pending: 0,
            processing: 1,
            completed: 2,
            failed: 2,
          };
          setSummaries((prev) => {
            const idx = prev.findIndex((s) => s.id === updated.id);
            if (idx >= 0) {
              // Never downgrade status (realtime events can arrive out of order)
              const current = prev[idx];
              if ((statusPriority[updated.status] ?? 0) < (statusPriority[current.status] ?? 0)) {
                return prev;
              }
              const next = [...prev];
              // Realtime payloads can drop large columns — preserve existing data
              next[idx] = {
                ...current,
                ...updated,
                summaryJson: updated.summaryJson ?? current.summaryJson,
              };
              return next;
            }
            return [updated, ...prev];
          });

          // Keep detail view in sync
          setSelectedSummary((prev) => {
            if (!prev || prev.id !== updated.id) return prev;
            if ((statusPriority[updated.status] ?? 0) < (statusPriority[prev.status] ?? 0)) {
              return prev;
            }
            // Realtime payloads can drop large columns — preserve existing data
            return { ...prev, ...updated, summaryJson: updated.summaryJson ?? prev.summaryJson };
          });

          if (updated.status === "completed" || updated.status === "failed") {
            getUsage()
              .then((res) => setUsage(res.usage))
              .catch(() => {});
          }
        },
        token,
      );
    })();

    return () => {
      stopRealtimeSubscription();
      realtimeStarted.current = false;
    };
  }, [user]);

  async function handleUpgraded() {
    await fetchUser().catch(() => {});
    const res = await getUsage().catch(() => null);
    if (res) setUsage(res.usage);
  }

  async function handleCheckout() {
    setCheckoutLoading(true);
    await openCheckout(handleUpgraded);
    setCheckoutLoading(false);
  }

  // Re-fetch user + usage when sidepanel becomes visible
  useEffect(() => {
    if (!user) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") handleUpgraded();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [user]);

  // Close user menu on click outside
  useEffect(() => {
    if (!showUserMenu) return;
    const onClick = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setShowUserMenu(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [showUserMenu]);

  // Listen for VIDEO_DETECTED from content script (has metadata after DOM loads)
  // and re-detect on tab navigation
  useEffect(() => {
    const onMessage = async (message: unknown, sender: Runtime.MessageSender) => {
      const msg = message as ExtensionMessage;
      if (msg.type === "VIDEO_DETECTED" && msg.video?.videoId) {
        // Ignore messages from background tabs
        if (sender.tab?.id !== undefined) {
          const active = await isActiveTab(sender.tab.id);
          if (!active) return;
        }

        if (msg.video.videoId !== dismissedVideoRef.current) {
          dismissedVideoRef.current = null;
        }
        // Only show the card once we have a title (initial message has empty title)
        if (msg.video.title) {
          setVideo(msg.video);
          setVideoLoading(false);
          setLoadingVideoId(null);
        } else {
          setVideo(null);
          setVideoLoading(true);
          setLoadingVideoId(msg.video.videoId);
        }
        setAddStatus("idle");
      }
    };

    const onUpdated = async (tabId: number, changeInfo: { url?: string }) => {
      if (!changeInfo.url) return;
      // Only react to URL changes in the active tab
      const active = await isActiveTab(tabId);
      if (!active) return;
      setVideo(null);
      setVideoLoading(changeInfo.url.includes("youtube.com/watch"));
      setAddStatus("idle");
    };
    const onActivated = () => detectVideo();

    browser.runtime.onMessage.addListener(onMessage);
    browser.tabs.onUpdated.addListener(onUpdated);
    browser.tabs.onActivated.addListener(onActivated);
    return () => {
      browser.runtime.onMessage.removeListener(onMessage);
      browser.tabs.onUpdated.removeListener(onUpdated);
      browser.tabs.onActivated.removeListener(onActivated);
    };
  }, []);

  // Keyboard shortcut: "a" to add current video to queue
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "a" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tag = (e.target as HTMLElement).tagName;
        if (tag === "INPUT" || tag === "TEXTAREA") return;
        handleAddToQueue();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  async function init() {
    try {
      const token = await getAccessToken();
      if (!token) {
        setLoading(false);
        return;
      }

      // Fetch user first so dashboard renders correctly even if later calls fail
      await fetchUser();

      const params = new URLSearchParams(window.location.search);
      const summaryId = params.get("id");

      const [queueRes, usageRes, , summaryRes] = await Promise.all([
        getQueue(),
        getUsage(),
        detectVideo(),
        summaryId ? getSummary(summaryId) : null,
      ]);

      setSummaries(queueRes.items);
      setUsage(usageRes.usage);

      if (summaryRes) {
        setSelectedSummary(summaryRes.summary);
        setView("detail");
      }

      const onboarded = await storageGet<boolean>("onboarding_completed");
      if (!onboarded) {
        setShowOnboarding(true);
      }
    } catch (err) {
      if (err instanceof Error && err.message === "SESSION_EXPIRED") return;
      if (err instanceof RateLimitError) {
        setUpgradePrompt(
          `Monthly limit reached (${err.limit}/${err.limit} summaries on ${err.plan} plan). Upgrade for more.`,
        );
        return;
      }
      console.error("[Cliphy] init failed:", err);
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function fetchUser() {
    try {
      const data = await getUser();
      setUser({ email: data.user.email, plan: data.user.plan });
    } catch (err) {
      if (err instanceof AuthError) {
        // Truly expired session — clear and treat as unauthenticated
        await browser.runtime.sendMessage({ type: "SIGN_OUT" });
        setUser(null);
        throw new Error("SESSION_EXPIRED", { cause: err });
      }
      // Network/server errors — don't sign out, let UI show the error
      throw err;
    }
  }

  async function handleSignIn() {
    setError(null);
    setLoading(true);
    const response = (await browser.runtime.sendMessage({ type: "SIGN_IN" })) as {
      success: boolean;
      error?: string;
    };
    if (response?.success) {
      await init();
    } else {
      const msg = response?.error ?? "Sign in failed";
      console.error("[Cliphy] sign-in failed:", msg);
      const cancelled = /cancelled|canceled|not approve/i.test(msg);
      setError(
        cancelled
          ? "Sign in unsuccessful. Please try again with your Google account."
          : "Something went wrong. Please try again.",
      );
      setLoading(false);
    }
  }

  async function handleEmailAuth(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setEmailLoading(true);
    try {
      track("sign_in_started", { method: authMode === "signup" ? "email_signup" : "email" });
      if (authMode === "signup") {
        await signUpWithEmail(emailInput, passwordInput);
      } else {
        await signInWithEmail(emailInput, passwordInput);
      }
      linkAccount();
      track("sign_in_completed", { method: authMode === "signup" ? "email_signup" : "email" });
      // Trigger realtime subscription in background
      browser.runtime.sendMessage({ type: "SETUP_REALTIME" }).catch(() => {});
      setEmailInput("");
      setPasswordInput("");
      setLoading(true);
      await init();
      setEmailLoading(false);
    } catch (err) {
      track("sign_in_failed", {
        method: authMode === "signup" ? "email_signup" : "email",
        reason: "error",
      });
      setEmailLoading(false);
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    }
  }

  async function handleSignOut() {
    stopRealtimeSubscription();
    realtimeStarted.current = false;
    await browser.runtime.sendMessage({ type: "SIGN_OUT" });
    setUser(null);
    setVideo(null);
    setAddStatus("idle");
    setSummaries([]);
    setUsage(null);
    setAuthMode("signin");
  }

  async function detectVideo() {
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (tab?.id && tab.url?.includes("youtube.com/watch")) {
        setVideoLoading(true);
        const info = (await browser.tabs.sendMessage(tab.id, {
          type: "GET_VIDEO_INFO",
        })) as VideoInfo;
        if (info?.videoId) {
          setVideo(info);
          setVideoLoading(false);
          setAddStatus("idle");
          return;
        }
      }
      setVideo(null);
      setVideoLoading(false);
    } catch {
      setVideo(null);
      setVideoLoading(false);
    }
  }

  async function fetchQueueAndUsage() {
    try {
      const [queueRes, usageRes] = await Promise.all([getQueue(), getUsage()]);
      setSummaries(queueRes.items);
      setUsage(usageRes.usage);
      // Sync selectedSummary so the detail view updates when polling recovers a missed realtime event
      setSelectedSummary((prev) => {
        if (!prev) return prev;
        const updated = queueRes.items.find((s) => s.id === prev.id);
        return updated ?? prev;
      });
    } catch {
      // Silently fail
    }
  }

  // Poll while any summary is in-flight — fallback for missed realtime events
  useEffect(() => {
    if (!user) return;
    const hasInFlight = summaries.some((s) => s.status === "pending" || s.status === "processing");
    if (!hasInFlight) return;
    const timer = setTimeout(fetchQueueAndUsage, 3000);
    return () => clearTimeout(timer);
  }, [summaries, user]);

  async function handleAddToQueue() {
    if (!video?.videoId || video.isLive) return;
    setIsAdding(true);
    setAddError(undefined);
    setUpgradePrompt(null);
    try {
      const response = (await browser.runtime.sendMessage({
        type: "ADD_TO_QUEUE",
        videoUrl: video.url,
        videoTitle: video.title,
        videoChannel: video.channel ?? undefined,
        videoDurationSeconds: video.duration
          ? (parseDurationToSeconds(video.duration) ?? undefined)
          : undefined,
      })) as {
        success: boolean;
        error?: string;
        code?: string;
        upgrade_url?: string;
        limit?: number;
        plan?: string;
      };
      if (response?.success) {
        setAddStatus("queued");
        await fetchQueueAndUsage();
      } else if (response?.code === "pro_required") {
        setAddStatus("idle");
        setUpgradePrompt(response.error ?? "This feature requires Pro");
      } else if (response?.code === "rate_limited") {
        setAddStatus("idle");
        const limit = response.limit ?? 5;
        const plan = response.plan ?? "free";
        setUpgradePrompt(
          `Monthly limit reached (${limit}/${limit} summaries on ${plan} plan). Upgrade for more.`,
        );
      } else {
        console.error("[Cliphy] add-to-queue failed:", response?.error);
        setAddStatus("error");
        setAddError(response?.error || "Unable to add video. Please try again.");
      }
    } catch (err) {
      if (err instanceof ProRequiredError) {
        setAddStatus("idle");
        setUpgradePrompt(err.message);
      } else {
        console.error("[Cliphy] add-to-queue error:", err);
        setAddStatus("error");
        setAddError("Unable to add video. Please try again.");
      }
    } finally {
      setIsAdding(false);
    }
  }

  function handleViewSummary(id: string) {
    const s = summaries.find((s) => s.id === id);
    if (s) {
      setSelectedSummary(s);
      setView("detail");
    }
  }

  function handleOpenSummary(id: string) {
    openWebApp(WEB_ROUTES.SUMMARY(id));
  }

  function handleBack() {
    setSelectedSummary(null);
    setView("dashboard");
  }

  async function handleRemoveItem(id: string) {
    const item = summaries.find((s) => s.id === id);
    // If removing the current video's summary, dismiss so it doesn't reappear as "Add to Queue"
    if (item && video && item.videoId === video.videoId) {
      dismissedVideoRef.current = video.videoId;
    }
    setSummaries((prev) => prev.filter((s) => s.id !== id));
    try {
      if (item?.status === "completed") {
        await deleteSummary(id);
      } else {
        await deleteQueueItem(id);
      }
    } catch {
      fetchQueueAndUsage();
    }
  }

  async function handleDismissSummary(id: string) {
    setSummaries((prev) => prev.filter((s) => s.id !== id));
    setSelectedSummary(null);
    setView("dashboard");
    try {
      await deleteSummary(id);
    } catch {
      fetchQueueAndUsage();
    }
  }

  async function handleRetryItem(id: string) {
    const original = summaries.find((s) => s.id === id);
    const pending = { status: "pending" as const, summaryJson: undefined, errorMessage: undefined };
    setSummaries((prev) => prev.map((s) => (s.id === id ? { ...s, ...pending } : s)));
    if (selectedSummary?.id === id) {
      setSelectedSummary((prev) => (prev ? { ...prev, ...pending } : prev));
    }
    try {
      await retryQueueItem(id);
    } catch (err) {
      if (err instanceof RateLimitError) {
        const limit = err.limit;
        const plan = err.plan;
        setUpgradePrompt(
          `Monthly limit reached (${limit}/${limit} summaries on ${plan} plan). Upgrade for more.`,
        );
        setView("dashboard");
      }
      if (original) {
        setSummaries((prev) => prev.map((s) => (s.id === id ? original : s)));
        if (selectedSummary?.id === id) setSelectedSummary(original);
      }
    }
  }

  const currentVideo = video && dismissedVideoRef.current !== video.videoId ? video : null;

  const topBar = (
    <div className="sticky top-0 z-10 bg-(--color-surface) border-b border-(--color-border-soft) px-4 py-2 shrink-0 flex items-center justify-between">
      <div className="flex items-center gap-2">
        {view === "detail" ? (
          <>
            <button
              onClick={handleBack}
              className="text-xs font-bold text-(--color-text) bg-(--color-surface) dark:bg-(--color-surface) px-2.5 py-1 border-2 border-(--color-border-hard) rounded-lg shadow-brutal-sm hover:shadow-brutal-pressed hover:bg-neon-100 hover:text-neon-600 dark:hover:bg-neon-900/30 dark:hover:text-neon-300 press-down cursor-pointer transition-all"
            >
              &larr; Back
            </button>
          </>
        ) : (
          <span className="text-lg font-extrabold text-(--color-text)">
            {view === "pins" ? "Pins" : view === "tabs" ? "Tabs" : "Summary Queue"}
          </span>
        )}
      </div>
      {view === "dashboard" && user?.plan === "pro" && (
        <BatchTabsButton
          summaries={summaries}
          currentVideoId={currentVideo?.videoId ?? null}
          onBatchQueue={async (videos) => {
            const res = await addToQueueBatch(videos);
            await fetchQueueAndUsage();
            return { added: res.added, skipped: res.skipped };
          }}
        />
      )}
      {user && (
        <div className="flex items-center gap-3">
          <ImageCapture />
          <div className="relative" ref={userMenuRef}>
            <button
              onClick={() => setShowUserMenu((v) => !v)}
              className="text-[10px] font-bold text-(--color-text-faint) hover:text-(--color-text) bg-transparent border-0 cursor-pointer transition-colors truncate max-w-[160px]"
            >
              {user.email} &#9662;
            </button>
            {showUserMenu && (
              <div className="absolute right-0 top-full mt-1 w-fit bg-(--color-surface) border-2 border-(--color-border-hard) rounded-lg shadow-brutal-sm py-1 z-20">
                <LanguageSelector />
                {user.plan === "pro" ? (
                  <div className="px-3 py-1.5 text-[10px] font-bold text-neon-600 text-left border-b border-(--color-border-soft) mb-1">
                    Pro Plan
                  </div>
                ) : (
                  <button
                    onClick={() => {
                      setShowUserMenu(false);
                      handleCheckout();
                    }}
                    className="w-full text-left text-xs px-3 py-1.5 bg-transparent border-0 border-b border-(--color-border-soft) cursor-pointer hover:bg-(--color-surface-raised) transition-colors font-bold text-neon-600 dark:text-neon-400 mb-1"
                  >
                    ✦ Upgrade to Pro
                  </button>
                )}
                {user.plan === "pro" && (
                  <button
                    onClick={async () => {
                      setShowUserMenu(false);
                      try {
                        const { url } = await createPortal();
                        await browser.tabs.create({ url });
                      } catch {
                        // silently fail
                      }
                    }}
                    className="w-full text-left text-xs px-3 py-1.5 bg-transparent border-0 cursor-pointer hover:bg-(--color-surface-raised) transition-colors text-(--color-text)"
                  >
                    Billing
                  </button>
                )}
                <button
                  onClick={() => {
                    setShowUserMenu(false);
                    openWebApp(WEB_ROUTES.DASHBOARD);
                  }}
                  className="w-full text-left text-xs px-3 py-1.5 bg-transparent border-0 cursor-pointer hover:bg-(--color-surface-raised) transition-colors text-(--color-text)"
                >
                  Open Cliphub
                </button>
                <button
                  onClick={() => {
                    setShowUserMenu(false);
                    handleSignOut();
                  }}
                  className="w-full text-left text-xs px-3 py-1.5 bg-transparent border-0 cursor-pointer hover:bg-(--color-surface-raised) transition-colors text-(--color-text)"
                >
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  // Loading
  if (loading) {
    return (
      <div className="flex flex-col h-screen">
        {topBar}
        <div className="flex-1 flex items-center justify-center">
          <div className="flex gap-1.5">
            <div className="w-2 h-2 rounded-full bg-neon-600 animate-pulse" />
            <div className="w-2 h-2 rounded-full bg-neon-600 animate-pulse [animation-delay:0.2s]" />
            <div className="w-2 h-2 rounded-full bg-neon-600 animate-pulse [animation-delay:0.4s]" />
          </div>
        </div>
      </div>
    );
  }

  // Not authenticated — welcome screen
  if (!user) {
    return (
      <div className="flex flex-col h-screen">
        {topBar}
        <div className="p-4">
          <div className="text-center mb-4 mt-2">
            <h2 className="text-xl font-extrabold m-0 flex items-center justify-center gap-1.5">
              <Logo size={28} /> Cliphy
            </h2>
            <p className="text-sm text-(--color-text-muted) m-0 mt-1">
              YouTube summaries in seconds
            </p>
          </div>

          <div className="space-y-2.5 mb-6">
            <div className="bg-(--color-accent-surface) rounded-lg p-3 flex items-start gap-3">
              <span className="text-lg shrink-0">&#128203;</span>
              <div>
                <p className="text-sm font-bold m-0">Queue any video</p>
                <p className="text-xs text-(--color-text-muted) m-0 mt-0.5">
                  Add videos while you browse
                </p>
              </div>
            </div>
            <div className="bg-(--color-surface-raised) rounded-lg p-3 flex items-start gap-3">
              <span className="text-lg shrink-0">&#9889;</span>
              <div>
                <p className="text-sm font-bold m-0">AI summary in ~30s</p>
                <p className="text-xs text-(--color-text-muted) m-0 mt-0.5">
                  Skip the fluff, get the insights
                </p>
              </div>
            </div>
            <div className="bg-(--color-surface-raised) rounded-lg p-3 flex items-start gap-3">
              <span className="text-lg shrink-0">&#127919;</span>
              <div>
                <p className="text-sm font-bold m-0">Key points &amp; timestamps</p>
                <p className="text-xs text-(--color-text-muted) m-0 mt-0.5">
                  Jump to what matters most
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleEmailAuth} className="space-y-2.5 mb-3">
            <input
              type="email"
              placeholder="Email"
              required
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              className="w-full px-3 py-2.5 text-sm bg-(--color-surface-raised) border-2 border-(--color-border-hard) rounded-lg outline-none focus:border-neon-600"
            />
            <input
              type="password"
              placeholder="Password"
              required
              minLength={6}
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              className="w-full px-3 py-2.5 text-sm bg-(--color-surface-raised) border-2 border-(--color-border-hard) rounded-lg outline-none focus:border-neon-600"
            />
            <button
              type="submit"
              disabled={emailLoading}
              className="px-5 py-2.5 text-sm bg-neon-600 text-white border-2 border-(--color-border-hard) rounded-lg shadow-brutal hover:shadow-brutal-hover press-down font-bold cursor-pointer w-full disabled:opacity-50"
            >
              {emailLoading
                ? authMode === "signup"
                  ? "Creating account..."
                  : "Signing in..."
                : authMode === "signup"
                  ? "Sign up"
                  : "Sign in"}
            </button>
          </form>

          <p className="text-xs text-center text-(--color-text-muted) m-0 mb-4">
            {authMode === "signin" ? (
              <>
                Don&apos;t have an account?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("signup");
                    setError(null);
                  }}
                  className="text-neon-600 font-bold bg-transparent border-none cursor-pointer p-0 text-xs"
                >
                  Sign up
                </button>
              </>
            ) : (
              <>
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("signin");
                    setError(null);
                  }}
                  className="text-neon-600 font-bold bg-transparent border-none cursor-pointer p-0 text-xs"
                >
                  Sign in
                </button>
              </>
            )}
          </p>

          <div className="flex items-center gap-3 mb-4">
            <div className="flex-1 h-px bg-(--color-border-soft)" />
            <span className="text-xs text-(--color-text-muted)">or</span>
            <div className="flex-1 h-px bg-(--color-border-soft)" />
          </div>

          <button
            onClick={handleSignIn}
            className="px-5 py-2.5 text-sm bg-(--color-surface-raised) text-(--color-text-primary) border-2 border-(--color-border-hard) rounded-lg shadow-brutal hover:shadow-brutal-hover press-down font-bold cursor-pointer w-full"
          >
            Continue with Google
          </button>
          {error && <p className="text-red-600 text-xs mt-2 text-center">{error}</p>}
        </div>
      </div>
    );
  }

  // Error
  if (error) {
    return (
      <div className="flex flex-col h-screen">
        {topBar}
        <div className="p-4">
          <div className="bg-(--color-error-surface) border-2 border-(--color-border-hard) rounded-lg p-3">
            <p className="text-sm text-red-700 font-bold m-0">{error}</p>
            <button
              onClick={() => {
                setError(null);
                setLoading(true);
                init();
              }}
              className="mt-2 text-xs font-bold px-3 py-1.5 bg-(--color-surface) border-2 border-(--color-border-hard) rounded-lg shadow-brutal-sm hover:shadow-brutal-pressed press-down cursor-pointer"
            >
              Retry
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Detail view
  if (view === "detail" && selectedSummary) {
    async function handleCopyAll(asMarkdown?: boolean) {
      const content =
        (asMarkdown ?? copyMarkdown) ? toMarkdown(selectedSummary!) : toPlainText(selectedSummary!);
      try {
        await navigator.clipboard.writeText(content);
        setCopied("copied");
        setTimeout(() => setCopied("idle"), 2000);
      } catch {
        // Clipboard API can fail in extension contexts
      }
    }

    return (
      <div className="flex flex-col h-screen">
        {topBar}
        <div className="flex-1 flex flex-col overflow-hidden">
          <SummaryDetail
            summary={selectedSummary}
            onSeek={(seconds) => seekVideo(seconds, selectedSummary.videoId)}
            onDismiss={() => handleDismissSummary(selectedSummary.id)}
            onRetry={() => handleRetryItem(selectedSummary.id)}
            onOpenInTab={() => handleOpenSummary(selectedSummary.id)}
            pinned
            copyAsMarkdown={copyMarkdown}
            onChat={
              user?.plan === "pro" && selectedSummary.status === "completed"
                ? (messages) => chatWithSummary(selectedSummary.id, messages)
                : undefined
            }
            onLoadHistory={
              user?.plan === "pro" && selectedSummary.status === "completed"
                ? () => getChatHistory(selectedSummary.id).then((r) => r.messages)
                : undefined
            }
            onApplyUpdate={
              user?.plan === "pro"
                ? async (sj) => {
                    const { summary: updated } = await updateSummaryJson(selectedSummary.id, sj);
                    setSelectedSummary(updated);
                    setSummaries((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
                  }
                : undefined
            }
            hasTranscript={selectedSummary.status === "completed"}
            onTabChange={(tab) => setChatActive(tab === "chat")}
          />
        </div>
        {!chatActive && (
          <div className="shrink-0 p-4 pt-3 border-t border-(--color-border-soft)">
            <ExportBar
              summaryId={selectedSummary.id}
              copied={copied}
              copyMarkdown={copyMarkdown}
              setCopyMarkdown={setCopyMarkdown}
              onCopy={handleCopyAll}
              onRetry={
                selectedSummary.status === "completed" &&
                !(user?.plan !== "pro" && usage && usage.used >= usage.limit)
                  ? () => handleRetryItem(selectedSummary.id)
                  : undefined
              }
              onDismiss={() => handleDismissSummary(selectedSummary.id)}
            />
          </div>
        )}
      </div>
    );
  }

  // Dashboard view
  return (
    <div className="flex flex-col h-screen">
      {topBar}

      {showOnboarding && (
        <Onboarding
          onComplete={async () => {
            await storageSet("onboarding_completed", true);
            setShowOnboarding(false);
          }}
        />
      )}

      {upgradePrompt && (
        <div className="shrink-0 px-4 pt-3">
          <UpgradePrompt
            message={upgradePrompt}
            onDismiss={() => setUpgradePrompt(null)}
            onUpgraded={handleUpgraded}
          />
        </div>
      )}

      {user?.plan !== "pro" && (
        <div className="shrink-0 border-b border-(--color-border-soft) px-4 py-3">
          <button
            onClick={handleCheckout}
            disabled={checkoutLoading}
            className="w-full flex items-center justify-center gap-1.5 text-xs font-bold px-3 py-2 bg-neon-100 dark:bg-neon-900/50 text-neon-700 dark:text-neon-400 border-2 border-(--color-border-hard) rounded-lg shadow-brutal-sm hover:shadow-brutal-pressed hover:bg-neon-200 dark:hover:bg-neon-900/70 press-down cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {checkoutLoading ? "Opening checkout..." : "✦ Unlock 100 summaries/month with Pro"}
          </button>
        </div>
      )}

      {view !== "detail" && (
        <div className="shrink-0 flex gap-1 border-b border-(--color-border-soft) px-4 py-2">
          {(["dashboard", "pins", "tabs"] as const).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`text-xs font-bold px-2.5 py-1 border-2 rounded-lg cursor-pointer transition-all ${
                view === v
                  ? "border-(--color-border-hard) bg-neon-100 text-neon-700 dark:bg-neon-900/50 dark:text-neon-400 shadow-brutal-sm"
                  : "border-transparent text-(--color-text-faint) hover:text-(--color-text)"
              }`}
            >
              {v === "dashboard" ? "Queue" : v === "pins" ? "Pins" : "Tabs"}
            </button>
          ))}
        </div>
      )}

      {view === "tabs" ? (
        <div className="flex-1 overflow-y-auto px-4 pt-3 pb-2">
          <TabsView focusSignal={tabsFocusSignal} />
        </div>
      ) : view === "pins" ? (
        <div className="flex-1 overflow-y-auto px-4 pt-3 pb-2">
          {/* One column: the sidepanel is ~400px, so masonry would be unreadable. */}
          <PinsBoard columns={1} />
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-4 pb-2">
          <PageCard />
          <QueueList
            summaries={summaries}
            currentVideo={currentVideo}
            videoLoading={videoLoading}
            loadingVideoId={loadingVideoId}
            onAddToQueue={handleAddToQueue}
            isAdding={isAdding}
            addStatus={addStatus}
            addError={addError}
            atLimit={usage ? usage.used >= usage.limit : false}
            onUpgrade={handleCheckout}
            onViewSummary={handleViewSummary}
            onOpenSummary={handleOpenSummary}
            onRemove={handleRemoveItem}
            onRetry={handleRetryItem}
          />
        </div>
      )}

      {usage && (
        <div className="shrink-0 border-t border-(--color-border-soft) px-4 py-2">
          <UsageBar usage={usage} onOpenApp={() => openWebApp(WEB_ROUTES.DASHBOARD)} />
        </div>
      )}
    </div>
  );
}
