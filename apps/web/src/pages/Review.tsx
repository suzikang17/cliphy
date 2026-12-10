import { useEffect, useState } from "react";
import { Link } from "react-router";
import { clipImage, type reviewQueue } from "@cliphy/shared";
import { Nav } from "../components/Nav";
import * as api from "../lib/api";
export function Review() {
  const [items, setItems] = useState<ReturnType<typeof reviewQueue>>([]);
  const [steps, setSteps] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [considered, setConsidered] = useState(0);
  async function load() {
    try {
      const r = await api.getReviewQueue();
      setItems(r.items);
      setConsidered(r.considered);
      setSteps(
        Object.fromEntries(
          r.items.map(({ clip, review }) => [
            clip.id,
            review?.next_step || clip.summaryJson?.actionItems?.[0] || "",
          ]),
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function save(id: string, state: "planned" | "done" | "later") {
    setBusy(id);
    setError("");
    setNotice("");
    try {
      await api.saveReview(id, state, steps[id] ?? "");
      setNotice(
        state === "done"
          ? "Done. Your source stays in the library."
          : state === "later"
            ? "We'll bring it back in a week."
            : "Next step saved. Start with just 15 minutes.",
      );
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  return (
    <main className="mx-auto max-w-3xl px-5 pb-12">
      <Nav />
      <h1 className="text-3xl font-bold">Use what you saved</h1>
      <p className="my-3">
        One small experiment beats another hundred bookmarks. Pick one thing to try, read with a
        purpose, or leave for later.
      </p>
      <p className="text-sm text-(--color-text-muted)">
        Up to three picks from your {considered} most recent completed saves. Your planned steps
        come first, then ideas and actionable clips; older saves break ties.
      </p>
      {error && (
        <p role="alert" className="my-4 text-red-600">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="my-4">
          {notice}
        </p>
      )}
      {loading && <p>Finding a starting point…</p>}
      {!loading && !error && !items.length && (
        <p className="my-8">
          Nothing waiting for a decision. Your saved clips are still in the{" "}
          <Link to="/dashboard" className="underline">
            library
          </Link>
          .
        </p>
      )}
      {items.map(({ clip, reason }) => (
        <article key={clip.id} className="my-6 rounded-xl border-2 p-5">
          <p className="text-xs font-bold uppercase text-neon-600">{reason}</p>
          <h2 className="my-2 text-xl font-bold">
            {clip.videoTitle || clip.excerpt || "Saved idea"}
          </h2>
          {clipImage(clip) && (
            <img src={clipImage(clip)!} alt="" className="mb-3 max-h-48 rounded object-cover" />
          )}
          <p className="mb-3">
            {clip.summaryJson?.summary || clip.excerpt || clip.content?.slice(0, 500)}
          </p>
          <a
            href={
              clip.sourceUrl ||
              (clip.videoId ? `https://youtube.com/watch?v=${clip.videoId}` : `/summary/${clip.id}`)
            }
            target="_blank"
            rel="noreferrer"
            className="underline"
          >
            Read the source
          </a>
          <label className="mt-4 block font-bold" htmlFor={`step-${clip.id}`}>
            What could you test in 15 minutes?
          </label>
          <textarea
            id={`step-${clip.id}`}
            maxLength={1000}
            value={steps[clip.id] ?? ""}
            onChange={(e) => setSteps({ ...steps, [clip.id]: e.target.value })}
            placeholder="For example: write the smallest version of the offer and ask one person about it."
            className="my-2 min-h-24 w-full rounded border p-3"
          />
          <div className="flex flex-wrap gap-2">
            <button
              disabled={busy !== null || !steps[clip.id]?.trim()}
              onClick={() => void save(clip.id, "planned")}
              className="rounded bg-neon-600 px-4 py-2 text-white disabled:opacity-50"
            >
              Make this my next step
            </button>
            <button
              disabled={busy !== null}
              onClick={() => void save(clip.id, "done")}
              className="rounded border px-4 py-2"
            >
              Done / decided
            </button>
            <button
              disabled={busy !== null}
              onClick={() => void save(clip.id, "later")}
              className="rounded border px-4 py-2"
            >
              Next week
            </button>
          </div>
        </article>
      ))}
    </main>
  );
}
