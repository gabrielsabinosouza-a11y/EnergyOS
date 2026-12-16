-- Additive storage for Vacation Mode. Existing profile and focus data is untouched.
create table if not exists vacation_periods (
  id bigserial primary key,
  user_id text not null references profiles(id),
  start_at timestamptz not null,
  planned_end_at timestamptz not null,
  ended_at timestamptz,
  days_used integer not null default 0 check (days_used between 0 and 15),
  streak_at_freeze integer not null default 0 check (streak_at_freeze >= 0),
  status text not null default 'active' check (status in ('active', 'ended', 'cancelled')),
  timezone text not null default 'America/Sao_Paulo',
  start_date date not null,
  planned_end_date date not null,
  activation_key uuid not null,
  welcome_back_seen_at timestamptz,
  created_at timestamptz not null default now(),
  constraint vacation_periods_user_activation_key_unique unique (user_id, activation_key)
);

create unique index if not exists vacation_periods_one_active_per_user
  on vacation_periods (user_id)
  where status = 'active';

create index if not exists vacation_periods_user_start_idx
  on vacation_periods (user_id, start_at desc);
