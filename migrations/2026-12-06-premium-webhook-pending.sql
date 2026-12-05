-- Pending Kiwify purchases: webhook events that could not be linked to a
-- profile (unknown tracking param + unknown buyer email) are parked here and
-- attached when the user signs up / clicks "Já assinou?".
create table if not exists pending_subscriptions (
  id bigserial primary key,
  provider text not null default 'kiwify',
  provider_subscription_id text,
  provider_order_id text,
  buyer_email text not null,
  plan text not null check (plan in ('monthly', 'annual')),
  status text not null check (status in ('active', 'late', 'canceled', 'ended')),
  access_until timestamptz not null,
  raw jsonb,
  claimed_by text,
  created_at timestamptz not null default now()
);

-- Idempotent upsert key: one pending row per provider order.
create unique index if not exists pending_subscriptions_order_uidx
  on pending_subscriptions (provider, provider_order_id);
create index if not exists pending_subscriptions_email_idx
  on pending_subscriptions (lower(buyer_email));
