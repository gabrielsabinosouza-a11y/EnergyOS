-- Migration: Premium Smart Reminders schema (idempotent).
--
-- The earlier 2026-12-13 migration only covered part of the feature and used
-- unsafe defaults (reminders enabled by default, nullable quiet hours). This
-- migration is the canonical, self-contained schema fix: it works on databases
-- where the feature was never applied as well as on databases that already ran
-- the partial migration or scripts/migrate-premium-reminders.mjs.

-- ── user_settings ───────────────────────────────────────────────────────────

alter table user_settings
  add column if not exists premium_reminders_enabled boolean not null default false;
alter table user_settings
  alter column premium_reminders_enabled set default false;

alter table user_settings
  add column if not exists reminder_quiet_start time not null default '22:30';
update user_settings set reminder_quiet_start = '22:30' where reminder_quiet_start is null;
alter table user_settings
  alter column reminder_quiet_start set default '22:30';
alter table user_settings
  alter column reminder_quiet_start set not null;

alter table user_settings
  add column if not exists reminder_quiet_end time not null default '05:00';
update user_settings set reminder_quiet_end = '05:00' where reminder_quiet_end is null;
alter table user_settings
  alter column reminder_quiet_end set default '05:00';
alter table user_settings
  alter column reminder_quiet_end set not null;

alter table user_settings
  add column if not exists reminder_daily_cap integer not null default 8;
update user_settings
   set reminder_daily_cap = 8
 where reminder_daily_cap is null
    or reminder_daily_cap < 4
    or reminder_daily_cap > 12;
alter table user_settings
  alter column reminder_daily_cap set default 8;
alter table user_settings
  alter column reminder_daily_cap set not null;

alter table user_settings
  add column if not exists vacation_mode boolean not null default false;
alter table user_settings
  alter column vacation_mode set default false;

do $$ begin
  if not exists (
    select 1
      from pg_constraint c
     where c.conrelid = 'user_settings'::regclass
       and c.conname = 'user_settings_reminder_daily_cap_range'
  ) then
    alter table user_settings
      add constraint user_settings_reminder_daily_cap_range
      check (reminder_daily_cap between 4 and 12);
  end if;
end $$;

create index if not exists idx_user_settings_premium_reminders
  on user_settings(premium_reminders_enabled);

-- ── premium_reminder_slots ──────────────────────────────────────────────────

create table if not exists premium_reminder_slots (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  reminder_type text not null,
  slot_index int not null check (slot_index in (1, 2)),
  enabled boolean not null default true,
  slot_time time not null,
  ignored_streak int not null default 0,
  acted_within_10m_count int not null default 0,
  suggested_time time,
  suggested_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (profile_id, reminder_type, slot_index)
);

create index if not exists premium_reminder_slots_profile_idx
  on premium_reminder_slots(profile_id);

-- ── push_subscriptions ──────────────────────────────────────────────────────
-- 2026-10-20 created the base table with device_name/active. The Premium
-- reminders dispatch expects user_agent/failure_count/disabled_at too.

create table if not exists push_subscriptions (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  device_name text,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  active boolean not null default true,
  failure_count int not null default 0,
  disabled_at timestamptz
);

alter table push_subscriptions add column if not exists device_name text;
alter table push_subscriptions add column if not exists active boolean not null default true;
alter table push_subscriptions add column if not exists user_agent text;
alter table push_subscriptions add column if not exists failure_count int not null default 0;
alter table push_subscriptions add column if not exists disabled_at timestamptz;

update push_subscriptions set failure_count = 0 where failure_count is null;
alter table push_subscriptions
  alter column failure_count set default 0;
alter table push_subscriptions
  alter column failure_count set not null;

create unique index if not exists push_subscriptions_endpoint_idx
  on push_subscriptions(endpoint);
create index if not exists push_subscriptions_profile_active_idx
  on push_subscriptions(profile_id) where disabled_at is null;
create index if not exists push_subscriptions_profile_idx
  on push_subscriptions(profile_id, active);

-- ── premium_reminder_events ─────────────────────────────────────────────────

create table if not exists premium_reminder_events (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  reminder_type text not null,
  slot_index int not null check (slot_index in (1, 2)),
  event_date date not null,
  slot_time time not null,
  delivery_key text not null unique,
  channel text not null check (channel in ('push', 'local', 'in_app')),
  title text not null,
  body text not null,
  url text,
  scheduled_for timestamptz not null,
  sent_at timestamptz not null default now(),
  opened_at timestamptz,
  clicked_at timestamptz,
  dismissed_at timestamptz,
  acted_at timestamptz
);

create index if not exists premium_reminder_events_profile_date_idx
  on premium_reminder_events(profile_id, event_date desc);
create index if not exists premium_reminder_events_slot_idx
  on premium_reminder_events(profile_id, reminder_type, slot_index, sent_at desc);
