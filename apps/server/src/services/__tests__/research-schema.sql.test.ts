import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { it, expect } from "vitest";
it("creator and review migrations keep rows private to their owner", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role authenticated; create schema auth;
      create function auth.uid() returns uuid language sql as $$ select current_setting('request.jwt.claim.sub',true)::uuid $$;
      create table public.users(id uuid primary key); create table public.clips(id uuid primary key);
      insert into users values ('11111111-1111-1111-1111-111111111111'),('22222222-2222-2222-2222-222222222222');
      insert into clips values ('33333333-3333-3333-3333-333333333333');`);
    for (const file of ["053_creator_dossiers.sql", "054_clip_review.sql"])
      await db.exec(
        readFileSync(path.resolve(__dirname, "../../../supabase/migrations", file), "utf8"),
      );
    await db.exec(`insert into creator_dossiers(id,user_id,platform,handle) values ('44444444-4444-4444-4444-444444444444','11111111-1111-1111-1111-111111111111','x','alex');
      insert into creator_sources values ('44444444-4444-4444-4444-444444444444','123','{"text":"private research"}');
      insert into clip_reviews(user_id,clip_id) values ('11111111-1111-1111-1111-111111111111','33333333-3333-3333-3333-333333333333');
      grant usage on schema public,auth to authenticated; grant select on all tables in schema public to authenticated;
      set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';`);
    for (const table of ["creator_dossiers", "creator_sources", "clip_reviews"])
      expect((await db.query(`select * from ${table}`)).rows).toHaveLength(0);
    await db.exec("set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111'");
    for (const table of ["creator_dossiers", "creator_sources", "clip_reviews"])
      expect((await db.query(`select * from ${table}`)).rows).toHaveLength(1);
  } finally {
    await db.close();
  }
}, 30000);
