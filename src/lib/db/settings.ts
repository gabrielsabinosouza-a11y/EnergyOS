import type { Pool, PoolClient } from "pg";
import pool from "../db";
import type { UserSettings } from "@/types";
import { ensureProfile } from "./profiles";
import { ensureDefaultAuras, getOwnedAuras } from "./store";
import { ForbiddenError } from "../errors";
import { ValidationError, parseBoolean, parseEnum, parseOptionalTime, parseProfileId } from "./validation";
import { ENERGY_TYPES } from "@/lib/energy-assets";
import { SEASONS } from "@/config/seasons";

const SEASON_IDS = new Set<string>(SEASONS.map((s) => s.id));

const THEMES = ["system", "light", "dark"] as const;

interface SettingsRow {
  notifications_enabled: boolean;
  preferred_theme: UserSettings["preferredTheme"];
  sleep_time: string | null;
  focus_time: string | null;
  coins: number;
  sound_notifications_enabled: boolean;
  last_selected_aura: string | null;
  onboarding_completed: boolean;
  reminder_checkin_enabled: boolean;
  reminder_focus_enabled: boolean;
  reminder_sleep_enabled: boolean;
  seasonal_themes_enabled: boolean;
  seasonal_theme: string | null;
  store_notification_seen: boolean | null;
  daily_focus_ranking_visible?: boolean | null;
}

function toSettings(profileId: string, row: SettingsRow): UserSettings {
  return {
    profileId,
    notificationsEnabled: row.notifications_enabled,
    preferredTheme: row.preferred_theme,
    sleepTime: row.sleep_time ? row.sleep_time.slice(0, 5) : undefined,
    focusTime: row.focus_time ? row.focus_time.slice(0, 5) : undefined,
    coins: row.coins ?? 0,
    soundNotificationsEnabled: row.sound_notifications_enabled,
    lastSelectedAura: row.last_selected_aura ?? undefined,
    onboardingCompleted: row.onboarding_completed ?? false,
    reminderCheckinEnabled: row.reminder_checkin_enabled ?? false,
    reminderFocusEnabled: row.reminder_focus_enabled ?? false,
    reminderSleepEnabled: row.reminder_sleep_enabled ?? false,
    seasonalThemesEnabled: row.seasonal_themes_enabled ?? true,
    seasonalTheme: row.seasonal_theme ?? undefined,
    storeNotificationSeen: row.store_notification_seen ?? false,
    dailyFocusRankingVisible: row.daily_focus_ranking_visible ?? true,
  };
}

export async function getSettings(profileId: string): Promise<UserSettings> {
  parseProfileId(profileId);
  const result = await pool.query<SettingsRow>(
    `select notifications_enabled, preferred_theme, sleep_time, focus_time, coins, sound_notifications_enabled, last_selected_aura,
            onboarding_completed, reminder_checkin_enabled, reminder_focus_enabled, reminder_sleep_enabled,
            seasonal_themes_enabled, seasonal_theme, store_notification_seen, daily_focus_ranking_visible
     from user_settings where profile_id = $1`,
    [profileId],
  );
  if (!result.rows[0]) {
    return {
      profileId,
      notificationsEnabled: true,
      preferredTheme: "dark",
      coins: 0,
      soundNotificationsEnabled: true,
      onboardingCompleted: false,
      reminderCheckinEnabled: false,
      reminderFocusEnabled: false,
      reminderSleepEnabled: false,
      seasonalThemesEnabled: true,
      seasonalTheme: undefined,
      storeNotificationSeen: false,
      dailyFocusRankingVisible: true,
    };
  }
  return toSettings(profileId, result.rows[0]);
}

export interface SaveSettingsInput {
  notificationsEnabled?: boolean;
  preferredTheme?: UserSettings["preferredTheme"];
  sleepTime?: string | null;
  focusTime?: string | null;
  soundNotificationsEnabled?: boolean;
  onboardingCompleted?: boolean;
  reminderCheckinEnabled?: boolean;
  reminderFocusEnabled?: boolean;
  reminderSleepEnabled?: boolean;
  seasonalThemesEnabled?: boolean;
  seasonalTheme?: string | null;
}

