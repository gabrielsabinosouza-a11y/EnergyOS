-- Shared fixed-window rate-limit counters.
-- Used by src/lib/rate-limit.ts (enforceSharedRateLimit) when
-- RATE_LIMIT_SHARED_STORE=postgres. The referenced migration
-- (2026-12-16-rate-limit-buckets.sql) was never committed, so databases
-- built from migrations or db-schema.sql were missing the table.

create table if not exists rate_limit_buckets (
  bucket_key text primary key,
  window_start bigint not null,
  count integer not null default 0
);
