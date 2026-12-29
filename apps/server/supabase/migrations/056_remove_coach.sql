-- apps/server/supabase/migrations/056_remove_coach.sql
-- The coach left Cliphy (ADR 0077). Its tables, its switch on users and the
-- runner key scope go with it. A copy of the data was saved before this ran.

drop table if exists
  coach_batch_items,
  coach_batches,
  coach_task_messages,
  coach_runs,
  coach_progress,
  coach_rules,
  coach_chat_messages,
  coach_reminders,
  coach_tasks,
  coach_requests,
  coach_messages,
  coach_bundles,
  coach_project_people,
  coach_projects,
  coach_people,
  coach_pairings,
  coach_settings
cascade;

alter table public.users drop column if exists coach_enabled;

-- Only the share sheet's scope is left. A runner key could do nothing now.
delete from public.api_keys where scope = 'runner';
alter table public.api_keys drop constraint if exists api_keys_scope_check;
alter table public.api_keys
  add constraint api_keys_scope_check check (scope in ('share'));
