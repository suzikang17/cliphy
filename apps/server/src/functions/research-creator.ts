import { readCreatorVideo } from "../services/creator-transcripts.js";
import { inngest } from "../lib/inngest.js";
import { supabase } from "../lib/supabase.js";
import {
  creatorPage,
  resolveCreator,
  researchText,
  DOSSIER_PROMPT,
  type CreatorPlatform,
} from "../services/creator-research.js";

export const researchCreator = inngest.createFunction(
  {
    id: "research-creator",
    retries: 2,
    concurrency: { limit: 1, key: "event.data.userId" },
    triggers: [{ event: "creator/research.requested" }],
    onFailure: async ({ event }) => {
      const { dossierId, userId } = event.data.event.data as { dossierId: string; userId: string };
      await supabase
        .from("creator_dossiers")
        .update({
          status: "failed",
          error:
            "Research stopped. Check provider access or quota and start a new research run. Imported sources are still available.",
        })
        .eq("id", dossierId)
        .eq("user_id", userId);
    },
  },
  async ({ event, step }) => {
    const { dossierId, userId } = event.data as { dossierId: string; userId: string };
    const dossier = await step.run("load", async () => {
      const { data, error } = await supabase
        .from("creator_dossiers")
        .select("platform,handle")
        .eq("id", dossierId)
        .eq("user_id", userId)
        .single();
      if (error || !data) throw new Error("Research not found");
      return data as { platform: CreatorPlatform; handle: string };
    });
    const profile = await step.run("profile", () =>
      resolveCreator(dossier.platform, dossier.handle),
    );
    await step.run("start", async () => {
      const { error } = await supabase
        .from("creator_dossiers")
        .update({ profile, status: "importing" })
        .eq("id", dossierId);
      if (error) throw error;
    });
    let cursor: string | undefined;
    let count = 0;
    const notes: string[] = [];
    let captioned = 0;
    let truncated = 0;
    const pageLimit = dossier.platform === "youtube" ? 50 : 100;
    const seen = new Set<string>();
    const sourceIds = new Set<string>();
    // Explicit work ceiling, reported as partial coverage instead of silently claiming completeness.
    for (let page = 0; page < pageLimit; page++) {
      const batch = await step.run(`page-${page}`, async () => {
        const result = await creatorPage(dossier.platform, profile, cursor);
        if (result.sources.length) {
          const { error } = await supabase.from("creator_sources").upsert(
            result.sources.map((data) => ({ dossier_id: dossierId, source_id: data.id, data })),
            { onConflict: "dossier_id,source_id" },
          );
          if (error) throw error;
        }
        return result;
      });
      const uniqueSources = batch.sources.filter((s) => !sourceIds.has(s.id));
      for (const source of uniqueSources) sourceIds.add(source.id);
      count = sourceIds.size;
      let evidence = uniqueSources.map((s) => ({ ...s, text: s.text.slice(0, 5000) }));
      if (dossier.platform === "youtube") {
        const videoNotes: typeof evidence = [];
        for (let i = 0; i < uniqueSources.length; i += 5) {
          const videos = uniqueSources.slice(i, i + 5);
          const enriched = await step.run(`captions-${page}-${i}`, async () => {
            const sources = await Promise.all(videos.map(readCreatorVideo));
            const { error } = await supabase.from("creator_sources").upsert(
              sources.map((data) => ({ dossier_id: dossierId, source_id: data.id, data })),
              { onConflict: "dossier_id,source_id" },
            );
            if (error) throw error;
            // Never send full transcripts through the orchestration state.
            return sources.map((source) => ({
              ...source,
              text: source.analysis ?? source.text.slice(0, 5000),
            }));
          });
          captioned += enriched.filter((s) => s.analysisBasis === "transcript").length;
          truncated += enriched.filter((s) => s.analysisTruncated).length;
          videoNotes.push(...enriched);
        }
        evidence = videoNotes;
      }
      if (uniqueSources.length)
        notes.push(
          await step.run(`notes-${page}`, () =>
            researchText(
              `${DOSSIER_PROMPT} This is one batch, so keep concise source-linked notes for later synthesis, not a complete verdict.`,
              evidence,
            ),
          ),
        );
      await step.run(`progress-${page}`, async () => {
        const { error } = await supabase
          .from("creator_dossiers")
          .update({ source_count: count })
          .eq("id", dossierId);
        if (error) throw error;
      });
      cursor = batch.next;
      if (!cursor) break;
      if (seen.has(cursor)) throw new Error("Provider repeated a pagination cursor");
      seen.add(cursor);
    }
    const coverage = `${count} public ${dossier.platform === "x" ? "posts available through the X user timeline API (provider history limits apply; deleted and private posts unavailable)" : `upload records; ${captioned} with captions, ${count - captioned} analyzed from descriptions only, ${truncated} with shortened captions. Community posts are not included.`} ${cursor ? `Stopped at the ${pageLimit}-page work limit; history is partial.` : "Reached the end returned by the provider; this does not establish complete lifetime history."} Popularity is measured within imported sources. X text/descriptions are capped at 5,000 characters; available captions at 60,000 characters per video.`;
    await step.run("analyzing", async () => {
      const { error } = await supabase
        .from("creator_dossiers")
        .update({ status: "analyzing", coverage })
        .eq("id", dossierId);
      if (error) throw error;
    });
    let reduced = notes;
    let level = 0;
    while (reduced.length > 8) {
      const next: string[] = [];
      for (let i = 0; i < reduced.length; i += 8) {
        const group = reduced.slice(i, i + 8);
        next.push(
          await step.run(`reduce-${level}-${i}`, () =>
            researchText(
              `${DOSSIER_PROMPT} Combine these partial research notes. Preserve concrete resource links and citations.`,
              group,
            ),
          ),
        );
      }
      reduced = next;
      level++;
    }
    const report = await step.run("brief", () =>
      researchText(DOSSIER_PROMPT, { profile, coverage, notes: reduced }),
    );
    await step.run("complete", async () => {
      const { error } = await supabase
        .from("creator_dossiers")
        .update({ status: "completed", report, coverage, source_count: count })
        .eq("id", dossierId);
      if (error) throw error;
    });
    return { dossierId, count };
  },
);
