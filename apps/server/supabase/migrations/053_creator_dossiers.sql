-- Creator research is private to the requesting user. Sources survive job retries.
create table public.creator_dossiers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  platform text not null check (platform in ('x', 'youtube')),
  handle text not null,
  status text not null default 'queued',
  profile jsonb,
  report text,
  coverage text,
  source_count integer not null default 0,
  error text,
  created_at timestamptz not null default now()
);
create index creator_dossiers_owner on public.creator_dossiers(user_id, created_at desc);
create table public.creator_sources (
  dossier_id uuid not null references public.creator_dossiers(id) on delete cascade,
  source_id text not null,
  data jsonb not null,
  primary key (dossier_id, source_id)
);
alter table public.creator_dossiers enable row level security;
alter table public.creator_sources enable row level security;
create policy creator_dossiers_owner on public.creator_dossiers for select to authenticated using (user_id = auth.uid());
create policy creator_sources_owner on public.creator_sources for select to authenticated using (
  exists (select 1 from public.creator_dossiers d where d.id = dossier_id and d.user_id = auth.uid())
);
