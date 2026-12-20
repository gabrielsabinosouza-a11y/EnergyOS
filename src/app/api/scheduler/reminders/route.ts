import type { NextRequest } from "next/server";
import { handleRoute, jsonOk } from "@/lib/http";
import pool from "@/lib/db";
import { tryCreateNotification } from "@/lib/db/notifications";
import { getActiveSeason, getNextSeasonStart, getSeasonEndDate, spDateKey } from "@/config/seasons";
import { runPremiumReminderSweep } from "@/lib/premium-reminder-dispatch";
import { endExpiredVacations, runVacationReminderSweep } from "@/lib/db/vacation";
import { secretEquals } from "@/lib/secret-compare";

/**
 * Scheduler endpoint for sending reminders.
 * Runs every minute via cron or can be called manually.
 * Secured with SECRET_HEADER environment variable.
 */
export async function POST(request: NextRequest) {
  return handleRoute(request, async () => {
    // Security check - require secret header
    const authHeader = request.headers.get("Authorization") || request.headers.get("x-scheduler-secret");
    const expectedSecret = process.env.SCHEDULER_SECRET;
    const provided = authHeader?.replace(/^Bearer\s+/i, "");

    if (!secretEquals(provided, expectedSecret)) {
      return jsonOk({ error: "Unauthorized" }, 401);
    }

    const vacationsEnded = await endExpiredVacations();
    const vacationReminders = await runVacationReminderSweep();

    // Get current time in America/Sao_Paulo
    const nowInSP = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
    const nowInUTC = new Date(nowInSP.toISOString());

    // Find reminders due in the last minute window
    // We look for plans whose start_time - reminder_offset_min falls within the current minute
    const minuteWindowStart = new Date(nowInUTC);
    minuteWindowStart.setSeconds(0, 0);
    const minuteWindowEnd = new Date(minuteWindowStart);
    minuteWindowEnd.setSeconds(59, 999);

    // Query for occurrences with reminders due now
    // This needs to handle both legacy weekly_plans and recurring series
    const result = await pool.query(`
      with reminder_window as (
        select
          w.id as plan_id,
          w.profile_id,
          w.title,
          w.reminder_offset_min,
          w.start_time,
          w.plan_date,
          null as series_id,
          null as occurrence_id,
          w.category_id,
          c.name as category_name,
          c.color as category_color
        from weekly_plans w
        join categories c on c.id = w.category_id
        where w.reminder_offset_min is not null
          and w.reminder_offset_min >= 0
          and w.completed_at is null

        union all

        select
          occ.id as plan_id,
          s.profile_id,
          coalesce(occ.override_title, s.title) as title,
          coalesce(occ.reminder_offset_min, s.reminder_offset_min) as reminder_offset_min,
          coalesce(occ.override_start_time, s.start_time) as start_time,
          occ.occurrence_date as plan_date,
          s.id as series_id,
          occ.id as occurrence_id,
          s.category_id,
          c.name as category_name,
          c.color as category_color
        from weekly_plan_series s
        join categories c on c.id = s.category_id
        left join weekly_plan_occurrences occ on occ.series_id = s.id and occ.skipped = false and occ.completed_at is null
        where s.reminder_offset_min is not null
          and s.reminder_offset_min >= 0
          and s.archived = false
      )
      select * from reminder_window
      where reminder_offset_min is not null
        and start_time is not null
        and not exists (
          select 1 from vacation_periods vacation
           where vacation.user_id = reminder_window.profile_id
             and vacation.status = 'active'
             and vacation.planned_end_at > now()
        )
    `);

    const dueReminders = result.rows;

    // For each due reminder, check if we've already sent it
    const sentReminders = [];

    for (const reminder of dueReminders) {
      const startTime = reminder.start_time;
      const offsetMin = reminder.reminder_offset_min;

      // Calculate the reminder time
      const [hours, minutes] = startTime.split(':').map(Number);
      const planDateTime = new Date(reminder.plan_date);
      planDateTime.setHours(hours, minutes, 0, 0);

      const reminderTime = new Date(planDateTime);
      reminderTime.setMinutes(reminderTime.getMinutes() - offsetMin);

      // Check if this reminder is due now (within the current minute window)
      const reminderTimeUTC = new Date(reminderTime.toLocaleString("en-US", { timeZone: "UTC" }));
      if (reminderTimeUTC < minuteWindowStart || reminderTimeUTC > minuteWindowEnd) {
        continue;
      }

      // Create idempotency key
      const referenceKey = `${reminder.series_id || reminder.plan_id}:${reminder.plan_date}:${offsetMin}min`;
      const channel = 'in_app'; // We'll use in-app first, push later

      // Check if we've already sent this reminder
      const existing = await pool.query(
        `select id from reminder_deliveries where reference_key = $1 and channel = $2 and delivery_status = 'sent'`,
        [referenceKey, channel]
      );

      if (existing.rows.length > 0) {
        continue; // Already sent
      }

      // Send in-app notification via service worker
      // We store a record that will be picked up by the running app
      await pool.query(
        `insert into reminder_deliveries (reference_key, plan_title, profile_id, reminder_offset_min, scheduled_at, sent_at, delivery_status, channel, series_id, occurrence_id)
         values ($1, $2, $3, $4, $5, $5, 'sent', $6, $7, $8)`,
        [
          referenceKey,
          reminder.title,
          reminder.profile_id,
          offsetMin,
          nowInUTC,
          channel,
          reminder.series_id,
          reminder.occurrence_id,
        ]
      );

      sentReminders.push({
        planTitle: reminder.title,
        planDate: reminder.plan_date,
        startTime: startTime,
        offsetMin: offsetMin,
        profileId: reminder.profile_id,
      });
    }

    const streakWarnings = await pool.query<{ profile_id: string; current_streak: number; today: string }>(
      `with clock as (
         select now() at time zone 'America/Sao_Paulo' as local_now
       ), settings as (
         select s.profile_id,
                coalesce(
                  case when s.reminder_sleep_enabled then s.sleep_time end,
                  case when s.reminder_focus_enabled then s.focus_time end
                ) as reminder_time
         from user_settings s
         where s.notifications_enabled = true
           and (s.reminder_sleep_enabled or s.reminder_focus_enabled)
           and not exists (
             select 1 from vacation_periods vacation
              where vacation.user_id = s.profile_id
                and vacation.status = 'active'
                and vacation.planned_end_at > now()
           )
       )
       select p.id as profile_id, p.current_streak,
              to_char(clock.local_now::date, 'YYYY-MM-DD') as today
       from profiles p
       join settings s on s.profile_id = p.id
       cross join clock
       where p.current_streak > 0
         and s.reminder_time is not null
         and to_char(clock.local_now, 'HH24:MI') = to_char(s.reminder_time, 'HH24:MI')
         and exists (
           select 1 from focus_sessions yesterday
           where yesterday.profile_id = p.id
             and yesterday.ended_at is not null
             and yesterday.duration_minutes >= 1
             and (yesterday.ended_at at time zone 'America/Sao_Paulo')::date = clock.local_now::date - 1
           union all
           select 1 from streak_shield_usage protected
           where protected.profile_id = p.id
             and protected.used_on_date = clock.local_now::date - 1
         )
         and not exists (
           select 1 from focus_sessions today
           where today.profile_id = p.id
             and today.ended_at is not null
             and today.duration_minutes >= 1
             and (today.ended_at at time zone 'America/Sao_Paulo')::date = clock.local_now::date
         )`,
    );
    for (const profile of streakWarnings.rows) {
      await tryCreateNotification({
        userId: profile.profile_id,
        type: "streak_warning",
        title: "Sua sequência está em risco",
        body: `Complete uma sessão de foco hoje para manter seus ${profile.current_streak} dias de sequência.`,
        data: { url: "/dashboard", date: profile.today },
        idempotencyKey: `streak-warning:${profile.today}`,
      });
    }

    const seasonNow = new Date();
    const activeSeason = getActiveSeason(seasonNow);
    if (activeSeason) {
      const recipients = await pool.query<{ profile_id: string }>(
        `select s.profile_id from user_settings s
          where s.notifications_enabled = true
            and not exists (
              select 1 from vacation_periods vacation
               where vacation.user_id = s.profile_id
                 and vacation.status = 'active'
                 and vacation.planned_end_at > now()
            )`,
      );
      const start = getNextSeasonStart(activeSeason, new Date(seasonNow.getTime() - 60_000));
      const end = getSeasonEndDate(activeSeason, seasonNow);
      const started = seasonNow.getTime() >= start.getTime() && seasonNow.getTime() - start.getTime() < 60_000;
      const ending = end.getTime() >= seasonNow.getTime() && end.getTime() - seasonNow.getTime() < 60_000;
      for (const recipient of recipients.rows) {
        if (started) {
          await tryCreateNotification({
            userId: recipient.profile_id,
            type: "seasonal_event",
            title: `${activeSeason.name} começou!`,
            body: `O evento sazonal ${activeSeason.name} está no ar.`,
            data: { url: "/loja", season: activeSeason.id },
            idempotencyKey: `season:${activeSeason.id}:start:${spDateKey(start)}`,
          });
        }
        if (ending) {
          await tryCreateNotification({
            userId: recipient.profile_id,
            type: "seasonal_event",
            title: `${activeSeason.name} está terminando`,
            body: "Aproveite os últimos momentos do evento sazonal.",
            data: { url: "/loja", season: activeSeason.id },
            idempotencyKey: `season:${activeSeason.id}:end:${spDateKey(end)}`,
          });
        }
      }
    }

    // Premium Smart Reminders: per-timezone two-slot sweep with cap,
    // quiet hours, min gap and skip-if-done (idempotent via delivery log).
    let premiumSweep: Awaited<ReturnType<typeof runPremiumReminderSweep>> | null = null;
    let premiumError: string | null = null;
    try {
      premiumSweep = await runPremiumReminderSweep(new Date());
    } catch (error) {
      premiumError = error instanceof Error ? error.message : String(error);
      console.error("[scheduler] Premium reminder sweep failed.", premiumError);
    }

    return jsonOk({
      success: true,
      vacationsEnded,
      vacationReminders,
      remindersSent: sentReminders.length,
      streakWarningsSent: streakWarnings.rowCount ?? 0,
      reminders: sentReminders,
      premiumSweep,
      premiumError,
    });
  });
}

export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    // Health check endpoint
    return jsonOk({ status: "ok", timestamp: new Date().toISOString() });
  });
}
