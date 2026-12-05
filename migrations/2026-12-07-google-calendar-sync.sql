-- Google Calendar sync (Premium): OAuth connection, per-item mapping and a
-- read-only cache of inbound Google events for the planner views.

-- One row per profile: OAuth tokens (AES-256-GCM encrypted at rest), the
-- dedicated "energyOS" calendar id, incremental syncToken and pause flag.
create table if not exists calendar_connections (
  profile_id text primary key references profiles(id) on delete cascade,
  google_email text,
  refresh_token_enc text not null,
  access_token_enc text,
  access_token_expires_at timestamptz,
  calendar_id text,
  sync_token text,
  sync_enabled boolean not null default true,
  sync_dirty boolean not null default false,
  last_sync_at timestamptz,
  last_sync_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Mapping energyOS item <-> Google event. energyos_kind identifies the source
-- ("weekly_plan" occurrence id today; extensible). direction records who owns
-- the event; status tracks push health.
create table if not exists calendar_event_map (
  profile_id text not null references profiles(id) on delete cascade,
  energyos_kind text not null,
  energyos_id text not null,
  google_event_id text not null,
  google_ical_uid text,
  direction text not null default 'push' check (direction in ('push','pull','both')),
  status text not null default 'synced' check (status in ('synced','pending','error','deleted')),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (profile_id, energyos_kind, energyos_id)
);
create unique index if not exists calendar_event_map_gcal_uidx
  on calendar_event_map (profile_id, google_event_id);
create index if not exists calendar_event_map_status_idx
  on calendar_event_map (profile_id, status) where status <> 'synced';

-- Cache of Google events pulled into energyOS (read-only display). Refreshed
-- by incremental sync; deleted rows are removed on pull.
create table if not exists external_calendar_events (
  profile_id text not null references profiles(id) on delete cascade,
  google_event_id text not null,
  calendar_id text,
  title text not null,
  description text,
  start_at timestamptz,
  end_at timestamptz,
  is_all_day boolean not null default false,
  recurrence text[],
  html_link text,
  status text not null default 'confirmed',
  raw jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (profile_id, google_event_id)
);
create index if not exists external_calendar_events_range_idx
  on external_calendar_events (profile_id, start_at);
