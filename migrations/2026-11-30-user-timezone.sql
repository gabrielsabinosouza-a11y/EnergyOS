-- Per-user timezone for day attribution (default product TZ).
-- Apply with: psql "$DATABASE_URL" -f migrations/2026-11-30-user-timezone.sql
-- `getUserTimeZone` (src/lib/db/sono.ts) reads this when present and falls
-- back to America/Sao_Paulo when the column is absent.
alter table user_settings
  add column if not exists timezone text not null default 'America/Sao_Paulo';
