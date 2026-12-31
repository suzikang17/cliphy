import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

const sql = readFileSync(
  new URL("../../../supabase/migrations/065_weekly_recaps.sql", import.meta.url),
  "utf8",
);

it("keeps one recap a person a week, which only they can read", async () => {
  const db = new PGlite();
  const [a, b] = ["11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222"];
  await db.exec(`
    create role authenticated;
    create schema auth;
    grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql as
      $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
    create table public.users (id uuid primary key);
    insert into public.users values ('${a}'), ('${b}');
  `);
  await db.exec(sql);
  await db.exec(sql); // run twice, as a retried deploy would
  const put = `insert into weekly_recaps (user_id, week_end, recap) values ($1, '2026-12-27', '{}')`;
  await db.query(put, [a]);
  await db.query(put, [b]);
  await expect(db.query(put, [a])).rejects.toThrow(/duplicate key/);
  await db.exec(`grant select, insert on weekly_recaps to authenticated;
    set app.uid = '${a}'; set role authenticated;`);
  expect((await db.query("select user_id from weekly_recaps")).rows).toEqual([{ user_id: a }]);
  await expect(
    db.query(
      `insert into weekly_recaps (user_id, week_end, recap) values ($1, '2027-01-03', '{}')`,
      [a],
    ),
  ).rejects.toThrow(/row-level security/);
}, 30_000);