/**
 * Persiste a flag "já vi a loja" — update pontual que NÃO mexe nas demais
 * preferências (diferente do saveSettings, que faz upsert completo).
 */
export async function setStoreNotificationSeen(profileId: string, seen: boolean): Promise<UserSettings> {
  parseProfileId(profileId);
  await ensureProfile(profileId);
  const result = await pool.query<SettingsRow>(
    `insert into user_settings (profile_id, store_notification_seen)
     values ($1, $2)
     on conflict (profile_id) do update set store_notification_seen = excluded.store_notification_seen
     returning notifications_enabled, preferred_theme, sleep_time, focus_time, coins, sound_notifications_enabled, last_selected_aura,
               onboarding_completed, reminder_checkin_enabled, reminder_focus_enabled, reminder_sleep_enabled,
               seasonal_themes_enabled, seasonal_theme, store_notification_seen, daily_focus_ranking_visible`,
    [profileId, seen],
  );
  return toSettings(profileId, result.rows[0]);
}

export async function saveSettings(profileId: string, input: SaveSettingsInput): Promise<UserSettings> {
  parseProfileId(profileId);
  await ensureProfile(profileId);

  const notificationsEnabled = parseBoolean(input.notificationsEnabled ?? true, "Notificações", true);
  const preferredTheme = parseEnum(input.preferredTheme ?? "dark", THEMES, "Tema");
  const sleepTime = input.sleepTime === undefined ? null : parseOptionalTime(input.sleepTime, "Horário de sono");
  const focusTime = input.focusTime === undefined ? null : parseOptionalTime(input.focusTime, "Horário de foco");
  const soundNotificationsEnabled = parseBoolean(input.soundNotificationsEnabled ?? true, "Sons de notificação", true);
  const onboardingCompleted = parseBoolean(input.onboardingCompleted ?? false, "Onboarding", true);
  const reminderCheckinEnabled = parseBoolean(input.reminderCheckinEnabled ?? false, "Lembrete de check-in", true);
  const reminderFocusEnabled = parseBoolean(input.reminderFocusEnabled ?? false, "Lembrete de foco", true);
  const reminderSleepEnabled = parseBoolean(input.reminderSleepEnabled ?? false, "Lembrete de sono", true);
  const seasonalThemesEnabled = parseBoolean(input.seasonalThemesEnabled ?? true, "Temas sazonais", true);
  // 'auto'/null = follow the calendar; a SeasonId forces that theme as a
  // per-user preview. undefined leaves the stored value untouched (partial
  // saves like onboardingCompleted must not reset the user's choice).
  let seasonalTheme: string | null = null;
  if (input.seasonalTheme !== undefined) {
    const raw = input.seasonalTheme;
    if (raw === null || raw === "auto") {
      seasonalTheme = null;
    } else if (SEASON_IDS.has(raw)) {
      seasonalTheme = raw;
    } else {
      throw new ValidationError("Tema sazonal inválido.");
    }
  }
  const seasonalThemeProvided = input.seasonalTheme !== undefined;

  const result = await pool.query<SettingsRow>(
    `insert into user_settings (profile_id, notifications_enabled, preferred_theme, sleep_time, focus_time, sound_notifications_enabled,
                                onboarding_completed, reminder_checkin_enabled, reminder_focus_enabled, reminder_sleep_enabled,
                                seasonal_themes_enabled, seasonal_theme)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     on conflict (profile_id) do update set
       notifications_enabled = excluded.notifications_enabled,
       preferred_theme = excluded.preferred_theme,
       sleep_time = excluded.sleep_time,
       focus_time = excluded.focus_time,
       sound_notifications_enabled = excluded.sound_notifications_enabled,
       onboarding_completed = excluded.onboarding_completed,
       reminder_checkin_enabled = excluded.reminder_checkin_enabled,
       reminder_focus_enabled = excluded.reminder_focus_enabled,
       reminder_sleep_enabled = excluded.reminder_sleep_enabled,
       seasonal_themes_enabled = excluded.seasonal_themes_enabled,
       seasonal_theme = case when $13::boolean then excluded.seasonal_theme else user_settings.seasonal_theme end
     returning notifications_enabled, preferred_theme, sleep_time, focus_time, coins, sound_notifications_enabled, last_selected_aura,
               onboarding_completed, reminder_checkin_enabled, reminder_focus_enabled, reminder_sleep_enabled,
               seasonal_themes_enabled, seasonal_theme, store_notification_seen, daily_focus_ranking_visible`,
    [profileId, notificationsEnabled, preferredTheme, sleepTime, focusTime, soundNotificationsEnabled,
     onboardingCompleted, reminderCheckinEnabled, reminderFocusEnabled, reminderSleepEnabled,
     seasonalThemesEnabled, seasonalTheme, seasonalThemeProvided],
  );
  return toSettings(profileId, result.rows[0]);
}

