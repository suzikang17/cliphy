import Anthropic from "@anthropic-ai/sdk";
import type { ClipLesson } from "@cliphy/shared";

/**
 * Many saved tweets teach one thing. This finds it, and writes a prompt the
 * reader can paste into Claude to apply it to their own work. Most posts
 * teach nothing (news, jokes, announcements): those get no lesson.
 */

const anthropic = new Anthropic({ timeout: 60_000 });
export const LESSON_MODEL = "claude-sonnet-5-5";

const MAX_LESSON = 600;
const MAX_PROMPT = 2000;

export interface LessonInput {
  title?: string;
  author?: string | null;
  text: string;
}

/** The model's answer, or null when the post teaches nothing or the answer can't be read. */
export function parseLesson(raw: string): ClipLesson | null {
  const jsonText = raw
    .replace(/```json\s*|\s*```/g, "")
    .trim()
    // Anything said around the object is dropped.
    .replace(/^[^{]*/, "")
    .replace(/[^}]*$/, "");
  let parsed: { teaches?: unknown; lesson?: unknown; prompt?: unknown };
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return null;
  }
  if (parsed.teaches !== true) return null;
  const lesson = typeof parsed.lesson === "string" ? parsed.lesson.trim() : "";
  const prompt = typeof parsed.prompt === "string" ? parsed.prompt.trim() : "";
  if (!lesson || !prompt) return null;
  return { lesson: lesson.slice(0, MAX_LESSON), prompt: prompt.slice(0, MAX_PROMPT) };
}

export function lessonRequest(input: LessonInput): string {
  return (
    `Someone saved this post because it might teach them something.\n\n` +
    `Decide whether it teaches one clear, usable lesson (a technique, a principle, ` +
    `a workflow, a mistake to avoid). News, opinions without a method, jokes, ` +
    `announcements and promotions teach nothing.\n\n` +
    `Return ONLY JSON:\n` +
    `{"teaches": boolean, "lesson": string, "prompt": string}\n\n` +
    `- lesson: the lesson in one or two plain sentences, in your own words, under 40 words.\n` +
    `- prompt: a prompt the reader pastes into an AI assistant to apply the lesson ` +
    `to their own work. Write it in the second person to the assistant, name the ` +
    `lesson, and ask about the reader's situation where needed, using ` +
    `[square brackets] for what the reader fills in. Under 120 words.\n` +
    `- When teaches is false, leave lesson and prompt empty.\n\n` +
    `Author: ${input.author ?? ""}\nTitle: ${input.title ?? ""}\n\n` +
    `Post:\n${input.text.slice(0, 12000)}`
  );
}

export async function findLesson(input: LessonInput): Promise<ClipLesson | null> {
  if (!input.text.trim()) return null;
  const res = await anthropic.messages.create({
    model: LESSON_MODEL,
    max_tokens: 800,
    messages: [{ role: "user", content: lessonRequest(input) }],
  });
  const text = res.content.map((b) => ("text" in b ? b.text : "")).join("");
  return parseLesson(text);
}
