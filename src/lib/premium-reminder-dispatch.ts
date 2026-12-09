import {
  applyGuardrails,
  dueSlots,
  minutesOfDay,
  type SlotCandidate,
} from "./premium-reminder-schedule";
import {
  buildSlotMessage,
  isActionDone,
  listActivePremiumSlots,
  localDateKey,
  localHHMM,
  mirrorToNotificationCenter,
  recordDelivery,
  sentTodayMinutes,
  updateIgnoredStreak,
  type DueCandidate,
  type SlotType,
} from "./db/premium-reminders";
import { getActiveSubscriptions, markSubscriptionFailures } from "./db/push-subscriptions";
import { sendPush } from "./push/web-push";

export interface SweepResult {
  scannedProfiles: number;
  sent: number;
  skippedDone: number;
  skippedQuietHours: number;
  skippedCap: number;
  skippedGap: number;
  alreadySent: number;
  errors: number;
}

interface ProfileGroup {
  profileId: string;
  timezone: string;
  language: string;
  quietStart: string;
  quietEnd: string;
  dailyCap: number;
  slots: DueCandidate[];
}

function groupByProfile(candidates: DueCandidate[]): ProfileGroup[] {
  const groups = new Map<string, ProfileGroup>();
  for (const candidate of candidates) {
    const group = groups.get(candidate.profileId) ?? {
      profileId: candidate.profileId,
      timezone: candidate.timezone,
      language: candidate.language,
      quietStart: candidate.quietStart,
      quietEnd: candidate.quietEnd,
      dailyCap: candidate.dailyCap,
      slots: [],
    };
    group.slots.push(candidate);
    groups.set(candidate.profileId, group);
  }
  return [...groups.values()];
}

/**
 * One tick of the Premium Smart Reminders scheduler. Runs every minute from
 * the cron-backed /api/scheduler/reminders endpoint. Idempotent: the
 * premium_reminder_events unique key guarantees a slot fires at most once per
 * local day even if the cron overlaps.
 */
export async function runPremiumReminderSweep(now = new Date()): Promise<SweepResult> {
  const result: SweepResult = {
    scannedProfiles: 0,
    sent: 0,
    skippedDone: 0,
    skippedQuietHours: 0,
    skippedCap: 0,
    skippedGap: 0,
    alreadySent: 0,
    errors: 0,
  };

  const candidates = await listActivePremiumSlots();
  const groups = groupByProfile(candidates);
  result.scannedProfiles = groups.length;

  for (const group of groups) {
    const localTime = localHHMM(group.timezone, now);
    const dateKey = localDateKey(group.timezone, now);
    if (!localTime || !dateKey) {
      result.errors += 1;
      continue;
    }
    const currentMinute = minutesOfDay(localTime) ?? -1;
    const due = dueSlots(
      group.slots.map((slot): SlotCandidate => ({
        reminderType: slot.reminderType,
        slotIndex: slot.slotIndex,
        time: slot.slotTime,
      })),
      currentMinute,
    );
    if (due.length === 0) continue;

    const sentToday = await sentTodayMinutes(group.profileId, dateKey);
    const { allowed, blocked } = applyGuardrails({
      candidates: due,
      sentTodayMinutes: sentToday,
      quietStart: group.quietStart,
      quietEnd: group.quietEnd,
      dailyCap: group.dailyCap,
      currentMinute,
    });
    for (const { reason } of blocked) {
      if (reason === "quiet_hours") result.skippedQuietHours += 1;
      else if (reason === "daily_cap") result.skippedCap += 1;
      else result.skippedGap += 1;
    }

    for (const slot of allowed) {
      try {
        const done = await isActionDone(group.profileId, slot.reminderType, group.timezone, dateKey);
        if (done) {
          result.skippedDone += 1;
          continue;
        }
        await updateIgnoredStreak(group.profileId, slot.reminderType, slot.slotIndex);

        const message = await buildSlotMessage({
          profileId: group.profileId,
          timezone: group.timezone,
          language: group.language,
          type: slot.reminderType,
          slotIndex: slot.slotIndex,
          dateKey,
        });
        const record = await recordDelivery({
          profileId: group.profileId,
          dateKey,
          type: slot.reminderType,
          slotIndex: slot.slotIndex,
          slotTime: slot.time,
          channel: "push",
          title: message.title,
          body: message.body,
          url: message.url,
          now,
        });
        if (!record) {
          result.alreadySent += 1;
          continue;
        }

        const subscriptions = await getActiveSubscriptions(group.profileId);
        if (subscriptions.length > 0) {
          const push = await sendPush(
            subscriptions,
            {
              title: record.title,
              body: record.body,
              tag: `premium-${record.type}-${record.slotIndex}`,
              url: record.url,
              icon: "/Icons_energy_OS/icon-192.png",
              deliveryKey: record.deliveryKey,
              settingsUrl: "/configuracoes?reduce=1#reminders",
            },
          );
          await markSubscriptionFailures(push.deadEndpoints, push.errors);
        } else {
          // No push endpoint: the client's local scheduler fires the OS
          // notification at the slot time; we still log the delivery and
          // mirror to the in-app bell.
        }
        await mirrorToNotificationCenter(group.profileId, record);
        result.sent += 1;
      } catch (error) {
        result.errors += 1;
        console.error("[premium-reminders] Failed to deliver slot.", {
          profileId: group.profileId,
          type: slot.reminderType,
          slotIndex: slot.slotIndex,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }
  return result;
}

export type { SlotType };
