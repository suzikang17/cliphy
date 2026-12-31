import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

const read = (file: string) =>
  readFileSync(new URL(`../../../supabase/migrations/${file}`, import.meta.url), "utf8");

it("adds following and checks: off for maps already made, daily unless she says otherwise", async () => {
  const db = new PGlite();
  const u = "11111111-1111-1111-1111-111111111111";
  await db.exec(`
    create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create table public.users (id uuid primary key);
    create table public.user_settings (user_id uuid primary key references users(id));
    insert into users values ('${u}');
    insert into user_settings values ('${u}');
  `);
  await db.exec(read("058_account_maps.sql"));
  await db.exec(`insert into account_maps (user_id, platform, handle, url, scope)
      values ('${u}', 'x', 'alex', 'https://x.com/alex', '{}');
    insert into account_map_items (map_id, item_id, kind, url)
      select id, '1', 'tweet', 'https://x.com/alex/status/1' from account_maps;`);
  await db.exec(read("066_creator_checks.sql"));
  await db.exec(read("066_creator_checks.sql")); // run twice, as a retried deploy would
  expect((await db.query("select followed, checked_at from account_maps")).rows).toEqual([
    { followed: false, checked_at: null },
  ]);
  expect((await db.query("select found_at, unseen from account_map_items")).rows).toEqual([
    { found_at: null, unseen: false },
  ]);
  expect((await db.query("select creator_checks from user_settings")).rows).toEqual([
    { creator_checks: "daily" },
  ]);
  await expect(db.exec("update user_settings set creator_checks = 'hourly'")).rejects.toThrow(
    /check constraint/,
  );
}, 30_000);
