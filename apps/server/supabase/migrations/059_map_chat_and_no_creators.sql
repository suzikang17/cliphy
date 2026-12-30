-- apps/server/supabase/migrations/059_map_chat_and_no_creators.sql
-- A chat with each map's account (ADR 0078), kept on the map. The creator
-- research feature it replaces never ran (no rows): its tables go.

alter table account_maps add column if not exists chat_messages jsonb not null default '[]'::jsonb;

drop table if exists creator_sources;
drop table if exists creator_dossiers;
