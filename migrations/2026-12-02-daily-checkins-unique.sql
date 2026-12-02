-- Daily check-in idempotency guard.
--
-- The application already relies on `unique (profile_id, checkin_date)` for
-- one-rewarded-check-in-per-day (INSERT ... ON CONFLICT DO UPDATE + xmax
-- detection in src/lib/db/checkins.ts). This migration makes sure the
-- invariant exists even on databases whose daily_checkins table was created
-- before the constraint was part of the baseline schema.
--
-- Safe to run multiple times: it only adds the constraint when no unique
-- constraint already covers exactly (profile_id, checkin_date).

do $$
begin
  if not exists (
    select 1
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'daily_checkins'
      and c.contype = 'u'
      and (
        select array_agg(a.attname order by a.attname)
        from pg_attribute a
        where a.attrelid = t.oid and a.attnum = any(c.conkey)
      ) = array['checkin_date', 'profile_id']::name[]
  ) then
    -- No exact-match unique constraint: create one. If duplicate rows already
    -- exist this raises an error — resolve them first (see
    -- scripts/checkin-abuse-report.sql) and re-run.
    alter table daily_checkins
      add constraint daily_checkins_profile_checkin_date_key
      unique (profile_id, checkin_date);
  end if;
end $$;
