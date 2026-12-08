import type { Pool, PoolClient } from "pg";
import pool from "../db";
import type { UserSettings } from "@/types";
import { ensureProfile } from "./profiles";
import { ensureDefaultAuras, getOwnedAuras } from "./store";
import { ForbiddenError } from "../errors";
import { ValidationError, parseBoolean, parseEnum, parseOptionalTime, parseProfileId } from "./validation";
import { ENERGY_TYPES } from "@/lib/energy-assets";
import { SEASONS } from "@/config/seasons";

const SEASON_IDS = new Set<string>([...SEASONS.map((s) => s.id), "prime"]);

const THEMES = ["system", "light", "dark"] as const;

const LANGUAGES = ["pt-BR", "es", "en"] as const;

interface SettingsRow {
  notifications_enabled: boolean;
  preferred_theme: UserSettings["preferredTheme"];
  timezone?: string;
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
  prime_effects_enabled: boolean | null;
  store_notification_seen: boolean | null;
  daily_focus_ranking_visible?: boolean | null;
  show_premium_badge?: boolean | null;
  language?: string | null;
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
    primeEffectsEnabled: row.prime_effects_enabled ?? true,
    storeNotificationSeen: row.store_notification_seen ?? false,
    dailyFocusRankingVisible: row.daily_focus_ranking_visible ?? true,
    showPremiumBadge: row.show_premium_badge ?? true,
    language: (row.language as UserSettings["language"]) ?? "pt-BR",
  };
}

export async function getSettings(profileId: string): Promise<UserSettings> {
  parseProfileId(profileId);
  const result = await pool.query<SettingsRow>(
    `select notifications_enabled, preferred_theme, sleep_time, focus_time, coins, sound_notifications_enabled, last_selected_aura,
            onboarding_completed, reminder_checkin_enabled, reminder_focus_enabled, reminder_sleep_enabled,
            seasonal_themes_enabled, seasonal_theme, prime_effects_enabled, store_notification_seen, daily_focus_ranking_visible, show_premium_badge, language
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
      primeEffectsEnabled: true,
      storeNotificationSeen: false,
      dailyFocusRankingVisible: true,
      showPremiumBadge: true,
      language: "pt-BR",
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
  primeEffectsEnabled?: boolean;
  showPremiumBadge?: boolean;
  language?: UserSettings["language"];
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
               seasonal_themes_enabled, seasonal_theme, prime_effects_enabled, store_notification_seen, daily_focus_ranking_visible, show_premium_badge, language`,
    [profileId, seen],
  );
  return toSettings(profileId, result.rows[0]);
}

export function buildSettingsUpsert(profileId: string, input: SaveSettingsInput): { query: string; values: unknown[] } | null {
  const columns = ["profile_id"];
  const values: unknown[] = [profileId];
  const updates: string[] = [];
  const add = (column: string, value: unknown) => {
    columns.push(column);
    values.push(value);
    updates.push(`${column} = excluded.${column}`);
  };

  if (input.notificationsEnabled !== undefined) add("notifications_enabled", parseBoolean(input.notificationsEnabled, "Notificações"));
  if (input.preferredTheme !== undefined) add("preferred_theme", parseEnum(input.preferredTheme, THEMES, "Tema"));
  if (input.sleepTime !== undefined) add("sleep_time", parseOptionalTime(input.sleepTime, "Horário de sono"));
  if (input.focusTime !== undefined) add("focus_time", parseOptionalTime(input.focusTime, "Horário de foco"));
  if (input.soundNotificationsEnabled !== undefined) add("sound_notifications_enabled", parseBoolean(input.soundNotificationsEnabled, "Sons de notificação"));
  if (input.onboardingCompleted !== undefined) add("onboarding_completed", parseBoolean(input.onboardingCompleted, "Onboarding"));
  if (input.reminderCheckinEnabled !== undefined) add("reminder_checkin_enabled", parseBoolean(input.reminderCheckinEnabled, "Lembrete de check-in"));
  if (input.reminderFocusEnabled !== undefined) add("reminder_focus_enabled", parseBoolean(input.reminderFocusEnabled, "Lembrete de foco"));
  if (input.reminderSleepEnabled !== undefined) add("reminder_sleep_enabled", parseBoolean(input.reminderSleepEnabled, "Lembrete de sono"));
  if (input.seasonalThemesEnabled !== undefined) add("seasonal_themes_enabled", parseBoolean(input.seasonalThemesEnabled, "Temas sazonais"));
  if (input.primeEffectsEnabled !== undefined) add("prime_effects_enabled", parseBoolean(input.primeEffectsEnabled, "Efeitos avançados"));
  if (input.showPremiumBadge !== undefined) add("show_premium_badge", parseBoolean(input.showPremiumBadge, "Badge Premium"));
  if (input.language !== undefined) add("language", parseEnum(input.language, LANGUAGES, "Idioma"));

  // null = nunca escolheu (Premium usa o tema padrão Synthwave); "auto" =
  // escolha explícita pelo calendário; sazonais/"prime" = tema manual.
  if (input.seasonalTheme !== undefined) {
    const raw = input.seasonalTheme;
    if (raw === null) {
      add("seasonal_theme", null);
    } else if (raw === "auto") {
      add("seasonal_theme", "auto");
    } else if (SEASON_IDS.has(raw)) {
      add("seasonal_theme", raw);
    } else {
      throw new ValidationError("Tema sazonal inválido.");
    }
  }

  if (updates.length === 0) return null;
  return {
    query: `insert into user_settings (${columns.join(", ")})
     values (${values.map((_, index) => `$${index + 1}`).join(", ")})
     on conflict (profile_id) do update set ${updates.join(", ")}
     returning notifications_enabled, preferred_theme, sleep_time, focus_time, coins, sound_notifications_enabled, last_selected_aura,
               onboarding_completed, reminder_checkin_enabled, reminder_focus_enabled, reminder_sleep_enabled,
               seasonal_themes_enabled, seasonal_theme, prime_effects_enabled, store_notification_seen, daily_focus_ranking_visible, show_premium_badge, language, timezone`,
    values,
  };
}

export async function saveSettings(profileId: string, input: SaveSettingsInput): Promise<UserSettings> {
  parseProfileId(profileId);
  await ensureProfile(profileId);
  const upsert = buildSettingsUpsert(profileId, input);
  if (!upsert) return getSettings(profileId);

  const result = await pool.query<SettingsRow>(
    upsert.query,
    upsert.values,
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
               seasonal_themes_enabled, seasonal_theme, prime_effects_enabled, store_notification_seen, daily_focus_ranking_visible, show_premium_badge, language`,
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
               seasonal_themes_enabled, seasonal_theme, prime_effects_enabled, store_notification_seen, daily_focus_ranking_visible, show_premium_badge, language`,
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
               seasonal_themes_enabled, seasonal_theme, prime_effects_enabled, store_notification_seen, daily_focus_ranking_visible, show_premium_badge, language`,
    [profileId, visible],
  );
  return toSettings(profileId, result.rows[0]);
}
