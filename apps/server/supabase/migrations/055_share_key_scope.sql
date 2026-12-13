-- A key with the share scope is the phone's share sheet: it may only save a
-- link or an image (see SHARE_CALLS in middleware/auth.ts). Widens the check
-- that 045 added; every existing key is unchanged.

-- 045 added the check inline, so Postgres named it; drop it whatever its name.
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.api_keys'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%scope%'
  loop
    execute format('alter table public.api_keys drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.api_keys
  add constraint api_keys_scope_check check (scope in ('runner', 'share'));
