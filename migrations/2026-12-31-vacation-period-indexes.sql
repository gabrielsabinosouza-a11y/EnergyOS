-- Repair: vacation_periods indexes declared in src/db-schema.sql that the
-- original 2026-12-16 migration never created. Idempotent.
create index if not exists vacation_periods_user_end_idx
  on vacation_periods (user_id, ended_at desc);

create index if not exists vacation_periods_expiry_idx
  on vacation_periods (planned_end_at) where status = 'active';
