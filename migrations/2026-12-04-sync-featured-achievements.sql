-- Sync user_achievement_progress.is_featured/featured_order from
-- profiles.featured_achievements (the canonical "Destaques" selection written
-- by PATCH /api/profile). Profiles whose featured_achievements is empty keep
-- their legacy is_featured flags untouched — the public profile falls back to
-- those flags when the array is empty, so nothing is lost.
-- Idempotent: safe to re-run.

begin;

-- Clear stale flags only for profiles that have an explicit selection.
update user_achievement_progress uap
set is_featured = false, featured_order = null
where uap.profile_id in (
  select id from profiles
  where featured_achievements is not null and cardinality(featured_achievements) > 0
);

-- Re-apply the explicit selection with its ordering (1-based, array order).
update user_achievement_progress uap
set is_featured = true, featured_order = t.ord
from profiles p
cross join lateral unnest(p.featured_achievements) with ordinality as t(achievement_id, ord)
where p.id = uap.profile_id
  and uap.achievement_id = t.achievement_id
  and p.featured_achievements is not null
  and cardinality(p.featured_achievements) > 0;

commit;
