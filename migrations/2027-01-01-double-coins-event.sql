-- Double Coins event feature: coin potion inventory reuses user_potions
-- (item_type='coin_boost_2x'); these tables mirror the XP boost ones.

create table if not exists active_coin_boost (
  profile_id text primary key references profiles(id) on delete cascade,
  multiplier integer not null default 2,
  activated_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists active_coin_boost_expires_idx on active_coin_boost(expires_at);

create table if not exists coin_boost_purchase_requests (
  profile_id text not null references profiles(id) on delete cascade,
  idempotency_key uuid not null,
  requested_quantity integer not null,
  balance integer not null,
  potion_quantity integer not null,
  created_at timestamptz not null default now(),
  primary key (profile_id, idempotency_key)
);
