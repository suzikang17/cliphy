import { cut } from "../lib/cut.js";
import Anthropic from "@anthropic-ai/sdk";
import type { LibraryTopic, MapIdea } from "@cliphy/shared";
import { parsePlacement } from "./map-placement.js";

/**
 * Claude's part in maps and topics (ADR 0078): a short note on each video,
 * the grouping of an account's posts into ideas, the grouping of a person's
 * own clips into topics, and a plan written from one topic.
 */

const anthropic = new Anthropic({ timeout: 10 * 60_000 });

/** Notes on single videos: many calls, a short answer each. */
export const NOTE_MODEL = "claude-haiku-5-5";
/** Grouping and plans (the project's summary model). */
export const GROUP_MODEL = "claude-sonnet-5-5";

/** A refused request is re-run on a model the API picks for the refusal. */
const FALLBACK_HEADERS = { "anthropic-beta": "server-side-fallback-2026-07-01" };

type Params = Anthropic.MessageCreateParamsNonStreaming & Record<string, unknown>;

function textOf(msg: Anthropic.Message): string {
  if ((msg.stop_reason as string) === "refusal") throw new Error("Claude declined this request");
  if (msg.stop_reason === "max_tokens")
    throw new Error("Claude's answer ran past its length limit");
  return msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
}

export async function ask(params: Params, fallback: boolean): Promise<string> {
  const stream = anthropic.messages.stream(
    params as unknown as Anthropic.MessageStreamParams,
    fallback ? { headers: FALLBACK_HEADERS } : undefined,
  );
  return textOf(await stream.finalMessage());
}

export function jsonFormat(schema: object) {
  return { format: { type: "json_schema", schema } };
}

/** The object in an answer, with any text around it dropped. */
export function readJson(raw: string): unknown {
  const s = raw.replace(/```json\s*|\s*```/g, "").trim();
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start < 0 || end < start) return null;
  try {
    return JSON.parse(s.slice(start, end + 1));
  } catch {
    return null;
  }
}

export const str = (v: unknown, max: number) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";
const ints = (v: unknown) =>
  Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n)) : [];

// ── One video ───────────────────────────────────────────────────────────

const NOTE_SYSTEM = `You write a short note on one YouTube video for a map of its channel.
In 3 to 5 plain sentences, say what the video argues or teaches: its main claim, the specific methods, numbers, or examples it gives, and who it is for. Name concrete things (tools, prices, business types, the guest's name). Start with the claim itself, never with "This video" or "In this episode". No lists, no quotes around the note.`;

export async function videoNote(title: string, transcript: string): Promise<string> {
  const text = await ask(
    {
      model: NOTE_MODEL,
      max_tokens: 2000,
      system: NOTE_SYSTEM,
      output_config: { effort: "low" },
      messages: [{ role: "user", content: `Title: ${title}\n\nTranscript:\n${transcript}` }],
    },
    false,
  );
  return cut(text.trim(), 1500);
}

// ── An account's ideas ──────────────────────────────────────────────────

export interface GroupInput {
  /** Shown in the prompt as [n], counted from 1. */
  ref: number;
  title: string | null;
  text: string;
  likes: number | null;
  views: number | null;
}

export interface MapGrouping {
  thesis: string;
  ideas: MapIdea[];
  /** ref → idea key. */
  assignment: Map<number, string>;
  /** Idea key → refs chosen to start with, with why. */
  startRefs: Map<string, { ref: number; why: string }[]>;
}

const MAP_SYSTEM = `You map what one creator says across many of their posts or videos, so a reader can see the creator's thinking at a glance and know what to read first.

You get numbered items, each marked [n]. Write:
- thesis: one or two sentences: the main argument the creator keeps making across these items, in plain words, as a claim (not "this account talks about…").
- ideas: the 3 to 8 recurring ideas behind the thesis, biggest first. Each idea:
  - title: 2 to 5 words.
  - point: the idea as one sentence the creator would agree with.
  - mainPoints: 3 to 5 specific claims or methods from the items, one sentence each. Concrete over generic.
  - items: the numbers of every item that belongs to this idea. Each item goes in at most one idea.
  - aside: false.
  - startWith: 1 to 3 items to read or watch first, with a short reason (under 15 words) each. Prefer the clearest and most complete; popularity counts a little.
  - tryIt: a prompt the reader can paste into Claude to apply this idea to their own situation, with [square brackets] for what they fill in. Empty string when the idea isn't something to act on.
- Then, as separate ideas with aside: true, up to 2 groups of items that are off the thesis (news commentary, personal posts, promotions). Their tryIt is empty.
Items that fit nothing can be left out. Write in the creator's terms, not marketing language.`;

