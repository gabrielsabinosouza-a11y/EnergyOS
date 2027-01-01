-- Schema drift repair (2026-12-31).
--
-- Objects that exist in src/db-schema.sql — and are referenced by
-- scripts/migrate-terminology.mjs / the guarded group-mention feature — but
-- that NO migration file creates. Production was missing all of them.
--
-- Idempotent: safe to re-run. No data is deleted or rewritten; the columns
-- stay NULL until scripts/migrate-terminology.mjs populates them (that data
-- migration is a separate, explicit step — see docs).

-- ── Terminology migration markers (goals → habits / planner_items) ──────────
alter table profile_daily_tasks add column if not exists category_id bigint;
alter table profile_daily_tasks add column if not exists migrated_from_goal_id bigint;
create index if not exists profile_daily_tasks_migrated_idx
  on profile_daily_tasks(migrated_from_goal_id);

alter table goals add column if not exists migrated_at timestamptz;
alter table goals add column if not exists migrated_to text;
do $$ begin
  if not exists (
    select 1 from pg_constraint where conname = 'goals_migrated_to_check'
  ) then
    alter table goals add constraint goals_migrated_to_check
      check (migrated_to in ('habit', 'goal'));
  end if;
end $$;

alter table weekly_plans add column if not exists migrated_at timestamptz;
alter table weekly_plans add column if not exists migrated_to text;
do $$ begin
  if not exists (
    select 1 from pg_constraint where conname = 'weekly_plans_migrated_to_check'
  ) then
    alter table weekly_plans add constraint weekly_plans_migrated_to_check
      check (migrated_to in ('planner_item'));
  end if;
end $$;

-- ── pending_subscriptions.updated_at ────────────────────────────────────────
-- Declared inside the CREATE TABLE of 2026-12-08-pending-subscriptions.sql,
-- but that file's create was skipped everywhere the table already existed
-- (2026-12-06 created it first) — so the column was never actually created.
-- admin-premium.ts writes it when claiming a pending purchase.
alter table pending_subscriptions
  add column if not exists updated_at timestamptz not null default now();

-- ── daily_task_log.doc_id ───────────────────────────────────────────────────
-- Declared by src/db-schema.sql but never created by a migration (the schema
-- file's original expression was non-immutable and failed on fresh databases;
-- fixed there to match planner_completions.doc_id). Unused by app code today,
-- kept for parity.
alter table daily_task_log add column if not exists doc_id text
  generated always as (
    task_id::text || '_' ||
    lpad(extract(year from log_date)::text, 4, '0') || '-' ||
    lpad(extract(month from log_date)::text, 2, '0') || '-' ||
    lpad(extract(day from log_date)::text, 2, '0')
  ) stored;

-- ── Group message mentions (@handle / @everyone) ─────────────────────────────
-- Code guards reads/writes with hasColumn(), so this only unlocks the feature.
alter table group_messages add column if not exists mentions text[];
create index if not exists group_messages_mentions_idx
  on group_messages using gin(mentions);
