-- Columns the server uses that were added to production by hand, so that a new
-- database built from these files has them too. Nothing to do where they exist.
alter table public.clips add column if not exists chat_messages jsonb;
alter table public.podcast_episodes add column if not exists transcript_url text;
