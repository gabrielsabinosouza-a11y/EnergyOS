-- Day settlement is a permanent per-user calendar-date decision.
-- Vacation days are recorded explicitly so every finished date has one state.
alter type streak_day_status add value if not exists 'vacation';

-- The composite unique key is the idempotency boundary used by concurrent
-- settlement requests. Fail loudly if the schema drifted.
do $$
begin
  if not exists (
    select 1 from pg_index i
    join pg_class c on c.oid = i.indrelid
    where c.relname = 'streak_day_log'
      and i.indisunique
      and pg_get_indexdef(i.indexrelid) like '%(profile_id, log_date)%'
  ) then
    alter table streak_day_log
      add constraint streak_day_log_profile_date_unique unique (profile_id, log_date);
  end if;
end $$;

create unique index if not exists streak_shield_usage_profile_date_unique
  on streak_shield_usage (profile_id, used_on_date);
