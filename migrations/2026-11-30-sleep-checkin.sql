-- Daily "Durma antes das 22h" check-in mission.
-- Fixed daily mission (not part of the random 3-mission pool): claimable only
-- inside the 18:00-21:59:59 window in the product timezone (America/Sao_Paulo).
-- The unique constraint is the authoritative idempotency guard — one claim per
-- user per product day, enforced by the database even under rapid clicks.

create table if not exists daily_sleep_checkins (
  id bigserial primary key,
  user_id text not null references profiles(id) on delete cascade,
  checkin_date date not null,
  created_at timestamptz not null default now(),
  unique (user_id, checkin_date)
);

create index if not exists daily_sleep_checkins_user_date_idx
  on daily_sleep_checkins(user_id, checkin_date);
