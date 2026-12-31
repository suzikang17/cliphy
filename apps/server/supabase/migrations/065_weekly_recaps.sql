-- "Your week" (ADR 0082): what a person saved, added and left unread in seven
-- days, as it stood when it was made. Written by the server; owners read
-- their own.
create table if not exists public.weekly_recaps (
  user_id    uuid not null references public.users(id) on delete cascade,
  week_end   date not null,
  recap      jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, week_end)
);

alter table public.weekly_recaps enable row level security;

-- SELECT-only: all writes go through the backend (service_role bypasses RLS)
drop policy if exists "weekly_recaps_select_own" on public.weekly_recaps;
create policy "weekly_recaps_select_own"
  on public.weekly_recaps for select to authenticated
  using ((select auth.uid()) = user_id);
