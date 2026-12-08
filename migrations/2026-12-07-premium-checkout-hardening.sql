alter table subscriptions
  add column if not exists started_at timestamptz,
  add column if not exists next_billing_at timestamptz,
  add column if not exists payment_status text,
  add column if not exists provider_customer_id text;

alter table pending_subscriptions
  add column if not exists started_at timestamptz,
  add column if not exists next_billing_at timestamptz,
  add column if not exists payment_status text,
  add column if not exists provider_customer_id text;

create table if not exists premium_link_challenges (
  profile_id text primary key references profiles(id) on delete cascade,
  buyer_email text not null,
  code_hash text not null,
  attempts integer not null default 0 check (attempts between 0 and 5),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists premium_link_challenges_expiry_idx
  on premium_link_challenges (expires_at);
