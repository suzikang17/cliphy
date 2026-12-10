import { ResearchText } from "../components/ResearchText";
import { useEffect, useRef, useState } from "react";
import type { CreatorDossier, CreatorSource } from "@cliphy/shared";
import { Nav } from "../components/Nav";
import * as api from "../lib/api";

export function Creators() {
  const [list, setList] = useState<CreatorDossier[]>([]);
  const [selected, setSelected] = useState<CreatorDossier | null>(null);
  const [sources, setSources] = useState<CreatorSource[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [platform, setPlatform] = useState<"x" | "youtube">("x");
  const [handle, setHandle] = useState("");
  const [question, setQuestion] = useState("");
  const [answers, setAnswers] = useState<{ question: string; answer: string }[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const selection = useRef<string | null>(null);
  async function load(id: string, offset = 0) {
    const result = await api.getCreatorResearch(id, offset);
    if (selection.current !== id) return;
    setSelected(result.dossier);
    setNext(result.nextOffset);
    setSources((prev) => (offset ? [...prev, ...result.sources] : result.sources));
  }
  useEffect(() => {
    void api
      .listCreatorResearch()
      .then((r) => setList(r.dossiers))
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!selected || ["completed", "failed"].includes(selected.status)) return;
    const timer = setInterval(() => void load(selected.id).catch((e) => setError(e.message)), 5000);
    return () => clearInterval(timer);
  }, [selected?.id, selected?.status]);
  async function choose(d: CreatorDossier) {
    selection.current = d.id;
    setSelected(d);
    setSources([]);
    setAnswers([]);
    setError("");
    try {
      await load(d.id);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { dossier } = await api.startCreatorResearch(platform, handle);
      setList((prev) => [dossier, ...prev]);
      await choose(dossier);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function ask(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    const id = selected.id,
      q = question;
    setBusy(true);
    setError("");
    try {
      const r = await api.askCreatorResearch(id, q, answers);
      if (selection.current === id) {
        setAnswers((a) => [...a, { question: q, answer: r.answer }]);
        setQuestion("");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-5xl px-5 pb-12">
      <Nav />
      <h1 className="text-3xl font-bold">Know the creator</h1>
      <p className="my-3">Find the thesis, useful advice, projects and offers behind a timeline.</p>
      <form onSubmit={start} className="my-6 flex flex-col gap-3 sm:flex-row">
        <select
          aria-label="Platform"
          value={platform}
          onChange={(e) => setPlatform(e.target.value as "x" | "youtube")}
          className="rounded border p-3"
        >
          <option value="x">X / Twitter</option>
          <option value="youtube">YouTube</option>
        </select>
        <input
          aria-label="Creator handle or profile URL"
          required
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
          placeholder="@handle or channel URL"
          className="min-w-0 flex-1 rounded border p-3"
        />
        <button disabled={busy} className="rounded bg-neon-600 px-5 py-3 text-white">
          Research creator
        </button>
      </form>
      <p className="text-sm text-(--color-text-muted)">
        Research runs in the background. X access depends on API history limits. YouTube analysis
        uses available captions, with a description-only fallback when captions cannot be read.
        Community posts are not included. Each brief states its coverage.
      </p>
      {error && (
        <p role="alert" className="my-4 text-red-600">
          {error}
        </p>
      )}
      <div className="my-6 flex flex-wrap gap-2">
        {list.map((d) => (
          <button
            key={d.id}
            onClick={() => void choose(d)}
            aria-pressed={selected?.id === d.id}
            className="rounded border px-3 py-2"
          >
            {d.platform === "x" ? "X" : "YouTube"} · @{d.handle}
          </button>
        ))}
      </div>
      {selected && (
        <section className="rounded-xl border-2 p-5">
          <h2 className="text-2xl font-bold">{selected.profile?.name || selected.handle}</h2>
          <p role="status">
            {selected.status} · {selected.source_count} sources imported
          </p>
          {selected.error && <p role="alert">{selected.error}</p>}
          <p className="my-3 text-sm">{selected.coverage}</p>
          {selected.report && <ResearchText text={selected.report} />}
          {selected.status === "completed" && (
            <>
              <h3 className="text-xl font-bold">Ask this research</h3>
              <form onSubmit={ask} className="my-3 flex gap-2">
                <input
                  required
                  maxLength={2000}
                  aria-label="Question about creator"
                  className="min-w-0 flex-1 rounded border p-3"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Which business idea could I try this week?"
                />
                <button disabled={busy} className="rounded border px-4">
                  Ask
                </button>
              </form>
              {answers.map((a, i) => (
                <div key={i} className="my-4">
                  <h4 className="font-bold">{a.question}</h4>
                  <ResearchText text={a.answer} />
                </div>
              ))}
            </>
          )}
          <h3 className="mt-6 text-xl font-bold">Most popular among imported sources</h3>
          <p className="text-sm">
            {selected.platform === "x" ? "Likes + reposts" : "Views"} at import time.
          </p>
          <ol>
            {sources.map((s) => (
              <li key={s.id} className="my-3 border-t pt-3">
                <a href={s.url} target="_blank" rel="noreferrer" className="font-bold underline">
                  {s.title}
                </a>
                <p className="text-sm">
                  {s.popularity.toLocaleString()} · {s.publishedAt.slice(0, 10)}
                </p>
              </li>
            ))}
          </ol>
          {next !== null && (
            <button
              className="rounded border p-3"
              onClick={() => void load(selected.id, next).catch((e) => setError(e.message))}
            >
              More sources
            </button>
          )}
        </section>
      )}
    </main>
  );
}
