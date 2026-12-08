-- Read-only preview of profiles whose Top 1 Global state differs from valid
-- rank-1 finishes in LEGENDS. Apply repairs only with:
--   node scripts/repair-top1-global.mjs --apply
-- The script defaults to dry-run and is intentionally not run automatically.
with group_sizes as (
  select league_group_id, count(*)::int as member_count
    from league_weekly_results
   group by league_group_id
),
legitimate as (
  select r.profile_id,
         count(distinct r.week_start_date)::int as legit_count,
         max(r.week_start_date) as last_legit_week
    from league_weekly_results r
    join group_sizes g on g.league_group_id = r.league_group_id
   where r.tier::text = 'LEGENDS'
     and r.rank = 1
     and r.weekly_xp > 0
     and g.member_count > 1
   group by r.profile_id
)
select p.id as profile_id,
       p.display_name,
       p.times_top_1_global as stored_count,
       coalesce(l.legit_count, 0) as legitimate_count,
       p.last_top_1_global_week as stored_last_week,
       l.last_legit_week
  from profiles p
  left join legitimate l on l.profile_id = p.id
 where p.times_top_1_global <> coalesce(l.legit_count, 0)
    or p.last_top_1_global_week is distinct from l.last_legit_week
    or exists (
      select 1
        from user_achievement_progress uap
       where uap.profile_id = p.id
         and uap.achievement_id = 'top_1_global'
         and coalesce(l.legit_count, 0) = 0
    )
    or (
      coalesce(l.legit_count, 0) > 0
      and not exists (
        select 1
          from user_achievement_progress uap
         where uap.profile_id = p.id
           and uap.achievement_id = 'top_1_global'
           and uap.current_value = l.legit_count
           and uap.unlocked_tier = 1
      )
    )
 order by p.display_name nulls last, p.id;