const MAP_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["thesis", "ideas"],
  properties: {
    thesis: { type: "string" },
    ideas: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "point", "mainPoints", "items", "aside", "startWith", "tryIt"],
        properties: {
          title: { type: "string" },
          point: { type: "string" },
          mainPoints: { type: "array", items: { type: "string" } },
          items: { type: "array", items: { type: "integer" } },
          aside: { type: "boolean" },
          startWith: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["item", "why"],
              properties: { item: { type: "integer" }, why: { type: "string" } },
            },
          },
          tryIt: { type: "string" },
        },
      },
    },
  },
};

/** Characters of items one prompt takes: about 150,000 tokens. */
const ITEMS_ROOM = 600_000;
const ITEM_CAPS = [20_000, 10_000, 6000, 4000, 2500, 1500, 1000, 700];

/** The most of one item to send, so that whole threads fit: the longest are shortened first. */
function itemCap(lengths: number[], most: number): number {
  const caps = ITEM_CAPS.filter((c) => c <= most);
  return (
    caps.find((cap) => lengths.reduce((n, l) => n + Math.min(l, cap), 0) <= ITEMS_ROOM) ??
    caps[caps.length - 1]
  );
}

export function mapRequest(name: string, kind: "posts" | "videos", items: GroupInput[]): string {
  const cap = itemCap(
    items.map((i) => i.text.length),
    6000,
  );
  const lines = items.map((i) => {
    const stats = [
      i.likes != null ? `${i.likes} likes` : "",
      i.views != null ? `${i.views} views` : "",
    ]
      .filter(Boolean)
      .join(", ");
    const head = i.title ? `${i.title}: ` : "";
    const body = `${head}${i.text}`.replace(/\s+/g, " ").slice(0, cap);
    return `[${i.ref}]${stats ? ` (${stats})` : ""} ${body}`;
  });
  return `${items.length} ${kind} by ${name}:\n\n${lines.join("\n")}`;
}

/** The model's map, kept to items that exist, each in one idea. Null when it can't be read. */
export function parseMapGrouping(raw: string, refCount: number): MapGrouping | null {
  const d = readJson(raw) as { thesis?: unknown; ideas?: unknown } | null;
  if (!d || !Array.isArray(d.ideas)) return null;
  const thesis = str(d.thesis, 600);
  const assignment = new Map<number, string>();
  const startRefs = new Map<string, { ref: number; why: string }[]>();
  const ideas: MapIdea[] = [];
  const valid = (n: number) => n >= 1 && n <= refCount;

  const list = (d.ideas as Record<string, unknown>[]).filter((i) => i && typeof i === "object");
  // Ideas on the thesis come first, then the asides.
  list.sort((a, b) => Number(a.aside === true) - Number(b.aside === true));
  for (const i of list) {
    const title = str(i.title, 80);
    if (!title) continue;
    const key = `i${ideas.length + 1}`;
    const mine = [...new Set(ints(i.items))].filter((n) => valid(n) && !assignment.has(n));
    if (mine.length === 0) continue;
    for (const n of mine) assignment.set(n, key);
    const own = new Set(mine);
    const starts = (Array.isArray(i.startWith) ? i.startWith : [])
      .map((s: { item?: unknown; why?: unknown }) => ({
        ref: Number(s?.item),
        why: str(s?.why, 160),
      }))
      .filter((s) => own.has(s.ref))
      .slice(0, 3);
    startRefs.set(key, starts);
    const aside = i.aside === true;
    ideas.push({
      key,
      title,
      point: str(i.point, 300),
      mainPoints: (Array.isArray(i.mainPoints) ? i.mainPoints : [])
        .map((p) => str(p, 300))
        .filter(Boolean)
        .slice(0, 6),
      itemCount: mine.length,
      aside,
      startWith: [],
      tryIt: aside ? null : str(i.tryIt, 2000) || null,
    });
  }
  if (!thesis || ideas.length === 0) return null;
  return { thesis, ideas, assignment, startRefs };
}

export async function groupAccount(
  name: string,
  kind: "posts" | "videos",
  items: GroupInput[],
): Promise<MapGrouping> {
  const raw = await ask(
    {
      model: GROUP_MODEL,
      max_tokens: 64000,
      system: MAP_SYSTEM,
      output_config: { effort: "medium", ...jsonFormat(MAP_SCHEMA) },
      fallbacks: "default",
      messages: [{ role: "user", content: mapRequest(name, kind, items) }],
    },
    true,
  );
  const grouping = parseMapGrouping(raw, items.length);
  if (!grouping) throw new Error("Claude's map could not be read");
  return grouping;
}

