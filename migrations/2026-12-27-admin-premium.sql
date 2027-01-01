-- Admin Premium panel + courtesy grants + audit log.
-- Additive only: no existing data is deleted or rewritten.

-- Widen plan/status vocabularies for Kiwify frequencies and terminal states.
alter table subscriptions drop constraint if exists subscriptions_plan_check;
alter table subscriptions add constraint subscriptions_plan_check
  check (plan in ('weekly','monthly','bimonthly','quarterly','semiannual','annual'));
alter table subscriptions drop constraint if exists subscriptions_status_check;
alter table subscriptions add constraint subscriptions_status_check
  check (status in ('active','late','canceled','ended','refunded','charged_back'));

-- Payment details for MRR / admin table (units: minor units, e.g. cents BRL).
alter table subscriptions add column if not exists amount_cents integer;
alter table subscriptions add column if not exists currency text;
alter table subscriptions add column if not exists last_payment_at timestamptz;
alter table subscriptions add column if not exists frequency text;

-- Keep existing pending rows valid under the widened vocabularies.
alter table pending_subscriptions drop constraint if exists pending_subscriptions_plan_check;
alter table pending_subscriptions add constraint pending_subscriptions_plan_check
  check (plan in ('weekly','monthly','bimonthly','quarterly','semiannual','annual'));
alter table pending_subscriptions drop constraint if exists pending_subscriptions_status_check;
alter table pending_subscriptions add constraint pending_subscriptions_status_check
  check (status in ('active','late','canceled','ended','refunded','charged_back'));
alter table pending_subscriptions add column if not exists amount_cents integer;
alter table pending_subscriptions add column if not exists currency text;
alter table pending_subscriptions add column if not exists frequency text;

-- Courtesy Premium grants (admin-granted, reason required, audited).
-- Mirrored into subscriptions with provider='courtesy' so every existing
-- premium/entitlement check keeps working without code changes.
create table if not exists courtesy_grants (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  granted_by text not null,
  reason text not null,
  status text not null default 'active' check (status in ('active','revoked')),
  access_until timestamptz,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by text,
  revoke_reason text
);
create index if not exists courtesy_grants_profile_idx on courtesy_grants (profile_id);
create index if not exists courtesy_grants_status_idx on courtesy_grants (status);

-- Audit uses the existing admin_audit_log table
-- (admin_id, action, target_type, target_id, details) — see
-- migrations/2026-12-10-admin-dashboard.sql. No new table needed.

-- Webhook inbox: every verified Kiwify event is persisted here BEFORE
-- processing so failures can be replayed. Minimal fields only.
create table if not exists kiwify_webhook_inbox (
  id bigserial primary key,
  event_type text not null,
  order_id text,
  subscription_id text,
  buyer_email text,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending','processed','failed')),
  error text,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists kiwify_webhook_inbox_status_idx on kiwify_webhook_inbox (status, created_at);

-- Migrate the current courtesy Premium user(s): provider in
-- ('dev','comp') are the existing courtesy mechanisms (devSetPremium and
-- comp/complimentary grants). Preserve them as courtesy.
insert into courtesy_grants (profile_id, granted_by, reason, access_until, created_at)
select profile_id, 'migration', 'Migrated from courtesy-granted Premium', access_until, created_at
from subscriptions
where provider in ('dev', 'comp') and status = 'active'
  and not exists (
    select 1 from courtesy_grants cg where cg.profile_id = subscriptions.profile_id
  );

-- Legacy courtesy rows keep provider='dev' (devSetPremium still manages them);
-- new admin grants use provider='courtesy'. Admin queries treat both as courtesy.
