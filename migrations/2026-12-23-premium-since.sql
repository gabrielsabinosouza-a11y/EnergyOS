-- Premium "Membro desde" tracking + achievement.
--
-- premium_since: start of the CURRENT continuous Premium streak. It is kept
-- in sync by ensurePremiumSince() (earliest active subscription start, with
-- created_at as fallback) and reads gate on isPremium, so a lapse simply
-- yields tier 0 and a resubscribe restarts the clock.
--
-- seen_premium_since_tier: last celebrated tier of the "Membro Premium
-- desde" achievement (mirrors seen_rank_tier) — drives the once-per-tier
-- celebration modal, including the instant tier-3 unlock of annual plans.

alter table profiles add column if not exists premium_since timestamptz;
alter table profiles add column if not exists seen_premium_since_tier integer not null default 0;

-- Backfill for users who are Premium right now: prefer the real Kiwify
-- activation timestamp (subscriptions.started_at, falling back to the row's
-- created_at for legacy rows where started_at was never captured); users
-- with Premium but no subscription row fall back to their signup date.
update profiles p
set premium_since = coalesce(
  (
    select min(coalesce(s.started_at, s.created_at))
    from subscriptions s
    where s.profile_id = p.id
      and s.status = any('{active,late,canceled}'::text[])
      and s.access_until > now()
  ),
  p.created_at
)
where exists (
  select 1
  from subscriptions s
  where s.profile_id = p.id
    and s.status = any('{active,late,canceled}'::text[])
    and s.access_until > now()
);

-- Registry row required by the user_achievement_progress /
-- achievement_rewards foreign keys.
insert into achievements (id, title, description, category) values
  ('premium_since', 'Membro Premium desde', 'Tempo como usuário Premium', 'premium')
on conflict (id) do nothing;
