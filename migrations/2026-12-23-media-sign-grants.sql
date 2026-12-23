-- Persistent per-user quota for signed Cloudinary upload grants.
-- Used by src/lib/db/media-quota.ts (consumeMediaSignGrant): one row per
-- profile per UTC day counting how many upload signatures were granted.
-- The table previously existed only on Neon (created manually) — databases
-- restored from dumps or built from db-schema.sql were missing it, causing
-- POST /api/media/sign to fail with 42P01.

create table if not exists media_sign_grants (
  profile_id text not null references profiles(id) on delete cascade,
  day date not null,
  grant_count integer not null default 0,
  primary key (profile_id, day)
);
