-- A Reddit user as a creator (ADR 0084). Posts and comments are map items and
-- clips like any other; a Reddit clip now has Reddit's own id, so a map links
-- a thread already saved, and saving one a map holds adds no second clip.
alter table account_maps drop constraint if exists account_maps_platform_check;
alter table account_maps add constraint account_maps_platform_check
  check (platform in ('x', 'youtube', 'reddit'));
alter table account_map_items drop constraint if exists account_map_items_kind_check;
alter table account_map_items add constraint account_map_items_kind_check
  check (kind in ('tweet', 'video', 'post', 'comment'));

-- 061's, with Reddit: t1_… a comment, t3_… a post (`redditId` in packages/shared).
create or replace function public.clip_external_id(
  p_source_type text, p_video_id text, p_url text
)
returns text
language sql immutable set search_path = ''
as $$
  select case
    when p_source_type = 'youtube' then p_video_id
    when p_source_type = 'tweet' then substring(
      p_url from '(?i)^https?://(?:www\.|mobile\.)?(?:x|twitter)\.com/[^?#]*/status(?:es)?/(\d+)')
    when p_source_type = 'web' then lower(coalesce(
      't1_' || substring(p_url from
        '(?i)^https?://(?:[a-z0-9-]+\.)?reddit\.com/(?:(?:r|u|user)/[^/?#]+/)?comments/[a-z0-9]+/[^/?#]*/([a-z0-9]+)'),
      't3_' || substring(p_url from
        '(?i)^https?://(?:[a-z0-9-]+\.)?reddit\.com/(?:(?:r|u|user)/[^/?#]+/)?comments/([a-z0-9]+)'),
      't3_' || substring(p_url from '(?i)^https?://(?:www\.)?redd\.it/([a-z0-9]+)/?(?:[?#]|$)')))
  end;
$$;

update public.clips
set external_id = public.clip_external_id(source_type, null, source_url)
where source_type = 'web'
  and external_id is null
  and source_url ~* '^https?://([a-z0-9-]+\.)?(reddit\.com|redd\.it)/'
  and public.clip_external_id(source_type, null, source_url) is not null;
