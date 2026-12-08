-- Purchase email links: proved ownership of the Kiwify buyer email via a
-- one-time code. One purchase email can belong to only ONE EnergyOS account.
create table if not exists purchase_email_links (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  buyer_email text not null,
  verified_at timestamptz not null default now()
);

-- buyer_email is always stored normalized (trim + lowercase) by the app.
create unique index if not exists purchase_email_links_email_uidx
  on purchase_email_links (buyer_email);
create index if not exists purchase_email_links_profile_idx
  on purchase_email_links (profile_id);

-- Rate-limit log for claim code requests (no codes or secrets stored here).
create table if not exists premium_link_requests (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  buyer_email text not null,
  created_at timestamptz not null default now()
);

create index if not exists premium_link_requests_profile_idx
  on premium_link_requests (profile_id, created_at);
create index if not exists premium_link_requests_email_idx
  on premium_link_requests (buyer_email, created_at);
