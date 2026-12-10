create table public.clip_reviews (
  user_id uuid not null references public.users(id) on delete cascade,
  clip_id uuid not null references public.clips(id) on delete cascade,
  state text not null default 'planned' check (state in ('planned', 'done', 'later')),
  next_step text not null default '',
  revisit_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, clip_id)
);
alter table public.clip_reviews enable row level security;
create policy clip_reviews_owner on public.clip_reviews for select to authenticated using (user_id = auth.uid());
