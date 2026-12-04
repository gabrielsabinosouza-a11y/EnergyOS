import pool from "../db";
import type { DailyFocusResponseRow } from "@/lib/daily-focus-leaderboard";

interface DailyFocusRow {
  bucket: "top" | "viewer";
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  badge: "TOP 1" | "CREATOR" | null;
  total_minutes: number | string;
  reached_at: Date | string;
  visible: boolean;
  rank: number | string;
}

export async function getDailyFocusLeaderboardRows(
  viewerId: string,
  date: string,
  requestedCount: number,
): Promise<DailyFocusResponseRow[]> {
  const result = await pool.query<DailyFocusRow>(
    `with daily_totals as (
       select p.id as user_id,
              p.display_name,
              p.photo_url as avatar_url,
              case
                when p.role = 'admin' then 'CREATOR'
                when coalesce(p.times_top_1_global, 0) > 0 then 'TOP 1'
                else null
              end as badge,
              sum(fs.duration_minutes)::int as total_minutes,
              max(fs.ended_at) as reached_at,
              coalesce(us.daily_focus_ranking_visible, true) as visible
         from focus_sessions fs
         join profiles p on p.id = fs.profile_id
         left join user_settings us on us.profile_id = fs.profile_id
        where fs.focus_date = $1::date
          and fs.ended_at is not null
          and fs.duration_minutes > 0
          and (fs.status is null or fs.status::text = 'completed')
          and (fs.end_reason is null or fs.end_reason = 'completed')
        group by p.id, p.display_name, p.photo_url, p.role, p.times_top_1_global,
                 coalesce(us.daily_focus_ranking_visible, true)
     ),
     public_ranked as (
       select daily_totals.*,
              row_number() over (order by total_minutes desc, reached_at asc, user_id asc)::int as rank
         from daily_totals
        where visible
     ),
     private_ranked as (
       select daily_totals.*,
              row_number() over (order by total_minutes desc, reached_at asc, user_id asc)::int as rank
         from daily_totals
     ),
     response_rows as (
       select 'top'::text as bucket, user_id, display_name, avatar_url, badge,
              total_minutes, reached_at, visible, rank
         from public_ranked
        where rank <= $3
       union all
       select 'viewer'::text as bucket, user_id, display_name, avatar_url, badge,
              total_minutes, reached_at, visible, rank
         from public_ranked
        where user_id = $2
       union all
       select 'viewer'::text as bucket, user_id, display_name, avatar_url, badge,
              total_minutes, reached_at, visible, rank
         from private_ranked
        where user_id = $2 and not visible
     )
     select bucket, user_id, display_name, avatar_url, badge, total_minutes,
            reached_at, visible, rank
       from response_rows
      order by case when bucket = 'top' then 0 else 1 end, rank`,
    [date, viewerId, requestedCount],
  );

  return result.rows.map((row) => ({
    bucket: row.bucket,
    userId: row.user_id,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    badge: row.badge,
    totalMinutes: Number(row.total_minutes),
    reachedAt: typeof row.reached_at === "string" ? row.reached_at : row.reached_at.toISOString(),
    visible: row.visible,
    rank: Number(row.rank),
  }));
}
