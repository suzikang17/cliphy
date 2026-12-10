import "../../assets/main.css";
import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import {
  ARCHIVE_SETTINGS,
  archiveSettings,
  listArchives,
  restoreArchive,
  type ArchiveEntry,
  type ArchiveSettings,
} from "../../lib/tabs/autoArchive";
function Archive() {
  const [entries, setEntries] = useState<ArchiveEntry[]>([]);
  const [settings, setSettings] = useState<ArchiveSettings>({ enabled: false, days: 7 });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [canRead, setCanRead] = useState(false);
  const refresh = () =>
    listArchives()
      .then(setEntries)
      .catch((e: unknown) => setError(String(e)));
  useEffect(() => {
    void refresh();
    void archiveSettings().then(setSettings);
    void browser.permissions
      .contains({ permissions: ["scripting"], origins: ["<all_urls>"] })
      .then(setCanRead);
  }, []);
  async function save(next: ArchiveSettings) {
    try {
      await browser.storage.local.set({ [ARCHIVE_SETTINGS]: next });
      setSettings(next);
    } catch (e) {
      setError(String(e));
    }
  }
  async function run() {
    setBusy(true);
    setError("");
    try {
      await browser.runtime.sendMessage({ type: "ARCHIVE_NOW" });
      await refresh();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-4xl p-8 text-(--color-text)">
      <h1 className="text-3xl font-bold">Room to think</h1>
      <p className="my-3">
        Old tabs, kept by context. Recover a page or a whole group whenever you need it.
      </p>
      <section className="my-6 rounded-xl border-2 p-5">
        {!canRead && (
          <button
            className="mb-4 rounded border px-3 py-2"
            onClick={() =>
              void browser.permissions
                .request({ permissions: ["scripting"], origins: ["<all_urls>"] })
                .then(setCanRead)
                .catch((e: unknown) => setError(String(e)))
            }
          >
            Allow page context for better summaries
          </button>
        )}
        <p className="mb-4 text-sm">
          {canRead
            ? "Page excerpts can be sent to Cliphy to summarize context. Password pages are skipped."
            : "Using titles and saved groupings. Allow page context to include excerpts in summaries."}
        </p>
        <label className="flex gap-3">
          <input
            type="checkbox"
            checked={settings.enabled}
            onChange={(e) => void save({ ...settings, enabled: e.target.checked })}
          />
          Automatically archive idle tabs
        </label>
        <label className="my-3 block">
          After{" "}
          <select
            value={settings.days}
            onChange={(e) => void save({ ...settings, days: Number(e.target.value) })}
          >
            {[1, 3, 7, 14, 30].map((d) => (
              <option key={d} value={d}>
                {d} days
              </option>
            ))}
          </select>{" "}
          without a visit
        </label>
        <p className="text-sm">
          Checked hourly. Active, pinned, playing-audio and private tabs stay open. Archives are
          saved on this browser before any tab closes. Pages with unavailable content retain their
          title and URL; inferred context is not a claim about your intent.
        </p>
        <button
          className="mt-4 rounded bg-neon-600 px-4 py-2 text-white disabled:opacity-50"
          disabled={busy || !settings.enabled}
          onClick={() => void run()}
        >
          {busy ? "Archiving…" : "Archive idle tabs now"}
        </button>
      </section>
      {error && <p role="alert">{error}</p>}
      <input
        className="mb-5 w-full rounded border p-3"
        aria-label="Search archive"
        placeholder="Find a project, page or idea"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {!entries.length && (
        <p>No archived groups yet. Enable cleanup above to start a recoverable history.</p>
      )}
      {entries
        .filter((g) => JSON.stringify(g).toLowerCase().includes(query.toLowerCase()))
        .map((entry) => (
          <section key={entry.id} className="mb-5 rounded-xl border-2 p-5">
            <h2 className="text-xl font-bold">{entry.label}</h2>
            <p className="text-xs">
              Saved {new Date(entry.savedAt).toLocaleString()} · {entry.closedUrls.length} closed /{" "}
              {entry.pages.length} recorded
            </p>
            <p className="my-3">{entry.summary}</p>
            <button
              className="rounded border px-3 py-1"
              onClick={() => void restoreArchive(entry).catch((e: unknown) => setError(String(e)))}
            >
              Restore group
            </button>
            <ul>
              {entry.pages.map((p, i) => (
                <li key={`${p.url}:${i}`} className="mt-4 border-t pt-3">
                  <a href={p.url} target="_blank" rel="noreferrer" className="font-bold underline">
                    {p.title}
                  </a>
                  <p className="text-xs">
                    Opened{" "}
                    {p.openedAt
                      ? new Date(p.openedAt).toLocaleString()
                      : "before tracking (unknown)"}{" "}
                    · Last visited{" "}
                    {p.lastAccessed ? new Date(p.lastAccessed).toLocaleString() : "unknown"}
                  </p>
                  {p.excerpt && <p className="mt-2 text-sm">{p.excerpt}</p>}
                </li>
              ))}
            </ul>
          </section>
        ))}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Archive />);
