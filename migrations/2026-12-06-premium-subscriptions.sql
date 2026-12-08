-- Premium subscriptions (Kiwify) + entitlements support.
-- A user is Premium while they have a subscription row with an access-granting
-- status and access_until in the future. Access is NEVER deleted on expiry —
-- only the flag flips, so owned items (shields, themes, calendar connection)
-- keep working or degrade gracefully per the entitlement rules.

create table if not exists subscriptions (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  provider text not null default 'kiwify',
  provider_subscription_id text,
  provider_order_id text,
  buyer_email text,
  plan text not null check (plan in ('monthly', 'annual')),
  -- active: paying; late: renewal failed but paid period still valid;
  -- canceled: won't renew but keeps access until access_until; ended: no access.
  status text not null check (status in ('active', 'late', 'canceled', 'ended')),
  access_until timestamptz not null,
  raw jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One row per provider subscription: renewals update the same row.
create unique index if not exists subscriptions_provider_sub_uidx
  on subscriptions (provider, provider_subscription_id)
  where provider_subscription_id is not null;
create index if not exists subscriptions_profile_idx on subscriptions (profile_id);
create index if not exists subscriptions_email_idx on subscriptions (lower(buyer_email));

-- Append-only log of every webhook event for debugging/audit.
-- The dedup index makes webhook processing idempotent: Kiwify retries of the
-- same (order_id, event_type) delivery are ignored. Deliberately NOT keyed on
-- any delivery id.
create table if not exists subscription_events (
  id bigserial primary key,
  provider text not null,
  event_type text not null,
  provider_subscription_id text,
  provider_order_id text not null default '',
  profile_id text,
  payload jsonb,
  created_at timestamptz not null default now()
);

create unique index if not exists subscription_events_dedup_uidx
  on subscription_events (provider, provider_order_id, event_type);
create index if not exists subscription_events_sub_idx
  on subscription_events (provider, provider_subscription_id);

-- Privacy/display preference: hide the Premium badge next to the user's name.
alter table user_settings
  add column if not exists show_premium_badge boolean not null default true;