// Helper to add coins (used by quest claiming).
// Upserts the settings row so users without a saved settings row can still earn coins.
export async function addCoins(profileId: string, amount: number, db: Pool | PoolClient = pool): Promise<UserSettings> {
  parseProfileId(profileId);
  const result = await db.query<SettingsRow>(
    `insert into user_settings (profile_id, notifications_enabled, preferred_theme, sleep_time, focus_time, coins)
     values ($1, true, 'dark', null, null, $2)
     on conflict (profile_id) do update set coins = user_settings.coins + excluded.coins
     returning notifications_enabled, preferred_theme, sleep_time, focus_time, coins, sound_notifications_enabled, last_selected_aura,
               onboarding_completed, reminder_checkin_enabled, reminder_focus_enabled, reminder_sleep_enabled,
               seasonal_themes_enabled, seasonal_theme, store_notification_seen, daily_focus_ranking_visible`,
    [profileId, amount],
  );
  return toSettings(profileId, result.rows[0]);
}

/**
 * Persiste a aura/energia que o usuário escolheu por último para sessões de
 * foco — um update pontual que NÃO mexe nas demais preferências (diferente do
 * saveSettings, que faz upsert completo). Rejeita valores fora do conjunto
 * conhecido de auras.
 */
export async function setLastSelectedAura(profileId: string, auraType: string | null): Promise<UserSettings> {
  parseProfileId(profileId);
  if (auraType !== null && !(ENERGY_TYPES as readonly string[]).includes(auraType)) {
    throw new ValidationError("Energia inválida.");
  }
  await ensureProfile(profileId);
  if (auraType !== null) {
    // Equip requires ownership — a seasonal aura stays equippable forever once
    // owned, but it can never be equipped without a user_auras row.
    await ensureDefaultAuras(profileId);
    const owned = await getOwnedAuras(profileId);
    if (!owned.includes(auraType)) {
      throw new ForbiddenError("Você não possui esta energia.");
    }
  }
  const result = await pool.query<SettingsRow>(
    `insert into user_settings (profile_id, last_selected_aura)
     values ($1, $2)
     on conflict (profile_id) do update set last_selected_aura = excluded.last_selected_aura
     returning notifications_enabled, preferred_theme, sleep_time, focus_time, coins, sound_notifications_enabled, last_selected_aura,
               onboarding_completed, reminder_checkin_enabled, reminder_focus_enabled, reminder_sleep_enabled,
               seasonal_themes_enabled, seasonal_theme, store_notification_seen, daily_focus_ranking_visible`,
    [profileId, auraType],
  );
  return toSettings(profileId, result.rows[0]);
}

export async function setDailyFocusRankingVisible(profileId: string, visible: boolean): Promise<UserSettings> {
  parseProfileId(profileId);
  if (typeof visible !== "boolean") throw new ValidationError("Preferência de ranking inválida.");
  await ensureProfile(profileId);
  const result = await pool.query<SettingsRow>(
    `insert into user_settings (profile_id, daily_focus_ranking_visible)
     values ($1, $2)
     on conflict (profile_id) do update
       set daily_focus_ranking_visible = excluded.daily_focus_ranking_visible
     returning notifications_enabled, preferred_theme, sleep_time, focus_time, coins, sound_notifications_enabled, last_selected_aura,
               onboarding_completed, reminder_checkin_enabled, reminder_focus_enabled, reminder_sleep_enabled,
               seasonal_themes_enabled, seasonal_theme, store_notification_seen, daily_focus_ranking_visible`,
    [profileId, visible],
  );
  return toSettings(profileId, result.rows[0]);
}
