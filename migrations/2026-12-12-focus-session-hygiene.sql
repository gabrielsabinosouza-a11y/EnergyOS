-- Focus session hygiene:
--   1. Close stale ACTIVE sessions (past planned end + 15 min grace, or paused
--      for 3h+ with nobody resuming) as zero-minute give-ups, without rewards.
--   2. Demote junk 0-minute "completed"/legacy sessions to gave_up so they
--      leave the recent-sessions history ("0min +0" rows).
--   3. Guarantee at most one active session per profile with a unique partial
--      index (race-safe double-start defense in depth).
-- All statements are idempotent and guarded against schema drift (missing
-- status/end_reason columns must not block the index creation).

begin;

-- 1a. Close stale active sessions (same predicate as startFocusSession).
update focus_sessions
   set ended_at = now(), end_reason = 'gave_up',
       duration_minutes = 0, focused_seconds = 0,
       paused_at = null, away_started_at = null
 where ended_at is null
   and (
     (paused_at is null
       and started_at < now()
           - make_interval(mins => target_duration_minutes + 15)
           - make_interval(secs => coalesce(total_paused_seconds, 0)))
     or paused_at < now() - interval '3 hours'
   );

-- 1b. Mark them abandoned/gave_up in the status column when it exists.
do $$ begin
  update focus_sessions
     set status = 'gave_up'::focus_session_status
   where ended_at is not null and duration_minutes = 0
     and end_reason = 'gave_up'
     and (status is null or status = 'completed' or status = 'abandoned');
exception when undefined_column or undefined_object or undefined_parameter then null; end $$;

-- 2. Demote junk 0-minute rows that were saved as completed/legacy so they
--    disappear from the recent-sessions list and never count as focus time.
do $$ begin
  update focus_sessions
     set end_reason = 'gave_up'
   where ended_at is not null
     and duration_minutes = 0
     and (end_reason is null or end_reason = 'completed');
exception when undefined_column or undefined_object or undefined_parameter then null; end $$;

do $$ begin
  update focus_sessions
     set status = 'gave_up'::focus_session_status
   where ended_at is not null and duration_minutes = 0
     and end_reason = 'gave_up'
     and (status is null or status = 'completed');
exception when undefined_column or undefined_object or undefined_parameter then null; end $$;

-- 3. If several active sessions survived per profile (historical races), keep
--    only the newest one open.
update focus_sessions fs
   set ended_at = now(), end_reason = 'gave_up',
       duration_minutes = 0, focused_seconds = 0,
       paused_at = null, away_started_at = null
  from focus_sessions newer
 where fs.ended_at is null
   and newer.profile_id = fs.profile_id
   and newer.started_at > fs.started_at;

do $$ begin
  update focus_sessions
     set status = 'gave_up'::focus_session_status
   where ended_at is not null and duration_minutes = 0
     and end_reason = 'gave_up'
     and (status is null or status = 'completed' or status = 'abandoned');
exception when undefined_column or undefined_object or undefined_parameter then null; end $$;

-- 4. At most one active session per profile, enforced by the database.
create unique index if not exists focus_sessions_one_active_per_profile
  on focus_sessions (profile_id)
  where ended_at is null;

commit;
