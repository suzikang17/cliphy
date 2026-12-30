/**
 * Splits a chat answer into what the screen draws: paragraphs and "- "
 * bullets, and inside them plain runs, **bold** runs and source marks [n].
 * A mark whose n has no source is left as the text it was.
 */

export type ChatSegment =
  | { kind: "text"; text: string; bold?: true }
  | { kind: "source"; n: number };

export interface ChatBlock {
  kind: "paragraph" | "bullet";
  segments: ChatSegment[];
}

const BULLET = /^\s*[-•*]\s+/;
const BOLD = /\*\*(.+?)\*\*/g;
/** [1] or [1, 2]. */
const MARK = /\[(\d+(?:\s*,\s*\d+)*)\]/g;

/** Plain or bold text, with its in-range marks pulled out as sources. */
function marks(text: string, sourceCount: number, bold: boolean): ChatSegment[] {
  const out: ChatSegment[] = [];
  const push = (t: string) => {
    if (!t) return;
    const last = out[out.length - 1];
    if (last?.kind === "text" && !!last.bold === bold) last.text += t;
    else out.push(bold ? { kind: "text", text: t, bold: true } : { kind: "text", text: t });
  };
  let at = 0;
  for (const m of text.matchAll(MARK)) {
    const ns = m[1].split(",").map((s) => Number(s.trim()));
    if (!ns.every((n) => Number.isInteger(n) && n >= 1 && n <= sourceCount)) continue;
    push(text.slice(at, m.index));
    for (const n of ns) out.push({ kind: "source", n });
    at = m.index + m[0].length;
  }
  push(text.slice(at));
  return out;
}

/** One line or paragraph's runs. */
export function parseInline(text: string, sourceCount: number): ChatSegment[] {
  const out: ChatSegment[] = [];
  let at = 0;
  for (const m of text.matchAll(BOLD)) {
    out.push(...marks(text.slice(at, m.index), sourceCount, false));
    out.push(...marks(m[1], sourceCount, true));
    at = m.index + m[0].length;
  }
  out.push(...marks(text.slice(at), sourceCount, false));
  // Join neighbours the bold split left apart.
  return out.reduce<ChatSegment[]>((acc, s) => {
    const last = acc[acc.length - 1];
    if (s.kind === "text" && last?.kind === "text" && !!last.bold === !!s.bold) {
      acc[acc.length - 1] = { ...last, text: last.text + s.text };
    } else acc.push(s);
    return acc;
  }, []);
}

/** The answer's blocks. Lines run together into a paragraph until a blank line or a bullet. */
export function parseChatText(text: string, sourceCount: number): ChatBlock[] {
  const blocks: ChatBlock[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length)
      blocks.push({ kind: "paragraph", segments: parseInline(para.join("\n"), sourceCount) });
    para = [];
  };
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flush();
    } else if (BULLET.test(line)) {
      flush();
      blocks.push({ kind: "bullet", segments: parseInline(line.replace(BULLET, ""), sourceCount) });
    } else {
      para.push(line.trim());
    }
  }
  flush();
  return blocks;
}
