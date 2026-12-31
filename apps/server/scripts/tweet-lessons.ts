/**
 * Pass over saved tweets: find the ones that teach something and give them a
 * lesson and a prompt to apply it (new tweets get one as they are saved).
 *
 * Reads only by default. Pass --apply to write. --limit N stops after N tweets.
 *
 *   SUPABASE_URL=… SUPABASE_SECRET_KEY=… ANTHROPIC_API_KEY=… \
 *     tsx scripts/tweet-lessons.ts [--apply] [--limit 50]
 *
 * Prints clip ids and counts only, never the words of a post.
 */
import { createClient } from "@supabase/supabase-js";
import { findLesson } from "../src/services/lesson.js";
import { tweetWords } from "../src/services/tweetPhotos.js";

const APPLY = process.argv.includes("--apply");
const limitAt = process.argv.indexOf("--limit");
const LIMIT = limitAt > 0 ? Number(process.argv[limitAt + 1]) : Infinity;

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key || !process.env.ANTHROPIC_API_KEY) {
  console.error("SUPABASE_URL, SUPABASE_SECRET_KEY and ANTHROPIC_API_KEY are required.");
  process.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false } });

type Row = {
  id: string;
  author: string | null;
  video_title: string | null;
  content: string | null;
  summary_json: Record<string, unknown> | null;
  source_metadata: Record<string, unknown> | null;
};

async function main() {
  const { data, error } = await supabase
    .from("clips")
    .select("id, author, video_title, content, summary_json, source_metadata")
    .eq("source_type", "tweet")
    .is("deleted_at", null)
    .not("saved_at", "is", null)
    .not("summary_json", "is", null)
    .is("summary_json->lesson", null)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`Could not list tweets: ${error.message}`);
  const rows = ((data ?? []) as Row[]).slice(0, LIMIT);
  console.log(
    `${rows.length} tweet(s) without a lesson. ${APPLY ? "Writing." : "Dry run: nothing is written."}`,
  );

  const tally = { lesson: 0, none: 0, failed: 0 };
  for (const row of rows) {
    try {
      const lesson = await findLesson({
        title: row.video_title ?? undefined,
        author: row.author,
        text: tweetWords(row.content, row.source_metadata?.mediaText),
      });
      if (!lesson) {
        tally.none++;
        continue;
      }
      tally.lesson++;
      console.log(`${row.id}: lesson (${lesson.lesson.length} + ${lesson.prompt.length} chars)`);
      if (APPLY) {
        const { error: writeError } = await supabase
          .from("clips")
          .update({ summary_json: { ...row.summary_json, lesson } })
          .eq("id", row.id);
        if (writeError) throw new Error(writeError.message);
      }
    } catch (err) {
      tally.failed++;
      console.log(`${row.id}: failed (${(err as Error).message})`);
    }
  }
  console.log(
    `Done. ${tally.lesson} with a lesson, ${tally.none} teach nothing, ${tally.failed} failed.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
