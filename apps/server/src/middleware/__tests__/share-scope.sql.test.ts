import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { it, expect } from "vitest";

it("055 lets a key have the share scope, keeps runner, refuses the rest", async () => {
  const db = new PGlite();
  try {
    // api_keys as 045 left it: the scope check added inline (named by Postgres).
    await db.exec(`create table public.api_keys(id serial primary key, name text);
      alter table public.api_keys add column if not exists scope text check (scope in ('runner'));`);
    await db.exec(
      readFileSync(
        path.resolve(__dirname, "../../../supabase/migrations/055_share_key_scope.sql"),
        "utf8",
      ),
    );
    await db.exec(
      `insert into api_keys(name, scope) values ('phone','share'), ('runner','runner'), ('old', null);`,
    );
    expect((await db.query("select count(*)::int as n from api_keys")).rows).toEqual([{ n: 3 }]);
    await expect(
      db.exec(`insert into api_keys(name, scope) values ('x','admin')`),
    ).rejects.toThrow();
    // Running it twice (a retried deploy) is harmless.
    await db.exec(
      readFileSync(
        path.resolve(__dirname, "../../../supabase/migrations/055_share_key_scope.sql"),
        "utf8",
      ),
    );
  } finally {
    await db.close();
  }
}, 30000);