// ── New posts of a mapped account ───────────────────────────────────────

const PLACE_SYSTEM = `A creator's posts have been grouped into ideas. You get those ideas, each with its key, and some new posts or videos by the same creator, each marked [n].
For every new item, give the key of the one idea it belongs to: the idea it argues, teaches or is an example of. Give "none" when it belongs to none of them; don't force a fit.`;

/** Which idea each new item belongs to, by its ref. Items that fit none are left out. */
export async function placeItems(
  name: string,
  kind: "posts" | "videos",
  ideas: Pick<MapIdea, "key" | "title" | "point">[],
  items: GroupInput[],
): Promise<Map<number, string>> {
  const keys = ideas.map((i) => i.key);
  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["items"],
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["item", "idea"],
          properties: {
            item: { type: "integer" },
            idea: { type: "string", enum: [...keys, "none"] },
          },
        },
      },
    },
  };
  const raw = await ask(
    {
      model: NOTE_MODEL,
      max_tokens: 8000,
      system: PLACE_SYSTEM,
      output_config: { effort: "low", ...jsonFormat(schema) },
      messages: [
        {
          role: "user",
          content: `Ideas:\n${ideas.map((i) => `${i.key}: ${i.title}. ${i.point}`).join("\n")}\n\nNew ${mapRequest(name, kind, items)}`,
        },
      ],
    },
    false,
  );
  return parsePlacement(raw, items.length, new Set(keys));
}

// ── A person's own clips ────────────────────────────────────────────────

export interface ClipInput {
  ref: number;
  kind: string;
  title: string;
  author: string | null;
  text: string;
}

export type TopicDraft = Omit<
  LibraryTopic,
  "clipIds" | "clipCount" | "newCount" | "lessonCount" | "key"
> & {
  refs: number[];
};

const TOPICS_SYSTEM = `You group the things one person saved (videos, posts, articles, notes) into the topics they keep coming back to, so they can use what they've collected.

You get numbered clips, each marked [n]. Return 3 to 12 topics, biggest first, each with at least 3 clips:
- title: 2 to 5 words, the subject in the person's terms.
- summary: 2 or 3 sentences: what these clips say together (the shared advice, method or argument), not a list of what they are.
- agree: one sentence on what most of the clips agree on, or "" when there is nothing clear.
- differ: one sentence on where the clips disagree or take different approaches, or "".
- clips: the numbers of the clips in this topic. Each clip goes in at most one topic; clips that fit nothing can be left out.`;

const TOPICS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["topics"],
  properties: {
    topics: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "summary", "agree", "differ", "clips"],
        properties: {
          title: { type: "string" },
          summary: { type: "string" },
          agree: { type: "string" },
          differ: { type: "string" },
          clips: { type: "array", items: { type: "integer" } },
        },
      },
    },
  },
};

export function topicsRequest(clips: ClipInput[]): string {
  const lines = clips.map((c) => {
    const by = c.author ? ` · ${c.author}` : "";
    const body = `${c.title}${c.text ? `: ${c.text}` : ""}`.replace(/\s+/g, " ").slice(0, 500);
    return `[${c.ref}] (${c.kind}${by}) ${body}`;
  });
  return `${clips.length} saved clips:\n\n${lines.join("\n")}`;
}

export function parseTopics(raw: string, refCount: number): TopicDraft[] | null {
  const d = readJson(raw) as { topics?: unknown } | null;
  if (!d || !Array.isArray(d.topics)) return null;
  const used = new Set<number>();
  const out: TopicDraft[] = [];
  for (const t of d.topics as Record<string, unknown>[]) {
    const title = str(t?.title, 80);
    const refs = [...new Set(ints(t?.clips))].filter(
      (n) => n >= 1 && n <= refCount && !used.has(n),
    );
    if (!title || refs.length < 2) continue;
    refs.forEach((n) => used.add(n));
    out.push({
      title,
      summary: str(t.summary, 800),
      agree: str(t.agree, 300) || null,
      differ: str(t.differ, 300) || null,
      refs,
    });
  }
  return out.length ? out : null;
}

