-- Maps built before their items were clips (ADR 0080): give each item one, as
-- a new build does (services/map-clips.ts linkClips). Runs only once the
-- Worker that keeps unsaved clips out of the Library is live.

insert into public.clips (
  user_id, source_type, saved_at, status, summary_language, published_at, created_at,
  youtube_video_id, video_url, video_title, video_channel, video_duration_seconds,
  source_url, author, content, excerpt, hero_image_url, source_metadata
)
select distinct on (m.user_id, m.platform, i.item_id)
  m.user_id,
  case when v.yes then 'youtube' else 'tweet' end,
  null, 'completed', coalesce(s.summary_language, 'en'), i.published_at, m.created_at,
  case when v.yes then i.item_id end,
  case when v.yes then 'https://www.youtube.com/watch?v=' || i.item_id end,
  case when v.yes then i.title
       when m.name is not null then m.name || ' (@' || m.handle || ')'
       else '@' || m.handle end,
  case when v.yes then m.name end,
  case when v.yes then i.duration_seconds end,
  case when v.yes then null
       when public.clip_external_id('tweet', null, i.url) = i.item_id then i.url
       else 'https://x.com/' || m.handle || '/status/' || i.item_id end,
  case when not v.yes then m.handle end,
  case when not v.yes then i.text end,
  case when not v.yes then left(i.text, 200) end,
  case when not v.yes then i.thumbnail_url end,
  case when v.yes then
    case when m.avatar_url is not null then jsonb_build_object('channelAvatarUrl', m.avatar_url) end
  else jsonb_strip_nulls(jsonb_build_object(
    'handle', m.handle, 'avatarUrl', m.avatar_url, 'likeCount', i.likes)) end
from public.account_map_items i
join public.account_maps m on m.id = i.map_id
cross join lateral (select m.platform = 'youtube' as yes) v
left join public.user_settings s on s.user_id = m.user_id
where i.clip_id is null
  and not exists (
    select 1 from public.clips c
    where c.user_id = m.user_id
      and c.source_type = case when v.yes then 'youtube' else 'tweet' end
      and c.external_id = i.item_id
      and c.deleted_at is null)
order by m.user_id, m.platform, i.item_id, m.created_at desc
on conflict do nothing;

update public.account_map_items i
set clip_id = (
  select c.id from public.clips c
  where c.user_id = m.user_id
    and c.source_type = case when m.platform = 'youtube' then 'youtube' else 'tweet' end
    and c.external_id = i.item_id
    and c.deleted_at is null
  order by c.saved_at desc nulls last
  limit 1)
from public.account_maps m
where m.id = i.map_id and i.clip_id is null;
