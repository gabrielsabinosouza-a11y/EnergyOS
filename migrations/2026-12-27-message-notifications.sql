-- Grouped DM/group message notifications + shared message rate limiting.
--
-- Adds `conversation_key` to notifications and enforces ONE unread
-- notification per (recipient, conversation) with a partial unique index,
-- so a burst of messages updates a single bell row instead of flooding.
-- Episode inserts use a per-episode idempotency_key, so the pre-existing
-- unique (user_id, idempotency_key) keeps holding for read history rows.
--
-- Also re-asserts rate_limit_buckets (same definition as
-- 2026-12-23-rate-limit-buckets.sql) because DB-backed message rate
-- limits (src/lib/rate-limit.ts) depend on it across instances.
--
-- Safe to run repeatedly. Apply to production only on explicit approval.

create table if not exists rate_limit_buckets (
  bucket_key text primary key,
  window_start bigint not null,
  count integer not null default 0
);

alter table notifications
  add column if not exists conversation_key text;

-- Backfill grouped DM rows created before this column existed. Their
-- idempotency_key already is the conversation key (`dm:<least>:<greatest>`).
update notifications
set conversation_key = idempotency_key
where conversation_key is null
  and type = 'message'
  and idempotency_key like 'dm:%';

-- Defensive dedupe: if any (user, conversation) somehow has multiple
-- unread rows, keep only the newest unread and mark the rest read.
with ranked as (
  select
    id,
    row_number() over (
      partition by user_id, conversation_key
      order by created_at desc, id desc
    ) as rn
  from notifications
  where conversation_key is not null
    and read_at is null
    and dismissed_at is null
)
update notifications n
set read_at = now()
from ranked r
where n.id = r.id and r.rn > 1;

-- One UNREAD notification per recipient per conversation. Read/dismissed
-- history rows are unaffected, so a later unread episode can be inserted.
create unique index if not exists notifications_one_unread_per_conversation_idx
  on notifications (user_id, conversation_key)
  where conversation_key is not null
    and read_at is null
    and dismissed_at is null;

-- Supports the 10/day message-notification cap count.
create index if not exists notifications_message_daily_idx
  on notifications (user_id, created_at desc)
  where type = 'message';
