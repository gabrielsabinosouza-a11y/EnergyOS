-- Profile Title System: Single equipped title per user
-- Supports CREATOR, SUPER, PREMIUM, and future titles
-- Separates display titles from permissions (role remains unchanged)

-- Create enum for available titles
DO $$ BEGIN
  CREATE TYPE profile_title AS ENUM ('CREATOR', 'SUPER', 'PREMIUM');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Add equipped_title column to profiles
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS equipped_title profile_title;

-- Create user_titles table to track owned titles
CREATE TABLE IF NOT EXISTS user_titles (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  title profile_title not null,
  owned_at timestamptz not null default now(),
  reason text, -- 'creator_status', 'premium_subscription', 'admin_grant', etc.
  unique (profile_id, title)
);

-- Create index for quick lookup of user's titles
CREATE INDEX IF NOT EXISTS user_titles_profile_idx ON user_titles(profile_id);

-- Backfill existing titles based on current profile state
-- Users with role='admin' get CREATOR title
INSERT INTO user_titles (profile_id, title, reason)
SELECT id, 'CREATOR', 'admin_status'
FROM profiles
WHERE role = 'admin'
ON CONFLICT (profile_id, title) DO NOTHING;

-- Users with is_premium=true get PREMIUM title (if such column exists)
-- This is a placeholder; adjust based on actual premium tracking
-- INSERT INTO user_titles (profile_id, title, reason)
-- SELECT id, 'PREMIUM', 'premium_subscription'
-- FROM profiles
-- WHERE is_premium = true
-- ON CONFLICT (profile_id, title) DO NOTHING;

-- Auto-equip the first title for users who own titles but have no equipped title
UPDATE profiles p
SET equipped_title = (
  SELECT title FROM user_titles
  WHERE profile_id = p.id
  ORDER BY owned_at ASC
  LIMIT 1
)
WHERE equipped_title IS NULL
  AND EXISTS (SELECT 1 FROM user_titles WHERE profile_id = p.id);
