import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { redditId } from "@cliphy/shared";
import { expect, it } from "vitest";
import { externalIdOf } from "../../lib/externalId.js";

const read = (file: string) =>
  readFileSync(new URL(`../../../supabase/migrations/${file}`, import.meta.url), "utf8");

const LINKS: [string, string | null][] = [
  ["https://www.reddit.com/r/Pottery/comments/abc123/first_kiln/", "t3_abc123"],
  ["https://www.reddit.com/user/maren/comments/abc123/hello/", "t3_abc123"],
  ["https://redd.it/abc123", "t3_abc123"],
  ["https://www.reddit.com/r/Pottery/comments/abc123/first_kiln/k9x/", "t1_k9x"],
  ["https://www.reddit.com/r/Pottery/comments/abc123/comment/k9x/", "t1_k9x"],
  ["https://www.reddit.com/r/Pottery/s/QwErTy", null],
  ["https://www.reddit.com/r/Pottery/", null],
  ["https://example.com/r/a/comments/abc123/x/", null],
];

it("a Reddit post and a comment have their own ids, the same in the app and the database", async () => {
  const db = new PGlite();
  const u = "11111111-1111-1111-1111-111111111111";
  await db.exec(`
    create table account_maps (platform text constraint account_maps_platform_check check (platform in ('x', 'youtube')));
    create table account_map_items (kind text constraint account_map_items_kind_check check (kind in ('tweet', 'video')));
    create table clips (id serial, user_id uuid, source_type text, source_url text, youtube_video_id text, external_id text);
    insert into clips (user_id, source_type, source_url) values
      ('${u}', 'web', 'https://www.reddit.com/r/Pottery/comments/abc123/first_kiln/'),
      ('${u}', 'web', 'https://example.com/a');`);
  await db.exec(read("067_reddit_creators.sql"));
  await db.exec(read("067_reddit_creators.sql")); // run twice, as a retried deploy would

  for (const [url, id] of LINKS) {
    const { rows } = await db.query<{ id: string | null }>(
      "select clip_external_id('web', null, $1) id",
      [url],
    );
    expect([url, rows[0].id, redditId(url), externalIdOf("web", url)]).toEqual([url, id, id, id]);
  }
  const x = await db.query(
    "select clip_external_id('tweet', null, 'https://x.com/a/status/12') id",
  );
  expect(x.rows).toEqual([{ id: "12" }]);
  // A thread saved before this is known by its id too.
  expect((await db.query("select external_id from clips order by id")).rows).toEqual([
    { external_id: "t3_abc123" },
    { external_id: null },
  ]);
  await db.exec(
    "insert into account_maps values ('reddit'); insert into account_map_items values ('post'), ('comment')",
  );
  await expect(db.exec("insert into account_maps values ('tiktok')")).rejects.toThrow(/check/);
}, 30_000);
