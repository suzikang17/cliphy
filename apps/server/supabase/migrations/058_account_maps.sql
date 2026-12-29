-- apps/server/supabase/migrations/058_account_maps.sql
-- Account maps (ADR 0078): an X account's posts or a YouTube channel's
-- videos, grouped by idea. Library topics: a person's own clips, grouped the
-- same way. Written by the server (secret key); owners read their own rows.

create table if not exists account_maps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  platform text not null check (platform in ('x', 'youtube')),
  handle text not null,
  name text,
  avatar_url text,
  url text not null,
  scope jsonb not null,
  skip_replies boolean not null default true,
  status text not null default 'queued'
    check (status in ('queued', 'fetching', 'reading', 'grouping', 'ready', 'failed')),
  progress text,
  error text,
  item_count integer not null default 0,
  duplicate_count integer not null default 0,
  thesis text,
  ideas jsonb not null default '[]'::jsonb,
  -- What the run spent at Apify, in dollars, as Apify reported it.
  cost_usd numeric(10, 4),
  created_at timestamptz not null default now(),
  ready_at timestamptz
);

create index if not exists account_maps_user_idx on account_maps (user_id, created_at desc);

create table if not exists account_map_items (
  map_id uuid not null references account_maps(id) on delete cascade,
  -- Tweet id or YouTube video id.
  item_id text not null,
  kind text not null check (kind in ('tweet', 'video')),
  url text not null,
  title text,
  -- Tweet text, or the video's short summary once read.
  text text not null default '',
  published_at timestamptz,
  likes integer,
  views bigint,
  duration_seconds integer,
  thumbnail_url text,
  idea_key text,
  -- Videos: whether a transcript was read (false: only the title was).
  has_transcript boolean,
  primary key (map_id, item_id)
);

create index if not exists account_map_items_idea_idx on account_map_items (map_id, idea_key);

create table if not exists library_topics (
  user_id uuid primary key references users(id) on delete cascade,
  status text not null default 'working' check (status in ('working', 'ready', 'failed')),
  topics jsonb not null default '[]'::jsonb,
  error text,
  refreshed_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table account_maps enable row level security;
alter table account_map_items enable row level security;
alter table library_topics enable row level security;

drop policy if exists "owner reads maps" on account_maps;
create policy "owner reads maps" on account_maps for select using (auth.uid() = user_id);
drop policy if exists "owner reads map items" on account_map_items;
create policy "owner reads map items" on account_map_items for select using (
  exists (select 1 from account_maps m where m.id = map_id and m.user_id = auth.uid())
);
drop policy if exists "owner reads topics" on library_topics;
create policy "owner reads topics" on library_topics for select using (auth.uid() = user_id);
