-- Map items are clips (ADR 0080). A clip with no saved_at was found by a map
-- and not saved: it stays out of the Library, search, tags and counts.
--
-- Only adds: the Worker that was live before this keeps working after it.

-- 1. When a clip was saved. Existing clips keep their place in the Library;
--    an insert that says nothing about it is a save, as every insert was.
alter table public.clips add column if not exists saved_at timestamptz;
update public.clips set saved_at = created_at where saved_at is null;
alter table public.clips alter column saved_at set default now();

comment on column public.clips.saved_at is
  'When the person saved it. Null: only a map holds it; keep it out of the Library.';

-- 2. The video's or post's own id, so a link in any form finds the clip.
alter table public.clips add column if not exists external_id text;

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
  end;
$$;

create or replace function public.set_clip_external_id()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.external_id := coalesce(
    public.clip_external_id(new.source_type, new.youtube_video_id, new.source_url),
    new.external_id);
  return new;
end;
$$;

update public.clips
set external_id = public.clip_external_id(source_type, youtube_video_id, source_url)
where external_id is null and source_type in ('youtube', 'tweet');

drop trigger if exists clips_external_id on public.clips;
create trigger clips_external_id
  before insert or update of source_type, youtube_video_id, source_url on public.clips
  for each row execute function public.set_clip_external_id();

-- One unsaved clip for each video or post, however many maps find it.
create unique index if not exists clips_unsaved_external_uniq
  on public.clips (user_id, source_type, external_id)
  where saved_at is null and deleted_at is null;
create index if not exists clips_external_idx
  on public.clips (source_type, external_id) where external_id is not null;
create index if not exists clips_saved_idx
  on public.clips (user_id, saved_at desc) where saved_at is not null and deleted_at is null;

-- 3. A map's item points at its clip.
alter table public.account_map_items
  add column if not exists clip_id uuid references public.clips (id) on delete set null;
create index if not exists account_map_items_clip_idx on public.account_map_items (clip_id);

-- 4. Saving what a map already holds.
create or replace function public.save_unsaved_clip(
  p_user_id uuid, p_source_type text, p_external_id text
)
returns setof public.clips
language sql security definer set search_path = ''
as $$
  update public.clips
  set saved_at = now()
  where user_id = p_user_id
    and source_type = p_source_type
    and external_id = p_external_id
    and saved_at is null
    and deleted_at is null
  returning *;
$$;

-- 5. enqueue_video (049): the same, with that first. The duplicate window
--    counts from the save, and what is ahead in the queue is saved clips.
create or replace function public.enqueue_video(
  p_user_id uuid,
  p_video_id text,
  p_video_url text,
  p_video_title text,
  p_video_channel text,
  p_duration_seconds integer,
  p_limits jsonb,
  p_window_seconds integer,
  p_want_position boolean default false
)
returns jsonb
language plpgsql
security definer set search_path = ''
as $$
declare
  v_plan text;
  v_bonus integer;
  v_limit integer;
  v_language text;
  v_row public.clips;
  v_position integer := 1;
begin
  -- A map already holds this video for them: saving it is marking it saved.
  -- Not counted, so never refused at the month's limit.
  select * into v_row
  from public.save_unsaved_clip(p_user_id, 'youtube', p_video_id);
  if v_row.id is not null then
    return jsonb_build_object('outcome', 'promoted', 'row', to_jsonb(v_row), 'position', 1);
  end if;

  -- Same user, same video, still active, queued within the window: the share
  -- sheet firing twice, not a wish to summarize it again.
  if exists (
    select 1
    from public.clips
    where user_id = p_user_id
      and youtube_video_id = p_video_id
      and status <> 'failed'
      and deleted_at is null
      and saved_at >= now() - make_interval(secs => p_window_seconds)
  ) then
    return jsonb_build_object('outcome', 'duplicate');
  end if;

  select plan, monthly_limit_bonus
  into v_plan, v_bonus
  from public.users
  where id = p_user_id;
  v_plan := coalesce(v_plan, 'free');
  -- Effective monthly cap = plan limit + recurring admin bonus.
  v_limit := coalesce((p_limits ->> v_plan)::integer, (p_limits ->> 'free')::integer)
    + coalesce(v_bonus, 0);

  select summary_language
  into v_language
  from public.user_settings
  where user_id = p_user_id;

  -- The count and the insert stand or fall together: if the insert loses a
  -- race to a concurrent share of the same video (the unique index on user,
  -- video and bucket), the count taken just above is undone with it.
  begin
    if not public.increment_monthly_count(p_user_id, v_limit) then
      return jsonb_build_object('outcome', 'limited', 'limit', v_limit, 'plan', v_plan);
    end if;

    insert into public.clips (
      user_id,
      youtube_video_id,
      video_title,
      video_channel,
      video_duration_seconds,
      video_url,
      summary_language,
      status,
      dedup_bucket
    )
    values (
      p_user_id,
      p_video_id,
      nullif(p_video_title, ''),
      nullif(p_video_channel, ''),
      p_duration_seconds,
      p_video_url,
      coalesce(v_language, 'en'),
      'pending',
      floor(extract(epoch from now()) / p_window_seconds)::bigint
    )
    returning * into v_row;
  exception
    when unique_violation then
      return jsonb_build_object('outcome', 'duplicate');
  end;

  -- Items of this user's still waiting that were queued before this one.
  if p_want_position then
    select count(*) + 1
    into v_position
    from public.clips
    where user_id = p_user_id
      and saved_at is not null
      and status in ('pending', 'processing')
      and created_at < v_row.created_at;
  end if;

  return jsonb_build_object('outcome', 'ok', 'row', to_jsonb(v_row), 'position', v_position);
end;
$$;

-- 6. Search and related clips (029): saved clips only.
create or replace function public.match_clips(
  query_embedding vector(1024),
  match_user_id uuid,
  exclude_id uuid,
  match_count int
)
returns table (id uuid, similarity float)
language sql stable
as $$
  select c.id, 1 - (c.embedding <=> query_embedding) as similarity
  from public.clips c
  where c.user_id = match_user_id
    and c.saved_at is not null
    and c.deleted_at is null
    and c.archived_at is null
    and c.status = 'completed'
    and c.embedding is not null
    and c.id <> exclude_id
  order by c.embedding <=> query_embedding
  limit match_count;
$$;

-- 7. Deleting a map takes the clips nobody saved and no other map holds.
create or replace function public.delete_account_map(p_user_id uuid, p_map_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_clips uuid[];
begin
  select array_agg(i.clip_id) into v_clips
  from public.account_map_items i
  join public.account_maps m on m.id = i.map_id
  where m.id = p_map_id and m.user_id = p_user_id and i.clip_id is not null;

  delete from public.account_maps where id = p_map_id and user_id = p_user_id;
  if not found then
    return false;
  end if;

  delete from public.clips c
  where c.id = any (v_clips)
    and c.user_id = p_user_id
    and c.saved_at is null
    and not exists (select 1 from public.account_map_items i where i.clip_id = c.id);
  return true;
end;
$$;

-- The API server only.
revoke all on function public.save_unsaved_clip(uuid, text, text) from public, anon, authenticated;
grant execute on function public.save_unsaved_clip(uuid, text, text) to service_role;
revoke all on function public.delete_account_map(uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_account_map(uuid, uuid) to service_role;
