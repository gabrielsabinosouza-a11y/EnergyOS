-- Daily focus leaderboard visibility defaults on for existing and new users.
alter table user_settings
  add column if not exists daily_focus_ranking_visible boolean not null default true;

alter table focus_sessions
  add column if not exists focus_date date;

-- Persist each completed session's local day at the same server-side point
-- that validates and stores its authoritative duration.
update focus_sessions fs
   set focus_date = (fs.ended_at at time zone coalesce(
     (select name from pg_timezone_names
       where name = (select timezone from user_settings where profile_id = fs.profile_id)
       limit 1),
     'America/Sao_Paulo'
   ))::date
 where fs.ended_at is not null
   and fs.duration_minutes > 0
   and (fs.end_reason is null or fs.end_reason = 'completed')
   and (fs.status is null or fs.status::text = 'completed');

create or replace function set_focus_session_local_date()
returns trigger
language plpgsql
as $$
declare
  local_timezone text;
begin
  if new.ended_at is not null
     and new.duration_minutes > 0
     and (new.end_reason is null or new.end_reason = 'completed')
     and (new.status is null or new.status::text = 'completed') then
    select name into local_timezone
      from pg_timezone_names
     where name = (select timezone from user_settings where profile_id = new.profile_id)
     limit 1;
    new.focus_date := (new.ended_at at time zone coalesce(local_timezone, 'America/Sao_Paulo'))::date;
  else
    new.focus_date := null;
  end if;
  return new;
end;
$$;

drop trigger if exists focus_sessions_local_date_trigger on focus_sessions;
create trigger focus_sessions_local_date_trigger
  before insert or update on focus_sessions
  for each row execute function set_focus_session_local_date();

-- The leaderboard filters by local day and aggregates by profile, so this
-- composite index bounds work to that day's completed sessions.
create index if not exists focus_sessions_daily_leaderboard_idx
  on focus_sessions (focus_date, profile_id)
  include (duration_minutes, ended_at, status, end_reason)
  where focus_date is not null and duration_minutes > 0;
