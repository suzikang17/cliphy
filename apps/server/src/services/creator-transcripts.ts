import type { CreatorSource } from "@cliphy/shared";
import { fetchTranscript } from "./transcript.js";
import { researchText, DOSSIER_PROMPT } from "./creator-research.js";

/** One bounded video read; callers batch five per durable job step. */
export async function readCreatorVideo(source: CreatorSource): Promise<CreatorSource> {
  let text = source.text;
  let analysisBasis: "transcript" | "description" = "description";
  let analysisTruncated = false;
  try {
    const captions = await fetchTranscript(source.id, { signal: AbortSignal.timeout(45_000) });
    text = `Description:\n${source.text}\n\nCaptions:\n${captions.text.slice(0, 60_000)}`;
    analysisBasis = "transcript";
    analysisTruncated = captions.truncated || captions.text.length > 60_000;
  } catch {
    /* The report counts and labels metadata-only sources. */
  }
  const analysis = await researchText(
    `${DOSSIER_PROMPT} Make concise notes for this one video. Cite its URL. Preserve concrete advice and resource links. This is not a complete channel verdict.`,
    { ...source, text, analysisBasis, analysisTruncated },
    1200,
  );
  return { ...source, text, analysisBasis, analysisTruncated, analysis };
}
