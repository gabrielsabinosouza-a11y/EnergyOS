-- Pending subscriptions: Kiwify webhooks that arrived before user signup or with unmatched email.
-- These are parked here and claimed later when the user logs in with the matching email.

create table if not exists pending_subscriptions (
  id bigserial primary key,
  provider text not null default 'kiwify',
  provider_subscription_id text,
  provider_order_id text not null unique,
  buyer_email text not null,
  plan text not null check (plan in ('monthly', 'annual')),
  status text not null check (status in ('active', 'late', 'canceled', 'ended')),
  access_until timestamptz not null,
  started_at timestamptz,
  next_billing_at timestamptz,
  payment_status text,
  provider_customer_id text,
  raw jsonb,
  claimed_by text references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists pending_subscriptions_email_idx
  on pending_subscriptions (lower(buyer_email));
create index if not exists pending_subscriptions_claimed_idx
  on pending_subscriptions (claimed_by);
create index if not exists pending_subscriptions_status_idx
  on pending_subscriptions (status);
