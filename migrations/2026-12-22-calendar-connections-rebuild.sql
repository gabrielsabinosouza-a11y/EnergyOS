-- Repair: rebuild calendar_connections when the legacy provider-based schema exists.
--
-- The 2026-12-07-google-calendar-sync migration used CREATE TABLE IF NOT EXISTS,
-- which silently skipped calendar_connections on databases bootstrapped from
-- db-schema.sql (legacy shape: id bigserial PK, provider, plaintext tokens,
-- UNIQUE(profile_id, provider)). The sync engine requires the profile_id-PK
-- encrypted-token schema, so upsertConnection failed on those databases.
--
-- Legacy tables are unused by current code. They are RENAMED (not dropped) to
-- preserve any data; users must reconnect Google either way since legacy
-- plaintext tokens are incompatible with the encrypted-token flow.

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'calendar_connections'
      and column_name = 'provider'
  ) then
    if to_regclass('public.external_events') is not null
       and to_regclass('public.external_events_legacy') is null then
      alter table external_events rename to external_events_legacy;
    end if;
    if to_regclass('public.calendar_connections_legacy') is null then
      alter table calendar_connections rename to calendar_connections_legacy;
    end if;
  end if;
end $$;

-- Same definitions as 2026-12-07-google-calendar-sync.sql (idempotent).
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
