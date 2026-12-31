-- Checks migration 064 on a throwaway database that has 001-063 applied.
-- Copy 064_link_existing_maps.sql to /tmp/064.sql beside psql first. Rolled back.
begin;
insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001','a@example.test'),('00000000-0000-4000-8000-000000000002','b@example.test');
insert into public.users (id, email, plan) values ('00000000-0000-4000-8000-000000000001','a@example.test','pro'),('00000000-0000-4000-8000-000000000002','b@example.test','pro') on conflict (id) do nothing;
create temp table t as select gen_random_uuid() yt1, gen_random_uuid() yt2, gen_random_uuid() x1, gen_random_uuid() other;
insert into public.account_maps (id,user_id,platform,handle,name,url,scope,status)
 select yt1,'00000000-0000-4000-8000-000000000001'::uuid,'youtube','@c','Chan','u','{}'::jsonb,'ready' from t union all
 select yt2,'00000000-0000-4000-8000-000000000001'::uuid,'youtube','@c','Chan','u','{}','ready' from t union all
 select x1,'00000000-0000-4000-8000-000000000001'::uuid,'x','sam',null,'u','{}','ready' from t union all
 select other,'00000000-0000-4000-8000-000000000002'::uuid,'youtube','@c','Chan','u','{}','ready' from t;
insert into public.clips (user_id, youtube_video_id, video_title, status) values ('00000000-0000-4000-8000-000000000001','ownclip0001','Mine','completed');
insert into public.account_map_items (map_id,item_id,kind,url,title,text,likes)
 select yt1,'ownclip0001','video','u','T','n',null::int from t union all select yt1,'shared00001','video','u','T','n',null from t union all
 select yt2,'shared00001','video','u','T','n',null from t union all select other,'shared00001','video','u','T','n',null from t union all
 select x1,'42','tweet','https://twitter.com/sam/status/42',null,'hello',7 from t union all select x1,'43','tweet','odd',null,'hey',null from t;
\i /tmp/064.sql
do $$ declare u uuid := '00000000-0000-4000-8000-000000000001'; begin
 assert not exists (select 1 from public.account_map_items where clip_id is null), 'every item has a clip';
 assert (select count(*) from public.clips where user_id=u and saved_at is not null)=1, 'the Library count is unchanged';
 assert (select count(*) from public.clips where user_id=u and saved_at is null)=3, 'one clip for a video in two maps';
 assert (select bool_and(c.user_id=m.user_id) from public.account_map_items i join public.account_maps m on m.id=i.map_id join public.clips c on c.id=i.clip_id), 'each links the owner''s own clip';
 assert (select c.video_title='Mine' and c.saved_at is not null from public.account_map_items i join public.clips c on c.id=i.clip_id where i.item_id='ownclip0001'), 'a saved clip is linked, untouched';
 assert (select source_url from public.clips where external_id='43')='https://x.com/sam/status/43', 'an odd link is rebuilt';
 raise notice 'all checks passed'; end $$;
\i /tmp/064.sql
do $$ begin assert (select count(*) from public.clips where saved_at is null)=4, 'running again adds nothing'; raise notice 'rerun ok'; end $$;
rollback;
