-- Checking followed creators for new posts (ADR 0083). A map she follows is
-- read again every day or week, and what is new joins it.
alter table account_maps add column if not exists followed boolean not null default false;
-- The last finished check. Null until the first: the map itself is the last read.
alter table account_maps add column if not exists checked_at timestamptz;

-- Set on what a check found; null on what the map was made from.
alter table account_map_items add column if not exists found_at timestamptz;
-- Found since she last opened the creator.
alter table account_map_items add column if not exists unseen boolean not null default false;

create index if not exists account_maps_followed_idx on account_maps (id) where followed;
create index if not exists account_map_items_unseen_idx on account_map_items (map_id) where unseen;

alter table user_settings add column if not exists creator_checks text not null default 'daily'
  check (creator_checks in ('daily', 'weekly', 'off'));
