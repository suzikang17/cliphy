import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { epic, feature, layer } from "allure-js-commons";

// A clip only a map holds must never show in the Library. Reads go through
// libraryClips(); a file that reads `clips` itself has to say why here.

const SRC = fileURLToPath(new URL("../../", import.meta.url));

const ALLOWED: Record<string, string> = {
  "functions/embed-clip.ts": "one clip by id",
  "functions/extract-clip.ts": "one clip by id; the sweep reads a map's posts too",
  "functions/summarize-video.ts": "one clip by id; any copy of a video's transcript",
  "functions/transcribePodcastEpisode.ts": "inserts a clip",
  "functions/transcribeVoiceNote.ts": "one clip by id",
  "functions/visionClip.ts": "one clip by id",
  "lib/analytics.ts": "one clip by id",
  "lib/library.ts": "the helper itself",
  "routes/admin/summaries.tsx": "one clip by id",
  "routes/clips.ts": "one clip by id; inserts",
  "routes/maps.ts": "embeds whether an item's clip is saved",
  "routes/notes.ts": "notes, which no map holds; inserts",
  "routes/pins.ts": "embeds a pin's clip, and leaves out one that is unsaved",
  "routes/queue.ts": "one clip by id; inserts",
  "routes/review.ts": "one clip by id",
  "routes/summaries.ts": "one clip by id",
  "routes/topics.ts": "inserts a plan",
  "services/auto-tag.ts": "one clip by id",
  "services/imageClip.ts": "inserts a clip",
  "services/map-clips.ts": "a map's clips, saved or not",
  "services/pin-page.ts": "inserts a clip",
  "services/quick-save.ts": "inserts a clip",
  "services/read-in-full.ts": "one clip by id",
  "services/related.ts": "one clip by id",
  "services/remove-clip.ts": "one clip by id, and the unsaved one of the same video",
  "services/save-clip.ts": "one clip by id",
  "services/subscriptions.ts": "inserts a clip",
};

/** Statements that read many clips on purpose, unsaved ones too. */
const READS_UNSAVED: Record<string, string> = {
  "functions/extract-clip.ts": "the sweep: a post left waiting, whoever holds it",
  "functions/summarize-video.ts": "any clip of the same video, for its transcript",
  "services/remove-clip.ts": "the unsaved clip of the same video or post",
  "services/map-clips.ts": "finding the clip of a map's item, saved or not, and transcripts",
  "routes/notes.ts": "the day's note, found by its date",
};

const files = (readdirSync(SRC, { recursive: true }) as string[])
  .filter((f) => /\.tsx?$/.test(f) && !/__tests__|\.test\.|^test\//.test(f))
  .map((f) => relative(SRC, join(SRC, f)));
const source = (file: string) => readFileSync(join(SRC, file), "utf8");
const FROM_CLIPS = /from\(\s*["'`]clips["'`]\s*\)/;
/** A read of another table that embeds the clip it points at: "*, clip:clips(…)". */
const EMBEDS_CLIPS = /["'`][^"'`]*\bclips\(/;
const readsClips = (text: string) => FROM_CLIPS.test(text) || EMBEDS_CLIPS.test(text);

/** The query a `from("clips")` starts, up to the end of its method chain. */
function chains(text: string): string[] {
  return text
    .split(new RegExp(FROM_CLIPS, "g"))
    .slice(1)
    .map((rest) => {
      let depth = 0;
      for (let i = 0; i < rest.length; i++) {
        const c = rest[i];
        if ("([{".includes(c)) depth++;
        else if (")]}".includes(c)) depth--;
        if (depth < 0 || (depth === 0 && (c === ";" || c === ","))) return rest.slice(0, i);
      }
      return rest;
    });
}

describe("library guard", () => {
  it("every file that reads clips directly is listed with its reason", () => {
    layer("unit");
    epic("Library");
    feature("Unsaved clips stay out");
    const found = files.filter((f) => readsClips(source(f))).sort();
    expect(found).toEqual(Object.keys(ALLOWED).sort());
  });

  it("in those files, each query names one clip, writes, or is listed too", () => {
    const loose = files
      .filter((f) => f !== "lib/library.ts")
      .flatMap((f) =>
        chains(source(f))
          .filter((q) => !/\.insert\(|\.eq\(\s*["']id["']/.test(q))
          .map(() => f),
      );
    expect([...new Set(loose)].sort()).toEqual(Object.keys(READS_UNSAVED).sort());
  });
});
