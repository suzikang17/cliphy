-- Checks migration 061 on a throwaway database that has 001-061 applied.
-- Everything is rolled back. Any failed check stops psql (ON_ERROR_STOP=1).
begin;
insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001', 'a@example.test');
insert into public.users (id, email, plan) values
  ('00000000-0000-4000-8000-000000000001', 'a@example.test', 'pro') on conflict (id) do nothing;

do $$
declare
  u constant uuid := '00000000-0000-4000-8000-000000000001';
  lim constant jsonb := '{"free": 5, "pro": 100}';
  v vector(1024) := array_fill(0.1::real, array[1024])::vector;
  a uuid; b uuid; c uuid; saved uuid; m1 uuid; m2 uuid; r jsonb; n int;
begin
  -- An insert that says nothing about saving is a save.
  insert into public.clips (user_id, youtube_video_id, status) values (u, 'savedvideo1', 'completed')
    returning id into saved;
  assert (select saved_at is not null and external_id = 'savedvideo1' from public.clips where id = saved),
    'a plain insert is saved and knows its video';

  insert into public.clips (user_id, youtube_video_id, status, saved_at, embedding, created_at)
    values (u, 'mapvideo001', 'completed', null, v, now() - interval '3 days') returning id into a;
  insert into public.clips (user_id, source_type, source_url, status, saved_at)
    values (u, 'tweet', 'https://twitter.com/x/status/42?s=20', 'completed', null) returning id into b;
  assert (select external_id = '42' from public.clips where id = b), 'a post knows its id';

  begin
    insert into public.clips (user_id, youtube_video_id, saved_at) values (u, 'mapvideo001', null);
    assert false, 'a second unsaved clip of one video';
  exception when unique_violation then null;
  end;

  select count(*) into n from public.match_clips(v, u, gen_random_uuid(), 10);
  assert n = 0, 'search leaves out an unsaved clip';

  -- Saving what a map holds: not counted, allowed at the limit.
  update public.users set monthly_summary_count = 100, monthly_count_reset_at = current_date where id = u;
  r := public.enqueue_video(u, 'mapvideo001', 'https://youtu.be/mapvideo001', null, null, null, lim, 300);
  assert r ->> 'outcome' = 'promoted' and (r -> 'row' ->> 'id')::uuid = a, 'promoted: ' || r::text;
  assert (select monthly_summary_count = 100 from public.users where id = u), 'the count is untouched';
  r := public.enqueue_video(u, 'mapvideo001', 'https://youtu.be/mapvideo001', null, null, null, lim, 300);
  assert r ->> 'outcome' = 'duplicate', 'the share sheet firing twice: ' || r::text;
  r := public.enqueue_video(u, 'brandnew001', 'https://youtu.be/brandnew001', null, null, null, lim, 300);
  assert r ->> 'outcome' = 'limited', 'a new video still meets the limit: ' || r::text;
  select count(*) into n from public.match_clips(v, u, gen_random_uuid(), 10);
  assert n = 1, 'search finds it once saved';

  select count(*) into n from public.save_unsaved_clip(u, 'tweet', '42');
  assert n = 1, 'a post is saved';
  select count(*) into n from public.save_unsaved_clip(u, 'tweet', '42');
  assert n = 0, 'saving twice does nothing more';

  -- Deleting a map.
  insert into public.clips (user_id, youtube_video_id, saved_at) values (u, 'onlymapone1', null) returning id into b;
  insert into public.clips (user_id, youtube_video_id, saved_at) values (u, 'inbothmaps1', null) returning id into c;
  insert into public.account_maps (user_id, platform, handle, url, scope) values (u, 'youtube', '@a', 'x', '{}') returning id into m1;
  insert into public.account_maps (user_id, platform, handle, url, scope) values (u, 'youtube', '@a', 'x', '{}') returning id into m2;
  insert into public.account_map_items (map_id, item_id, kind, url, clip_id) values
    (m1, 'savedvideo1', 'video', 'x', saved), (m1, 'onlymapone1', 'video', 'x', b),
    (m1, 'inbothmaps1', 'video', 'x', c), (m2, 'inbothmaps1', 'video', 'x', c);
  assert not public.delete_account_map(gen_random_uuid(), m1), 'not another person''s map';
  assert public.delete_account_map(u, m1), 'deleted';
  assert exists (select 1 from public.clips where id = saved), 'a saved clip stays';
  assert not exists (select 1 from public.clips where id = b), 'an unsaved clip goes';
  assert exists (select 1 from public.clips where id = c), 'one another map holds stays';

  assert not has_function_privilege('authenticated', 'public.save_unsaved_clip(uuid,text,text)', 'execute'), 'server only';
  assert not has_function_privilege('authenticated', 'public.enqueue_video(uuid,text,text,text,text,integer,jsonb,integer,boolean)', 'execute'), 'still server only';
  raise notice 'migration 061: all checks passed';
end $$;
rollback;
