-- Migration: Add premium reminders columns to user_settings
-- These columns support the Premium Smart Reminders feature

-- premium_reminders_enabled: True when Premium reminders are enabled for the user
alter table user_settings add column if not exists premium_reminders_enabled boolean not null default true;

-- reminder_quiet_start: Start time for quiet hours (HH:MM format)
alter table user_settings add column if not exists reminder_quiet_start time;

-- reminder_quiet_end: End time for quiet hours (HH:MM format)
alter table user_settings add column if not exists reminder_quiet_end time;

-- reminder_daily_cap: Maximum number of reminder notifications per day (4-12)
alter table user_settings add column if not exists reminder_daily_cap integer not null default 8 check (reminder_daily_cap between 4 and 12);

-- Index for querying active premium reminders
create index if not exists idx_user_settings_premium_reminders on user_settings(premium_reminders_enabled);