export async function groupClips(clips: ClipInput[]): Promise<TopicDraft[]> {
  const raw = await ask(
    {
      model: GROUP_MODEL,
      max_tokens: 32000,
      system: TOPICS_SYSTEM,
      output_config: { effort: "medium", ...jsonFormat(TOPICS_SCHEMA) },
      fallbacks: "default",
      messages: [{ role: "user", content: topicsRequest(clips) }],
    },
    true,
  );
  const topics = parseTopics(raw, clips.length);
  if (!topics) throw new Error("Claude's topics could not be read");
  return topics;
}

// ── A plan from one topic ───────────────────────────────────────────────

const PLAN_SYSTEM = `You turn what one person has saved on a topic into a plan they can follow.
Using only the clips given (their advice, methods and examples), write a short practical plan in Markdown:
- a one-line goal,
- 4 to 8 numbered steps, each a concrete action with the reason or method from the clips,
- a short "Where the clips differ" note only if they disagree on something that changes the plan.
Where a step depends on the person's own situation, put what they should decide in [square brackets]. No preamble.`;

export async function writePlan(topic: string, clips: ClipInput[]): Promise<string> {
  const text = await ask(
    {
      model: GROUP_MODEL,
      max_tokens: 16000,
      system: PLAN_SYSTEM,
      output_config: { effort: "medium" },
      fallbacks: "default",
      messages: [{ role: "user", content: `Topic: ${topic}\n\n${topicsRequest(clips)}` }],
    },
    true,
  );
  return text.trim();
}

// ── Asking a map's account ──────────────────────────────────────────────

export interface ChatItem {
  ref: number;
  title: string | null;
  text: string;
  publishedAt: string | null;
}

const CHAT_SYSTEM = `You answer questions about one creator, using only their own posts or videos given below. Each item is marked [n].
- Answer from what the creator actually said. Cite the items you draw on with their marks, like [12] or [3][40], right after the sentence they support.
- When the items don't cover the question, say so plainly and say what they do cover. Don't fill gaps from general knowledge about the person.
- Where the creator changed their mind or contradicts themselves, say so with both items cited.
- Keep answers short: a few sentences or a short list. Plain words.`;

export function chatContext(
  name: string,
  thesis: string | null,
  ideas: MapIdea[],
  items: ChatItem[],
): string {
  const ideaLines = ideas.map((i) => `- ${i.title}: ${i.point}`).join("\n");
  const cap = itemCap(
    items.map((i) => i.text.length),
    20_000,
  );
  const itemLines = items
    .map((i) => {
      const date = i.publishedAt ? ` (${i.publishedAt.slice(0, 10)})` : "";
      const head = i.title ? `${i.title}: ` : "";
      return `[${i.ref}]${date} ${head}${i.text.slice(0, cap)}`.replace(/\s+/g, " ");
    })
    .join("\n");
  return `Creator: ${name}\n\nTheir thesis, as mapped: ${thesis ?? "(none)"}\n\nTheir main ideas:\n${ideaLines}\n\nTheir items:\n${itemLines}`;
}

/**
 * An answer's [n] marks (item refs) renumbered [1], [2]… in order of first
 * use, with the items they point to. Marks for items that don't exist are dropped.
 */
export function renumberSources(text: string, refCount: number): { text: string; refs: number[] } {
  const refs: number[] = [];
  const out = text.replace(/\[(\d+)\]/g, (_, d: string) => {
    const n = Number(d);
    if (n < 1 || n > refCount) return "";
    let k = refs.indexOf(n);
    if (k < 0) k = refs.push(n) - 1;
    return `[${k + 1}]`;
  });
  return { text: out.replace(/[ \t]+([.,;:])/g, "$1").trim(), refs };
}

/** A stored answer with its [k] marks put back as item refs, for replaying the history. */
export function restoreRefs(text: string, sourceRefs: (number | undefined)[]): string {
  return text.replace(/\[(\d+)\]/g, (m, d: string) => {
    const ref = sourceRefs[Number(d) - 1];
    return ref ? `[${ref}]` : "";
  });
}

export async function askAccount(
  context: string,
  history: { role: "user" | "assistant"; text: string }[],
  question: string,
): Promise<string> {
  const text = await ask(
    {
      model: GROUP_MODEL,
      max_tokens: 16000,
      system: [
        { type: "text", text: CHAT_SYSTEM },
        // The account's items change only when the map is rebuilt: cached across questions.
        { type: "text", text: context, cache_control: { type: "ephemeral" } },
      ],
      output_config: { effort: "medium" },
      fallbacks: "default",
      messages: [
        ...history.map((m) => ({ role: m.role, content: m.text })),
        { role: "user" as const, content: question },
      ],
    },
    true,
  );
  return text.trim();
}
