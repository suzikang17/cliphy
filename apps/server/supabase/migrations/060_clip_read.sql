-- Inbox: a clip is unread until it is opened or marked done.
alter table clips add column if not exists read_at timestamptz;

-- Start each Inbox with the last two weeks of saves; older clips count as read.
update clips set read_at = created_at
where read_at is null and created_at < now() - interval '14 days';

create index if not exists clips_unread_idx on clips (user_id, created_at desc)
  where read_at is null and deleted_at is null and archived_at is null;
