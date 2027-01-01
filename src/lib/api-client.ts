import type { AchievementProgress, Category, DailyCheckin, DailyQuest, DirectMessage, FocusSession, FriendRequest, FriendSummary, GroupDetail, GroupInvite, GroupMessage, GroupPinnedMessage, GroupSummary, Insight, KanbanLabel, KanbanTask, LeagueSnapshot, Metric, PinDurationDays, ProfileData, PublicProfile, QuestProgressWithQuest, StreakDayStatus, Task, User, DailyCheckin as _DailyCheckin, UserDailyTask, UserSearchResult, UserSettings, UserXP, WeeklyPlan, WeeklyPlanItem, WeeklyPlanSeries } from "@/types";
import type { UpdateFeaturedAchievementsInput, UpdateFeaturedAchievementsResult } from "@/lib/profile-highlights";
import type { GoalFrequency } from "@/lib/db/goals";
import type { GoalLogAction, GoalLogEntry } from "@/lib/db/goal-logs";
import type { HabitFrequency, HabitWithCompletion } from "@/lib/db/habits";
import type { GoalWithProgress } from "@/lib/db/goals";
import type { GroupAchievementUnlock } from "@/lib/db/group-achievement-config";
import type { StreakInfo, TaskProgress } from "@/lib/db/tasks";
import type { SonoData } from "@/lib/db/sono";
import type { DailyFocusLeaderboardResponse } from "@/lib/daily-focus-leaderboard";
import type { AppNotification } from "@/lib/db/notifications";
import type {
  CalendarSyncState,
  GoogleCalendarEvent,
  GoogleCalendarEventInput,
  GoogleCalendarEventScope,
} from "@/lib/google-calendar-types";

export interface DashboardSnapshot {
  user: User;
  tasks: Task[];
  checkins: DailyCheckin[];
  metrics: Metric[];
  insights: Insight[];
  taskProgress: TaskProgress;
  streak: StreakInfo;
  weeklyFocusMinutes: number;
}

export interface ApiError {
  error: string;
  details?: Record<string, string>;
  session?: unknown;
}

/**
 * Checks if Firebase auth is properly configured (client-side).
 * Returns false if NEXT_PUBLIC_FIREBASE_API_KEY or NEXT_PUBLIC_FIREBASE_PROJECT_ID are missing.
 */
export async function isAuthConfigured(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const { auth } = await import("@/lib/firebase");
  return auth !== null;
}

async function authToken(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  const { auth } = await import("@/lib/firebase");
  if (!auth) {
    if (!(window as unknown as { __firebaseConfigErrorLogged?: boolean }).__firebaseConfigErrorLogged) {
      console.error("[Auth Error] Firebase auth is not configured. Please check NEXT_PUBLIC_FIREBASE_* environment variables.");
      (window as unknown as { __firebaseConfigErrorLogged?: boolean }).__firebaseConfigErrorLogged = true;
    }
    return null;
  }

  if (typeof auth.authStateReady === "function") {
    await auth.authStateReady();
  } else {
    await new Promise<void>((resolve) => {
      const unsub = auth.onAuthStateChanged(() => {
        unsub();
        resolve();
      });
    });
  }

  if (!auth.currentUser) {
    return null;
  }

  return auth.currentUser.getIdToken();
}

/**
 * Custom error for API request failures with status code and body.
 * Uses a factory function to avoid ES6 class inheritance issues with Error.
 */
export function createApiRequestError(message: string, status: number, body?: unknown): Error & {
  status: number;
  body?: unknown;
  authError: boolean;
  name: string;
} {
  const error = new Error(message) as Error & {
    status: number;
    body?: unknown;
    authError: boolean;
    name: string;
  };
  error.name = "ApiRequestError";
  error.status = status;
  error.body = body;
  error.authError = status === 401;
  if (Error.captureStackTrace) {
    Error.captureStackTrace(error, createApiRequestError);
  }
  return error;
}

// For backwards compatibility, create a class-like interface
export class ApiRequestError extends Error {
  readonly status: number;
  readonly body?: unknown;
  readonly authError: boolean;

  constructor(message: string, status: number, body?: unknown) {
    const baseError = createApiRequestError(message, status, body);
    super(baseError.message);
    this.name = baseError.name;
    this.status = baseError.status;
    this.body = baseError.body;
    this.authError = baseError.authError;
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, ApiRequestError);
    }
  }
}

const MAX_RETRIES = 2;            // total attempts = 1 + 2 = 3
const RETRY_BASE_DELAY_MS = 200;  // exponential: 200, 400

/** Returns true for status codes that warrant a retry (5xx, 408, 429). 4xx client errors are never retried except 408 (timeout) and 429 (rate limited). */
export function isRetryableStatus(status: number): boolean {
  if (status >= 400 && status < 500) {
    return status === 408;
  }
  return status >= 500;
}

interface ApiRequestInit extends RequestInit {
  /**
   * Override automatic retries. By default only idempotent GET requests retry
   * transient failures (with exponential backoff); mutations never retry.
   */
  retry?: boolean;
  /** Client hint that the endpoint requires Premium; the server enforces it regardless. */
  requirePremium?: boolean;
}

/**
 * Auth-aware request wrapper. Throws a specific error when auth fails (401)
 * that UI layers can catch to redirect to login.
 *
 * On any non-2xx response the server-provided `error` message is used verbatim
 * (falling back to a generic message), so callers see the real cause — e.g.
 * "Erro no banco de dados: null value in column ..." instead of just "status 500".
 */
async function request<T>(input: RequestInfo, init?: ApiRequestInit): Promise<T> {
  const token = await authToken();
  const { retry, requirePremium: _requirePremium, ...requestInit } = init ?? {};
  const method = (requestInit.method ?? "GET").toUpperCase();
  const shouldRetry = retry ?? method === "GET";
  const maxRetries = shouldRetry ? MAX_RETRIES : 0;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    // Dev-only: the client auth stub (NEXT_PUBLIC_DEV_AUTH_BYPASS) opts this
    // request into the server-side DEV_PROFILE_ID bypass explicitly.
    ...(process.env.NEXT_PUBLIC_DEV_AUTH_BYPASS === "true"
      ? { "x-dev-auth-bypass": "1" }
      : {}),
    ...((requestInit.headers as Record<string, string>) ?? {}),
  };
  const fetchInit: RequestInit = { ...requestInit, headers };

  let lastStatus = 0;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let response: Response;
    try {
      response = await fetch(input, fetchInit);
    } catch {
      if (attempt >= maxRetries) throw createApiRequestError("Falha de rede. Tente novamente.", 0);
      await sleep(RETRY_BASE_DELAY_MS * 2 ** attempt);
      continue;
    }

    if (response.ok) {
      return response.json() as Promise<T>;
    }

    lastStatus = response.status;

    // Parse the error body once; reuse for 401 and non-retryable paths.
    const body = (await response.json().catch(() => ({}))) as ApiError;

    if (lastStatus === 409) {
      // The server returned "session already active". Extract session data
      // from the response body so the UI can show a friendly alert with
      // remaining time and "Retomar sessão" button.
      const sessionData = body.session || body;
      const message = body.error || "Sessão de foco em andamento";
      throw createApiRequestError(message, 409, { status: 409, body, session: sessionData });
    }

    if (lastStatus === 401) {
      const message = body.error || "Autenticação necessária";
      throw createApiRequestError(message, 401, body);
    }

    if (!isRetryableStatus(lastStatus) || attempt >= maxRetries) {
      const message = body.error ||
        `Não foi possível concluir a solicitação. (status ${response.status})`;
      const url = typeof input === "string" ? input : input.url;
      console.warn("[API]", requestInit.method ?? "GET", url, response.status, body);
      throw createApiRequestError(message, response.status, body);
    }
    // Retryable 5xx / 408 / 429 — exponential backoff before the next attempt.
    await sleep(RETRY_BASE_DELAY_MS * 2 ** attempt);
  }
  // Unreachable, but keeps the type checker happy.
  throw createApiRequestError("Não foi possível concluir a solicitação.", lastStatus);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}


export interface TaskBundle {
  date: string;
  tasks: Task[];
  progress: TaskProgress;
}

export interface CheckinInput {
  checkinDate?: string;
  sleepHours?: number;
  studyMinutes?: number;
  trainingMinutes?: number;
  energyScore?: number;
}

export interface HabitCompletionResult {
  habitId: number;
  date: string;
  completed: boolean;
}

export interface DailyTaskHistoryEntry {
  taskId: number;
  date: string;
  completedAt?: string;
}

let xpBoostPurchaseInFlight: Promise<{ balance: number; quantity: number }> | null = null;
let coinBoostPurchaseInFlight: Promise<{ balance: number; quantity: number }> | null = null;

export const api = {
  // Dashboard
  getDashboard: () => request<DashboardSnapshot>("/api/dashboard"),
  getStreakCalendar: (year: number, month: number) =>
    request<{ year: number; month: number; days: Record<string, import("@/lib/streak-day-states").StreakCalendarDayState>; monthCounts: number[] }>(`/api/streak-calendar?year=${year}&month=${month}`),

  // Perfil
  getProfile: () => request<{ user: User }>("/api/profile"),
  getProfileData: () => request<{ profile: ProfileData }>("/api/profile/data"),
  updateDisplayName: (displayName: string) =>
    request<{ user: User }>("/api/profile", { method: "PATCH", body: JSON.stringify({ displayName }) }),
  updateProfile: (fields: { displayName?: string; username?: string; bio?: string }) =>
    request<{ user: User }>("/api/profile", { method: "PATCH", body: JSON.stringify(fields) }),
  updatePhotoUrl: (photoUrl: string) =>
    request<{ user: User }>("/api/profile", { method: "PATCH", body: JSON.stringify({ photoUrl }) }),
  updateFeaturedAchievements: async (
    input: UpdateFeaturedAchievementsInput,
  ): Promise<UpdateFeaturedAchievementsResult> => {
    try {
      const result = await request<{ ok: true; user: User }>("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({ featuredAchievements: input.achievementIds }),
      });
      return {
        ok: true,
        featuredAchievementIds: result.user.featuredAchievementIds ?? input.achievementIds,
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : "Não foi possível salvar os destaques.",
      };
    }
  },
  updateSeenRankTier: (seenRankTier: number) =>
    request<{ user: User }>("/api/profile", { method: "PATCH", body: JSON.stringify({ seenRankTier }) }),
  updateSeenPremiumSinceTier: (seenPremiumSinceTier: number) =>
    request<{ user: User }>("/api/profile", { method: "PATCH", body: JSON.stringify({ seenPremiumSinceTier }) }),

  // Check-ins

  updateBio: (bio: string) =>
    request<{ user: User }>("/api/profile", {
      method: "PATCH",
      body: JSON.stringify({ bio }),
    }),
  getCheckins: (from?: string, to?: string) => {
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    const query = params.toString();
    return request<{ checkins: DailyCheckin[] }>(`/api/checkins${query ? `?${query}` : ""}`);
  },
  saveCheckin: (input: CheckinInput) => request<{ checkin: DailyCheckin; xpAwarded: number; coinsAwarded: number }>("/api/checkins", { method: "POST", body: JSON.stringify(input) }),
  getSono: () => request<SonoData>("/api/sono"),
  getDailyFocusLeaderboard: (limit = 10) =>
    request<DailyFocusLeaderboardResponse>(`/api/social/daily-focus?limit=${limit}`),

  // Tarefas
  getTasks: (date?: string) => request<TaskBundle>(`/api/tasks${date ? `?date=${date}` : ""}`),
  createTask: (input: { title: string; categoryId?: number; dueDate?: string }) =>
    request<{ task: Task }>("/api/tasks", { method: "POST", body: JSON.stringify(input) }),
  updateTask: (id: number, patch: { title?: string; categoryId?: number; dueDate?: string }) =>
    request<{ task: Task }>(`/api/tasks/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  setTaskCompleted: (id: number, completed: boolean) =>
    request<{ task: Task }>(`/api/tasks/${id}/complete`, { method: "POST", body: JSON.stringify({ completed }) }),
  deleteTask: (id: number) => request<{ ok: true }>(`/api/tasks/${id}`, { method: "DELETE" }),

  // Metas e hábitos
  getGoals: () => request<Array<{ goal: GoalWithProgress; habits: HabitWithCompletion[] }>>("/api/goals"),
  createGoal: (input: { title: string; categoryId?: number; targetValue: number; frequency?: GoalFrequency; unit?: string | null; deadline?: string | null }) =>
    request<{ goal: GoalWithProgress; xpAwarded: number }>("/api/goals", { method: "POST", body: JSON.stringify(input) }),
  updateGoal: (id: number, patch: { title?: string; categoryId?: number; targetValue?: number; frequency?: GoalFrequency; unit?: string | null; deadline?: string | null }) =>
    request<{ goal: GoalWithProgress; xpAwarded: number; coinsAwarded: number; revertedXp: number; revertedCoins: number }>(`/api/goals/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteGoal: (id: number) => request<{ ok: true; id: number }>(`/api/goals/${id}`, { method: "DELETE" }),
  /** Check-ins de metas no intervalo (heatmap/histórico/calendário). */
  getGoalLogs: (from: string, to: string) =>
    request<{ logs: GoalLogEntry[] }>(`/api/goal-logs?from=${from}&to=${to}`),
  /**
   * Aplica um check-in de meta. A conclusão NÃO é um flag: o servidor soma os
   * logs do período (dia/semana/mês/única) e concede ou estorna a recompensa
   * na transição — eventos equivalentes a setDoc/deleteDoc de `goalLogs`.
   * `reset` inicia uma nova linha de base sem apagar histórico ou a chave de recompensa.
   */
  postGoalLog: (input: { goalId: number; action: GoalLogAction; date?: string; amount?: number }) =>
    request<{ goal: GoalWithProgress; log: GoalLogEntry | null; xpAwarded: number; coinsAwarded: number; revertedXp: number; revertedCoins: number }>("/api/goal-logs", { method: "POST", body: JSON.stringify(input) }),
  createHabit: (goalId: number, input: { title: string; frequency: HabitFrequency }) =>
    request<{ habit: HabitWithCompletion }>(`/api/goals/${goalId}/habits`, { method: "POST", body: JSON.stringify(input) }),
  updateHabit: (id: number, patch: { title?: string; active?: boolean; frequency?: HabitFrequency }) =>
    request<{ habit: HabitWithCompletion }>(`/api/habits/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  setHabitCompletion: (id: number, completed: boolean, date?: string) =>
    request<HabitCompletionResult>(`/api/habits/${id}/completions`, { method: "POST", body: JSON.stringify({ completed, date }) }),
  deleteHabit: (id: number) => request<{ ok: true }>(`/api/habits/${id}`, { method: "DELETE" }),

  // Categorias (compartilhadas entre metas, tarefas, Kanban e plano semanal)
  getCategories: () => request<{ categories: Category[] }>("/api/categories"),
  createCategory: (input: { name: string; color: string; icon?: string | null }) =>
    request<{ category: Category }>("/api/categories", { method: "POST", body: JSON.stringify(input) }),
  updateCategory: (id: number, patch: { name?: string; color?: string; icon?: string | null }) =>
    request<{ category: Category }>(`/api/categories/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteCategory: (id: number) =>
    request<{ ok: true; affected: number }>(`/api/categories/${id}`, { method: "DELETE" }),

  // Configurações
  getSettings: () => request<UserSettings>("/api/settings"),
  saveSettings: (input: Partial<Omit<UserSettings, "profileId">>) =>
    request<UserSettings>("/api/settings", { method: "PUT", body: JSON.stringify(input) }),
  // Aura/energia escolhida por último para o foco — upsert pontual, sem tocar
  // nas demais preferências.
  updateLastSelectedAura: (auraType: string | null) =>
    request<UserSettings>("/api/settings", { method: "PATCH", body: JSON.stringify({ lastSelectedAura: auraType }) }),
  // "Já visitei a loja" — upsert pontual, sem tocar nas demais preferências.
  updateStoreNotificationSeen: (seen: boolean) =>
    request<UserSettings>("/api/settings", { method: "PATCH", body: JSON.stringify({ storeNotificationSeen: seen }) }),
  updateDailyFocusRankingVisible: (visible: boolean) =>
    request<UserSettings>("/api/settings", { method: "PATCH", body: JSON.stringify({ dailyFocusRankingVisible: visible }) }),

  // Premium Smart Reminders
  getPremiumReminders: () =>
    request<import("@/types").PremiumReminderSettingsState>("/api/premium/reminders", { retry: false }),
  savePremiumReminders: (input: Partial<Omit<import("@/types").PremiumReminderSettingsState, "slots" | "pushActive" | "isPremium">> & {
    slots?: Array<{ reminderType: import("@/types").PremiumReminderType; slotIndex: 1 | 2; enabled?: boolean; time?: string }>;
  }) =>
    request<import("@/types").PremiumReminderSettingsState>("/api/premium/reminders", { method: "PUT", body: JSON.stringify(input) }),
  reducePremiumNotifications: () =>
    request<import("@/types").PremiumReminderSettingsState>("/api/premium/reminders", { method: "PATCH", body: JSON.stringify({ reduce: true }) }),
  acceptPremiumSuggestion: (reminderType: import("@/types").PremiumReminderType, slotIndex: 1 | 2) =>
    request<import("@/types").PremiumReminderSettingsState>("/api/premium/reminders", {
      method: "PATCH",
      body: JSON.stringify({ acceptSuggestion: { reminderType, slotIndex } }),
    }),
  testPremiumReminder: (type: import("@/types").PremiumReminderType = "focus", slotIndex: 1 | 2 = 1) =>
    request<{ title: string; body: string; url: string }>("/api/premium/reminders/test", {
      method: "POST",
      body: JSON.stringify({ type, slotIndex }),
    }),
  getPremiumReminderSchedule: () =>
    request<{ enabled: boolean; slots: import("@/types").PremiumReminderScheduleSlot[] }>("/api/premium/reminders/schedule", { retry: false }),
  getPushStatus: () => request<{ configured: boolean; publicKey: string | null }>("/api/push/subscribe"),
  subscribePush: (subscription: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
    request<{ ok: boolean }>("/api/push/subscribe", { method: "POST", body: JSON.stringify(subscription) }),
  unsubscribePush: (endpoint: string) =>
    request<{ ok: boolean }>("/api/push/subscribe", { method: "DELETE", body: JSON.stringify({ endpoint }) }),
  reportReminderEvent: (deliveryKey: string, event: "opened" | "clicked" | "dismissed") =>
    request<{ ok: boolean }>("/api/push/events", { method: "POST", body: JSON.stringify({ deliveryKey, event }) }),

  // Premium
  getPremiumStatus: () =>
    request<import("@/lib/premium").PremiumStatus>("/api/premium"),
  getVacationStatus: () =>
    request<import("@/lib/vacation").VacationStatus>("/api/vacation", { cache: "no-store" }),
  activateVacation: (endDate: string, activationKey: string) =>
    request<import("@/lib/vacation").VacationStatus>("/api/vacation/activate", {
      method: "POST",
      body: JSON.stringify({ endDate, activationKey }),
    }),
  endVacation: (periodId: string) =>
    request<import("@/lib/vacation").VacationStatus>("/api/vacation/end", {
      method: "POST",
      body: JSON.stringify({ periodId }),
    }),
  acknowledgeVacationWelcomeBack: (periodId: string) =>
    request<{ ok: true }>("/api/vacation/welcome-back", {
      method: "POST",
      body: JSON.stringify({ periodId }),
    }),
  /** Dev-only (bloqueado em produção / sem DEV_PREMIUM_TOOLS). */
  devSetPremium: (grant: boolean, plan: "monthly" | "annual" = "monthly") =>
    request<import("@/lib/premium").PremiumStatus>("/api/premium/dev", {
      method: "POST",
      body: JSON.stringify({ grant, plan }),
    }),
  /** "Já assinou?" — reivindica compras Kiwify pendentes por e-mail. */
  claimPremium: () =>
    request<import("@/lib/premium").PremiumStatus & { claimed: number }>("/api/premium/claim", {
      method: "POST",
    }),
  /** Etapa 1 do vínculo de compra: envia código de 6 dígitos para o e-mail usado na compra. */
  requestPurchaseLinkCode: (email: string) =>
    request<{ message?: string }>("/api/premium/claim/request", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  /** Etapa 2: verifica o código e vincula a compra ao perfil. */
  verifyPurchaseLinkCode: (email: string, code: string) =>
    request<{
      ok: boolean;
      claimed: number;
      hasPurchase: boolean;
      alreadyLinked: boolean;
      premiumActive: boolean;
      message?: string;
      entitlements: import("@/lib/premium").PremiumEntitlements;
      subscription: import("@/lib/premium").SubscriptionInfo | null;
    }>("/api/premium/claim/verify", {
      method: "POST",
      body: JSON.stringify({ email, code }),
    }),
  /** URLs de checkout Kiwify montadas no servidor (tracking s1 = profileId). */
  getPremiumCheckoutLinks: () =>
    request<{ monthly: string | null; annual: string | null }>("/api/premium/checkout-link"),
  /** Registra o início do checkout antes do redirect para a Kiwify (audit-only). */
  premiumCheckoutStarted: (plan: "monthly" | "annual") =>
    request<{ ok: boolean }>("/api/premium/checkout-started", {
      method: "POST",
      body: JSON.stringify({ plan }),
    }),

  // Google Calendar sync (Premium)
  getCalendarEvents: (from: string, to: string) =>
    request<{
      events: GoogleCalendarEvent[];
      sync: CalendarSyncState;
    }>(`/api/calendar/events?from=${from}&to=${to}`),
  getCalendarSyncStatus: () =>
    request<CalendarSyncState>("/api/calendar/google/status"),
  calendarSyncAction: (action: "sync" | "pause" | "resume" | "disconnect") =>
    request<{ ok: boolean; error?: string }>("/api/calendar/google/status", { method: "POST", body: JSON.stringify({ action }) }),
  getCalendarConnectUrl: () =>
    request<{ url: string }>("/api/calendar/google/connect", { method: "POST" }),
  createCalendarEvent: (input: GoogleCalendarEventInput) =>
    request<{ event: GoogleCalendarEvent }>("/api/calendar/events", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateCalendarEvent: (id: string, input: GoogleCalendarEventInput) =>
    request<{ event: GoogleCalendarEvent }>(`/api/calendar/events/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  deleteCalendarEvent: (id: string, scope?: GoogleCalendarEventScope) =>
    request<{ ok: true }>(`/api/calendar/events/${encodeURIComponent(id)}`, {
      method: "DELETE",
      body: JSON.stringify(scope ? { scope } : {}),
    }),

  // Notifications
  getNotifications: (limit = 20, offset = 0) =>
    request<{ notifications: AppNotification[]; unreadCount: number; total: number; hasMore: boolean }>(
      `/api/notifications?limit=${limit}&offset=${offset}`,
    ),
  markNotificationRead: (id: number) =>
    request<{ ok: true }>(`/api/notifications/${id}`, { method: "PATCH" }),
  markAllNotificationsRead: () =>
    request<{ ok: true }>("/api/notifications", { method: "PATCH", body: JSON.stringify({ action: "read-all" }) }),
  dismissNotification: (id: number) =>
    request<{ ok: true }>(`/api/notifications/${id}`, { method: "DELETE" }),

  // Insights
  getInsights: (weekStart?: string) => request<{ insights: Insight[] }>(`/api/insights${weekStart ? `?weekStart=${weekStart}` : ""}`),
  regenerateInsights: () => request<{ insights: Insight[] }>("/api/insights", { method: "POST" }),

  // Kanban
  getKanban: () => request<{ tasks: KanbanTask[]; labels: KanbanLabel[] }>("/api/kanban"),
  uploadKanbanReferenceImage: async (file: File): Promise<{ imageUrl: string; imagePath: string }> => {
    const token = await authToken();
    const body = new FormData();
    body.append("file", file);
    const response = await fetch("/api/kanban/task-image", {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body,
    });
    const result = await response.json().catch(() => ({})) as { imageUrl?: string; imagePath?: string; error?: string };
    if (!response.ok || !result.imageUrl || !result.imagePath) {
      throw createApiRequestError(result.error ?? "Não foi possível enviar a imagem.", response.status);
    }
    return { imageUrl: result.imageUrl, imagePath: result.imagePath };
  },
  createKanbanTask: (input: { title: string; description?: string; status?: "todo" | "doing" | "done"; categoryId?: number; labels?: string[]; dueDate?: string; priority?: "low" | "medium" | "high"; assigneeId?: string; imageUrl?: string; imagePath?: string }) =>
    request<{ task: KanbanTask }>("/api/kanban", { method: "POST", body: JSON.stringify(input) }),
  updateKanbanTask: (id: number, patch: { title?: string; description?: string | null; status?: "todo" | "doing" | "done"; categoryId?: number; position?: number; labels?: string[]; dueDate?: string | null; priority?: "low" | "medium" | "high"; assigneeId?: string | null; imageUrl?: string | null; imagePath?: string | null }) =>
    request<{ task: KanbanTask; xpAwarded: number; coinsAwarded: number }>(`/api/kanban/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteKanbanTask: (id: number) => request<{ ok: true }>(`/api/kanban/${id}`, { method: "DELETE" }),
  moveKanbanTask: (taskId: number, newStatus: "todo" | "doing" | "done", newPosition: number) =>
    request<{ task: KanbanTask; xpAwarded: number; coinsAwarded: number }>("/api/kanban/move", { method: "POST", body: JSON.stringify({ taskId, newStatus, newPosition }) }),
  promoteTaskToKanban: (taskId: number) =>
    request<{ task: KanbanTask }>("/api/kanban/promote", { method: "POST", body: JSON.stringify({ taskId }) }),
  // Labels
  getKanbanLabels: () => request<{ labels: KanbanLabel[] }>("/api/kanban/labels"),
  createKanbanLabel: (input: { name: string; color: string }) =>
    request<{ label: KanbanLabel }>("/api/kanban/labels", { method: "POST", body: JSON.stringify(input) }),
  deleteKanbanLabel: (id: number) =>
    request<{ ok: true }>(`/api/kanban/labels/${id}`, { method: "DELETE" }),

  // Weekly Plans (legacy one-time items)
  getWeeklyPlans: (weekStart?: string) => {
    const params = weekStart ? `?weekStart=${weekStart}` : "";
    return request<WeeklyPlanItem[]>(`/api/weekly-plans${params}`);
  },
  /** Tarefas sem data (não agendadas) — ficam fora do calendário. */
  getUnscheduledWeeklyPlans: () => request<WeeklyPlanItem[]>("/api/weekly-plans?unscheduled=1"),
  /** Todos os planos com data dentro de [from, to] (ISO YYYY-MM-DD, inclusivo). */
  getWeeklyPlansRange: (from: string, to: string) =>
    request<WeeklyPlanItem[]>(`/api/weekly-plans?from=${from}&to=${to}`),
  createWeeklyPlan: (input: { planDate?: string | null; title: string; categoryId?: number; taskId?: number; startTime?: string | null; endTime?: string | null; allDay?: boolean; reminderOffsetMin?: number | null }) =>
    request<{ plan: WeeklyPlan }>("/api/weekly-plans", { method: "POST", body: JSON.stringify(input) }),
  completeWeeklyPlan: (id: number) =>
    request<{ plan: WeeklyPlan; xpAwarded: number; coinsAwarded: number; balance?: number }>(`/api/weekly-plans/${id}`, { method: "PATCH" }),
  setWeeklyPlanCompleted: (id: number, completed: boolean) =>
    request<{ plan: WeeklyPlan; xpAwarded: number; coinsAwarded: number; balance?: number }>(`/api/weekly-plans/${id}`, { method: "PATCH", body: JSON.stringify({ completed }) }),
  updateWeeklyPlan: (id: number, input: { title: string; categoryId?: number; planDate?: string | null; startTime?: string | null; endTime?: string | null; reminderOffsetMin?: number | null }) =>
    request<{ plan: WeeklyPlan }>(`/api/weekly-plans/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  convertWeeklyPlanToSeries: (id: number, input: {
    title: string; categoryId?: number; repeatDays: number[]; startTime?: string | null;
    durationMinutes?: number | null; startDate: string; endType?: "never" | "date" | "count";
    endDate?: string | null; endCount?: number | null; reminderOffsetMin?: number | null;
  }) => request<{ series: WeeklyPlanSeries; preservedPlanId: number | null }>(`/api/weekly-plans/${id}/series`, { method: "POST", body: JSON.stringify(input) }),
  deleteWeeklyPlan: (id: number) => request<{ ok: true }>(`/api/weekly-plans/${id}`, { method: "DELETE" }),

  // Weekly Plan Series (recurring items)
  getWeeklyPlanSeries: () => request<{ series: WeeklyPlanSeries[] }>("/api/weekly-plans/series"),
  createWeeklyPlanSeries: (input: {
    title: string; categoryId?: number;
    iconType?: "asset" | "emoji" | "image" | null; iconValue?: string | null; color?: string | null; note?: string | null;
    repeatType: "once" | "weekly" | "interval"; repeatDays?: number[] | null; repeatInterval?: number | null;
    startTime?: string | null; durationMinutes?: number | null; startDate: string;
    endType?: "never" | "date" | "count"; endDate?: string | null; endCount?: number | null; timezone?: string;
    reminderOffsetMin?: number | null;
  }) => request<{ series: WeeklyPlanSeries }>("/api/weekly-plans/series", { method: "POST", body: JSON.stringify(input) }),
  updateWeeklyPlanSeries: (id: number, input: {
    title?: string; categoryId?: number;
    iconType?: "asset" | "emoji" | "image" | null; iconValue?: string | null; color?: string | null; note?: string | null;
    repeatType?: "once" | "weekly" | "interval"; repeatDays?: number[] | null; repeatInterval?: number | null;
    startTime?: string | null; durationMinutes?: number | null; startDate?: string;
    endType?: "never" | "date" | "count"; endDate?: string | null; endCount?: number | null;
    reminderOffsetMin?: number | null;
  }) => request<{ series: WeeklyPlanSeries }>(`/api/weekly-plans/series/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  deleteWeeklyPlanSeries: (id: number) => request<{ ok: true }>(`/api/weekly-plans/series/${id}`, { method: "DELETE" }),
  getWeeklyPlanSeriesById: (id: number) => request<{ series: WeeklyPlanSeries }>(`/api/weekly-plans/series/${id}`),
  setPlanOccurrenceCompleted: (seriesId: number, date: string, completed: boolean) =>
    request<{ ok: true; xpAwarded: number; coinsAwarded: number; balance?: number }>(`/api/weekly-plans/series/${seriesId}/occurrence/${date}`, { method: "PATCH", body: JSON.stringify({ completed }) }),
  skipPlanOccurrence: (seriesId: number, date: string) =>
    request<{ ok: true }>(`/api/weekly-plans/series/${seriesId}/occurrence/${date}/skip`, { method: "PATCH" }),
  updatePlanOccurrenceOverride: (seriesId: number, date: string, input: { title?: string; categoryId?: number; startTime?: string | null; reminderOffsetMin?: number | null }) =>
    request<{ ok: true }>(`/api/weekly-plans/series/${seriesId}/occurrence/${date}/override`, { method: "PATCH", body: JSON.stringify(input) }),

  // Focus
  getFocusData: () => request<{ history: FocusSession[]; todayStats: { minutesFocused: number; coinsEarned: number }; xp: UserXP; lifetimeFocusMinutes: number; activeSession?: (FocusSession & { remainingSec: number; paused: boolean }) | null }>("/api/focus"),
  startFocus: (targetDurationMinutes: number, taskId?: number, energyType?: string, roomId?: number) =>
    request<{ session: FocusSession }>("/api/focus", { method: "POST", body: JSON.stringify({ action: "start", targetDurationMinutes, taskId, energyType, roomId }) }),
  endFocus: (sessionId: number, focusedSeconds: number, isRoomSession: boolean = false, pausedCount: number = 0, endedAt?: string, endReason?: "completed" | "gave_up") =>
    request<{ session: FocusSession; xpAwarded: number; coinsAwarded: number; coinMultiplier?: number; questsUpdated: number; streak?: { previousStreak: number; currentStreak: number } | null; unlockedGroupAchievements: GroupAchievementUnlock[] }>("/api/focus", { method: "POST", body: JSON.stringify({ action: endReason ?? "end", sessionId, focusedSeconds, isRoomSession, pausedCount, endedAt: endedAt ?? undefined }) }),
  cancelFocus: (sessionId: number) =>
    request<{ cancelled: true }>("/api/focus", { method: "POST", body: JSON.stringify({ action: "cancel", sessionId }) }),
  pauseFocus: (sessionId: number) =>
    request<{ paused: true }>("/api/focus", { method: "POST", body: JSON.stringify({ action: "pause", sessionId }) }),
  resumeFocus: (sessionId: number) =>
    request<{ paused: false }>("/api/focus", { method: "POST", body: JSON.stringify({ action: "resume", sessionId }) }),

  // Garden (Meu Jardim)
  getGarden: () => request<{ entries: import("@/lib/db/focus").GardenEntry[] }>("/api/garden"),
  importGarden: (entries: import("@/lib/db/focus").ImportGardenEntry[]) =>
    request<{ imported: number }>("/api/garden", { method: "POST", body: JSON.stringify({ entries }) }),

  // Daily Quests
  getDailyQuests: (date?: string) => request<{ quests: QuestProgressWithQuest[]; date: string; resetAt: string }>(`/api/daily-quests${date ? `?date=${date}` : ''}`),
  claimQuestReward: (questProgressId: number) => request<{ coinsAwarded: number; xpAwarded: number; baseXp: number; quest: DailyQuest; message: string }>(`/api/daily-quests/${questProgressId}`, { method: "POST" }),

  // Fixed daily mission: "Durma antes das {sleep_time}" — window derived from
  // the user's sleep setting; server returns title/labels, client renders them.
  getSleepCheckin: () => request<{
    status: "claimed" | "open" | "early" | "closed";
    checkinDate: string;
    windowOpensAt: string;
    windowClosesAt: string;
    title: string;
    description: string;
    opensLabel: string;
    sleepLabel: string;
  }>("/api/daily-missions/sleep-checkin"),
  claimSleepCheckin: () => request<{ coinsAwarded: number; xpAwarded: number; checkinDate: string; message: string }>("/api/daily-missions/sleep-checkin", { method: "POST" }),

  // Daily Tasks / Habits (user-written, reset daily)
  getDailyTasks: (all?: boolean) => request<{ tasks: UserDailyTask[]; date: string }>(all ? "/api/daily-tasks?all=true" : "/api/daily-tasks"),
  getDailyTaskHistory: (from: string, to: string) =>
    request<{ logs: DailyTaskHistoryEntry[] }>(`/api/daily-tasks/history?from=${from}&to=${to}`),
  createDailyTask: (payload: { title: string; dailyTarget?: number; iconType?: string; iconValue?: string; color?: string; frequencyType?: string; frequencyDays?: number[] | null; frequencyTarget?: number | null; goalType?: string; targetValue?: number | null; unit?: string | null; description?: string | null; category?: string | null; startDate?: string | null; reminderTime?: string | null }) =>
    request<{ task: UserDailyTask; date: string }>("/api/daily-tasks", { method: "POST", body: JSON.stringify(payload) }),
  toggleDailyTask: (id: number, completed: boolean) =>
    request<{ task: UserDailyTask; xpAwarded: number; coinsAwarded: number; completionTriggered?: boolean; message?: string }>(`/api/daily-tasks/${id}`, { method: "PATCH", body: JSON.stringify({ completed }) }),
  setDailyTaskProgress: (id: number, completedCount: number) =>
    request<{ task: UserDailyTask; xpAwarded: number; coinsAwarded: number; completionTriggered: boolean; message?: string }>(`/api/daily-tasks/${id}`, { method: "PATCH", body: JSON.stringify({ completedCount }) }),
  updateDailyTask: (id: number, updates: { title?: string; dailyTarget?: number; iconType?: string; iconValue?: string; color?: string; frequencyType?: string; frequencyDays?: number[] | null; frequencyTarget?: number | null; goalType?: string; targetValue?: number | null; unit?: string | null; description?: string | null; category?: string | null; startDate?: string | null; reminderTime?: string | null }) =>
    request<{ task: UserDailyTask }>(`/api/daily-tasks/${id}`, { method: "PATCH", body: JSON.stringify(updates) }),
  deleteDailyTask: (id: number) =>
    request<{ ok: boolean }>(`/api/daily-tasks/${id}`, { method: "DELETE" }),
  reorderDailyTasks: (order: number[]) =>
    request<{ ok: boolean }>(`/api/daily-tasks/reorder`, { method: "PUT", body: JSON.stringify({ order }) }),

  // Env / config status (diagnostic: masked values, never full secrets)
  getEnvStatus: () => request<{ groups: { label: string; vars: { key: string; set: boolean; value: string | null }[] }[]; allSet: boolean }>("/api/env-status"),

  // Focus Rooms
  createFocusRoom: (durationMinutes: number, energyType?: string) =>
    request<{ room: import("@/lib/db/focus-rooms").FocusRoom; serverTime?: string }>("/api/focus-rooms", { method: "POST", body: JSON.stringify({ durationMinutes, energyType }) }),
  getFocusRooms: () => request<{ rooms: import("@/lib/db/focus-rooms").FocusRoom[]; serverTime?: string }>("/api/focus-rooms"),
  getFocusRoomById: (id: number) => request<{ room: import("@/lib/db/focus-rooms").FocusRoom; watchingAdCount?: number; serverTime?: string }>(`/api/focus-rooms/${id}`),
  getFocusRoomByCode: (code: string) => request<{ room: import("@/lib/db/focus-rooms").FocusRoom; serverTime?: string }>(`/api/focus-rooms/${code}`),
  getFocusRoomMemberProfile: (roomId: number, profileId: string) =>
    request<{ profile: { displayName: string; username: string | null; photoUrl: string | null } }>(
      `/api/focus-rooms/${roomId}/member-profile?profileId=${encodeURIComponent(profileId)}`
    ),
  heartbeatFocusRoomPresence: (roomId: number) =>
    request<{ unlockedGroupAchievements: GroupAchievementUnlock[] }>(`/api/focus-rooms/${roomId}/presence`, { method: "POST" }),
  joinFocusRoom: (code: string, energyType?: string) =>
    request<{ room?: import("@/lib/db/focus-rooms").FocusRoom; request?: import("@/lib/db/focus-rooms").RoomJoinRequest; message: string }>(`/api/focus-rooms/${code}/join`, { method: "POST", body: JSON.stringify({ energyType }) }),
  getMyFocusRoomRequests: () =>
    request<{ requests: import("@/lib/db/focus-rooms").RoomJoinRequest[] }>("/api/focus-rooms/requests"),
  getPendingJoinRequestCounts: () =>
    request<{ rooms: import("@/lib/db/focus-rooms").PendingJoinRequestCount[] }>("/api/focus-rooms/requests/counts"),
  getFocusRoomRequest: (requestId: number) =>
    request<{ request: import("@/lib/db/focus-rooms").RoomJoinRequest }>(`/api/focus-rooms/requests/${requestId}`),
  getFocusRoomPendingRequests: (roomId: number) =>
    request<{ requests: import("@/lib/db/focus-rooms").RoomJoinRequest[] }>(`/api/focus-rooms/${roomId}/requests`),
  respondToFocusRoomRequest: (roomId: number, requestId: number, action: "accept" | "reject") =>
    request<{ request: import("@/lib/db/focus-rooms").RoomJoinRequest }>(`/api/focus-rooms/${roomId}/requests/${requestId}`, { method: "PATCH", body: JSON.stringify({ action }) }),
  startFocusRoom: (roomId: number) =>
    request<{ room: import("@/lib/db/focus-rooms").FocusRoom; message: string; serverTime?: string }>(`/api/focus-rooms/${roomId}/start`, { method: "POST" }),
  pauseFocusRoom: (roomId: number) =>
    request<{ room: import("@/lib/db/focus-rooms").FocusRoom; message: string; serverTime?: string }>(`/api/focus-rooms/${roomId}/pause`, { method: "POST" }),
  resumeFocusRoom: (roomId: number) =>
    request<{ room: import("@/lib/db/focus-rooms").FocusRoom; message: string; serverTime?: string }>(`/api/focus-rooms/${roomId}/resume`, { method: "POST" }),
  stopFocusRoom: (roomId: number) =>
    request<{ room: import("@/lib/db/focus-rooms").FocusRoom; message: string; serverTime?: string }>(`/api/focus-rooms/${roomId}/stop`, { method: "POST" }),
  endFocusRoom: (roomId: number) =>
    request<{ room: import("@/lib/db/focus-rooms").FocusRoom; message: string; serverTime?: string }>(`/api/focus-rooms/${roomId}`, { method: "PATCH" }),
  leaveFocusRoom: (roomId: number) =>
    request<{ message: string }>(`/api/focus-rooms/${roomId}/leave`, { method: "DELETE" }),
  selectEnergy: (roomId: number, energyType: string) =>
    request<{ room: import("@/lib/db/focus-rooms").FocusRoom; message: string; serverTime?: string }>(`/api/focus-rooms/${roomId}/select-energy`, { method: "POST", body: JSON.stringify({ energyType }) }),
  updateRoomDuration: (roomId: number, durationMinutes: number) =>
    request<{ room: import("@/lib/db/focus-rooms").FocusRoom; message: string; serverTime?: string }>(`/api/focus-rooms/${roomId}/update-duration`, { method: "POST", body: JSON.stringify({ durationMinutes }) }),
  deleteFocusRoom: (roomId: number) =>
    request<{ ok: true; message: string }>(`/api/focus-rooms/${roomId}`, { method: "DELETE" }),
  giveUpFocusRoom: (roomId: number) =>
    request<{ room: import("@/lib/db/focus-rooms").FocusRoom; message: string; serverTime?: string }>(`/api/focus-rooms/${roomId}/give-up`, { method: "POST" }),
  cancelFocusRoomGrace: (roomId: number) =>
    request<{ room: import("@/lib/db/focus-rooms").FocusRoom; message: string }>(`/api/focus-rooms/${roomId}/cancel`, { method: "POST" }),
  completeFocusRoom: (roomId: number) =>
    request<{ room: import("@/lib/db/focus-rooms").FocusRoom | null; message: string; serverTime?: string }>(`/api/focus-rooms/${roomId}/complete`, { method: "POST" }),
  restartFocusRoom: (roomId: number) =>
    request<{ room: import("@/lib/db/focus-rooms").FocusRoom; message: string; serverTime?: string }>(`/api/focus-rooms/${roomId}/restart`, { method: "POST" }),
  respondToRestart: (roomId: number, accepted: boolean) =>
    request<{ room: import("@/lib/db/focus-rooms").FocusRoom; message: string; serverTime?: string }>(`/api/focus-rooms/${roomId}/restart/respond`, { method: "POST", body: JSON.stringify({ accepted }) }),
  cancelRestart: (roomId: number) =>
    request<{ room: import("@/lib/db/focus-rooms").FocusRoom; message: string; serverTime?: string }>(`/api/focus-rooms/${roomId}/restart/cancel`, { method: "POST" }),
  respondToConfirmation: (roomId: number, accepted: boolean) =>
    request<{ room: import("@/lib/db/focus-rooms").FocusRoom; message: string; serverTime?: string }>(`/api/focus-rooms/${roomId}/respond-confirmation`, { method: "POST", body: JSON.stringify({ accepted }) }),
  cancelConfirmation: (roomId: number) =>
    request<{ room: import("@/lib/db/focus-rooms").FocusRoom; message: string; serverTime?: string }>(`/api/focus-rooms/${roomId}/cancel-confirmation`, { method: "POST" }),
  removeParticipantFromRoom: (roomId: number, participantProfileId: string) =>
    request<{ message: string }>(`/api/focus-rooms/${roomId}/remove-participant`, { method: "POST", body: JSON.stringify({ participantProfileId }) }),
  setRoomWatchingAd: (roomId: number, watching: boolean) =>
    request<{ ok: boolean; watching: boolean }>(`/api/focus-rooms/${roomId}/watching-ad`, { method: "POST", body: JSON.stringify({ watching }) }),
  cleanupFocusRooms: () =>
    request<{ ok: true; expired: number; deleted: number }>("/api/focus-rooms/cleanup", { method: "POST" }),

  // Social
  getUnreadCounts: () => request<{ hasUnread: boolean; dmUnread: number; groupUnread: number }>("/api/social/unread"),
  searchUsers: (q: string) => request<{ results: UserSearchResult[] }>(`/api/social/search?q=${encodeURIComponent(q)}`),
  getPublicProfile: (id: string) => request<{ profile: PublicProfile }>(`/api/social/profile/${id}`),
  getUserByUsername: (username: string) => request<{ user: import("@/types").UserProfileForChat }>(`/api/social/username/${username}`),

  // Friends
  getFriends: () => request<{ friends: FriendSummary[] }>("/api/friends"),
  sendFriendRequest: (addresseeId: string) =>
    request<{ status: "pending" | "accepted" }>("/api/friends", { method: "POST", body: JSON.stringify({ addresseeId }) }),
  getFriendRequests: () => request<{ requests: FriendRequest[] }>("/api/friends/requests"),
  acceptFriendRequest: (id: number) =>
    request<{ ok: true }>(`/api/friends/${id}`, { method: "PATCH" }),
  declineFriendRequest: (id: number) =>
    request<{ ok: true }>(`/api/friends/${id}`, { method: "DELETE" }),

  // DMs
  getMessages: (friendId: string, afterId?: number) => {
    const query = afterId ? `?after=${afterId}` : "";
    return request<{ messages: DirectMessage[] }>(`/api/dm/${friendId}${query}`);
  },
  sendMessage: (friendId: string, body: string, opts?: { messageType?: string; mediaUrl?: string; mediaDurationSeconds?: number; mediaFileName?: string; mediaMimeType?: string; mediaSizeBytes?: number; replyToId?: number }) =>
    request<{ message: DirectMessage }>(`/api/dm/${friendId}`, { method: "POST", body: JSON.stringify({ body, ...opts }) }),
  editDmMessage: (messageId: number, body: string) =>
    request<{ message: DirectMessage }>(`/api/dm/messages/${messageId}`, { method: "PATCH", body: JSON.stringify({ body }) }),
  deleteDmMessage: (messageId: number) =>
    request<{ ok: true }>(`/api/dm/messages/${messageId}`, { method: "DELETE" }),
  reactToDmMessage: (messageId: number, emoji: string) =>
    request<{ message: DirectMessage }>(`/api/dm/messages/${messageId}/react`, { method: "POST", body: JSON.stringify({ emoji }) }),
  pinDmMessage: (messageId: number) =>
    request<{ ok: true }>(`/api/dm/messages/${messageId}/pin`, { method: "POST" }),
  markDmRead: (friendId: string) =>
    request<{ ok: true }>(`/api/dm/${friendId}/read`, { method: "POST" }),
  getDmReadMessageIds: (friendId: string, sinceId?: number) => {
    const query = sinceId ? `?readMessages=true&since=${sinceId}` : "?readMessages=true";
    return request<{ messageIds: number[] }>(`/api/dm/${friendId}${query}`);
  },
  startChatByUsername: (username: string) =>
    request<import("@/types").StartChatResult>(`/api/dm/by-username?username=${encodeURIComponent(username)}`),
  sendMessageByUsername: (username: string, body: string) =>
    request<{ message: DirectMessage }>(`/api/dm/by-username?username=${encodeURIComponent(username)}`, { method: "POST", body: JSON.stringify({ body }) }),

  // Groups
  getGroups: () => request<{ groups: GroupSummary[] }>("/api/groups"),
  createGroup: (input: { name: string; avatarUrl?: string; avatarEmoji?: string; description?: string; isPublic?: boolean; inviteIds?: string[] }) =>
    request<{ group: GroupDetail }>("/api/groups", { method: "POST", body: JSON.stringify(input) }),
  createGroupWithUsernames: (input: { name: string; avatarUrl?: string; avatarEmoji?: string; description?: string; isPublic?: boolean; memberUsernames?: string[] }) =>
    request<{ group: GroupDetail }>("/api/groups/create-with-usernames", { method: "POST", body: JSON.stringify(input) }),
  getGroup: (id: number, period?: "WEEK" | "MONTH" | "YEAR" | "ALL_TIME") =>
    request<{ group: GroupDetail }>(`/api/groups/${id}${period ? `?period=${period}` : ""}`),
  updateGroupDetails: (id: number, updates: { name?: string; description?: string; isPublic?: boolean; avatarUrl?: string; avatarEmoji?: string }) =>
    request<{ success: true }>(`/api/groups/${id}/details`, { method: "PATCH", body: JSON.stringify(updates) }),
  setGroupMemberMuted: (id: number, profileId: string, muted: boolean) =>
    request<{ success: true }>(`/api/groups/${id}/members`, { method: "PATCH", body: JSON.stringify({ profileId, muted }) }),
  inviteToGroup: (id: number, inviteIds: string[]) =>
    request<{ success: true }>(`/api/groups/${id}/invite`, { method: "POST", body: JSON.stringify({ inviteIds }) }),
  getGroupInvites: () => request<{ invites: GroupInvite[] }>("/api/groups/invites"),
  respondToGroupInvite: (id: number, response: "accepted" | "rejected") =>
    request<{ success: true }>(`/api/groups/invites/${id}`, { method: "PATCH", body: JSON.stringify({ response }) }),
  getGroupMessages: (id: number, afterId?: number) => {
    const query = afterId ? `?after=${afterId}` : "";
    return request<{ messages: GroupMessage[] }>(`/api/groups/${id}/messages${query}`);
  },
  sendGroupMessage: (id: number, body: string, opts?: { messageType?: string; mediaUrl?: string; mediaDurationSeconds?: number; mediaFileName?: string; mediaMimeType?: string; mediaSizeBytes?: number; replyToId?: number }) =>
    request<{ message: GroupMessage }>(`/api/groups/${id}/messages`, {
      method: "POST",
      body: JSON.stringify({ body, ...opts }),
    }),
  editGroupMessage: (messageId: number, groupId: number, body: string) =>
    request<{ message: GroupMessage }>(`/api/groups/messages/${messageId}?groupId=${groupId}`, { method: "PATCH", body: JSON.stringify({ body }) }),
  deleteGroupMessage: (messageId: number, groupId: number) =>
    request<{ ok: true }>(`/api/groups/messages/${messageId}?groupId=${groupId}`, { method: "DELETE" }),
  reactToGroupMessage: (messageId: number, emoji: string) =>
    request<{ message: GroupMessage }>(`/api/groups/messages/${messageId}/react`, { method: "POST", body: JSON.stringify({ emoji }) }),
  pinGroupMessage: (messageId: number, durationDays?: PinDurationDays) =>
    request<{ ok: true }>(`/api/groups/messages/${messageId}/pin`, { method: "POST", body: JSON.stringify({ durationDays }) }),
  getGroupPinnedMessages: (id: number) =>
    request<{ pins: GroupPinnedMessage[] }>(`/api/groups/${id}/pins`),
  markGroupRead: (id: number) =>
    request<{ ok: true }>(`/api/groups/${id}/read`, { method: "POST" }),
  updateGroupMemberRole: (id: number, profileId: string, role: import("@/types").GroupRole) =>
    request<{ success: true }>(`/api/groups/${id}/members`, {
      method: "PATCH",
      body: JSON.stringify({ profileId, role }),
    }),
  setGroupMemberBanned: (id: number, profileId: string, banned: boolean) =>
    request<{ success: true }>(`/api/groups/${id}/members`, {
      method: "PATCH",
      body: JSON.stringify({ profileId, banned }),
    }),
  removeGroupMember: (id: number, profileId: string) =>
    request<{ success: true }>(`/api/groups/${id}/members`, {
      method: "DELETE",
      body: JSON.stringify({ profileId }),
    }),
  groupAction: (id: number, action: "leave" | "delete", payload?: { targetProfileId?: string }) =>
    request<{ success: true }>(`/api/groups/${id}/settings`, {
      method: "POST",
      body: JSON.stringify({ action, ...payload }),
    }),
  getGroupLeaderboard: (id: number) =>
    request<{ leaderboard: import("@/types").LeagueEntry[] }>(`/api/groups/${id}/leaderboard`),
  getGlobalGroupsLeaderboard: (period: "TODAY" | "WEEK" | "MONTH" | "YEAR" | "ALL_TIME", limit = 50, offset = 0) =>
    request<{ entries: import("@/lib/db/group-leaderboard").GroupLeaderboardEntry[]; userGroupIds: number[] }>(
      `/api/groups/leaderboard?period=${period}&limit=${limit}&offset=${offset}`
    ),
  getGroupMemberContributions: (id: number, period: "WEEK" | "MONTH" | "YEAR" | "ALL_TIME") =>
    request<{ members: import("@/lib/db/group-leaderboard").MemberContribution[]; groupTotal: number }>(
      `/api/groups/${id}/contributions?period=${period}`
    ),
  getGroupMilestones: (id: number) =>
    request<{ milestones: import("@/lib/db/group-milestones").GroupMilestoneStatus[]; totalMinutes: number }>(
      `/api/groups/${id}/milestones`
    ),
  getGroupWeeklyQuest: (id: number) =>
    request<{ quest: import("@/lib/db/group-milestones").GroupWeeklyQuestStatus }>(`/api/groups/${id}/weekly-quest`),
  getGroupAchievements: (id: number) =>
    request<{ achievements: import("@/lib/db/group-achievements").GroupAchievementStatus[] }>(`/api/groups/${id}/achievements`),

  // League
  getLeague: () => request<{ snapshot: LeagueSnapshot }>("/api/league"),
  getLeagueNew: () => request<import("@/lib/db/league-new").LeagueNewSnapshot>("/api/league-new"),
  getLeagueWeeklyResults: () =>
    request<{ results: import("@/lib/db/league-new").LeagueWeeklyResultNotification[] }>("/api/league-new/results"),
  acknowledgeLeagueWeeklyResults: (ids: number[]) =>
    request<{ ok: true }>("/api/league-new/results", { method: "POST", body: JSON.stringify({ ids }) }),

  // Achievements
  getAchievements: () => request<{ achievements: AchievementProgress[] }>("/api/achievements"),
  markAchievementSeen: (achievementId: string) =>
    request<{ ok: true }>("/api/achievements", { method: "POST", body: JSON.stringify({ achievementId }) }),
  toggleFeaturedAchievement: (achievementId: string) =>
    request<{ isFeatured: boolean; featuredOrder?: number }>("/api/achievements", { method: "PATCH", body: JSON.stringify({ achievementId }) }),

  // Store
  getStore: () => request<{ items: import("@/types").StoreItem[]; balance: number; banner: { hasCustomBanner: boolean; bannerImageUrl: string | null; unlocked: boolean }; shieldCount: number; maxShieldSlots?: number; maxXpBoostSlots?: number; ownedAuras: string[]; seasonalAuraIds?: string[]; season: { id: string; name: string; endsAt: string } | null }>("/api/store", { cache: "no-store" }),
  purchaseDecoration: (decorationId: string) =>
    request<{ balance: number }>("/api/store/decorations", { method: "POST", body: JSON.stringify({ decorationId }) }),
  equipDecoration: (decorationId: string | null) =>
    request<{ ok: true }>("/api/store/decorations", { method: "PATCH", body: JSON.stringify({ decorationId }) }),
  purchaseAura: (auraType: string) =>
    request<{ balance: number }>("/api/store/auras", { method: "POST", body: JSON.stringify({ auraType }) }),
  unlockBanner: () =>
    request<{ balance: number }>("/api/store/banner", { method: "POST", body: JSON.stringify({ action: "unlock" }) }),
  updateBannerImage: (imageUrl: string) =>
    request<{ ok: true }>("/api/store/banner", { method: "POST", body: JSON.stringify({ action: "update", imageUrl }) }),
  purchaseShield: () =>
    request<{ balance: number; shieldCount: number }>("/api/store/shields", { method: "POST" }),
  getStreakShieldCount: () =>
    request<{ shieldCount: number }>("/api/store/shields"),
  getStreakShieldDesigns: () =>
    request<{ designs: import("@/types").StreakShieldDesign[]; owned: string[]; equipped: string | null }>("/api/store/shield-designs"),
  purchaseStreakShieldDesign: (shieldDesignId: string) =>
    request<{ success: boolean; balance: number; ownedDesigns: string[] }>("/api/store/shield-designs", { method: "POST", body: JSON.stringify({ shieldDesignId }) }),
  equipStreakShieldDesign: (shieldDesignId: string) =>
    request<{ success: boolean }>("/api/store/shield-designs", { method: "PATCH", body: JSON.stringify({ shieldDesignId }) }),
  getXpBoost: () =>
    request<{ quantity: number; itemType: string; boost: import("@/types").ActiveXPBoost | null; maxSlots?: number }>("/api/store/xp-boost"),
  purchaseXpBoost: () => {
    if (xpBoostPurchaseInFlight) return xpBoostPurchaseInFlight;
    const idempotencyKey = globalThis.crypto.randomUUID();
    const purchase = request<{ balance: number; quantity: number }>("/api/store/xp-boost", {
      method: "POST",
      body: JSON.stringify({ quantity: 1, idempotencyKey }),
    }).finally(() => {
      if (xpBoostPurchaseInFlight === purchase) xpBoostPurchaseInFlight = null;
    });
    xpBoostPurchaseInFlight = purchase;
    return purchase;
  },
  activateXpBoost: () =>
    request<{ boost: import("@/types").ActiveXPBoost; extended: boolean; quantity: number }>("/api/store/xp-boost/activate", { method: "POST" }),
  getCoinBoost: () =>
    request<import("@/types").CoinBoostStoreStatus>("/api/store/coin-boost"),
  purchaseCoinBoost: () => {
    if (coinBoostPurchaseInFlight) return coinBoostPurchaseInFlight;
    const idempotencyKey = globalThis.crypto.randomUUID();
    const purchase = request<{ balance: number; quantity: number }>("/api/store/coin-boost", {
      method: "POST",
      body: JSON.stringify({ quantity: 1, idempotencyKey }),
    }).finally(() => {
      if (coinBoostPurchaseInFlight === purchase) coinBoostPurchaseInFlight = null;
    });
    coinBoostPurchaseInFlight = purchase;
    return purchase;
  },
  activateCoinBoost: () =>
    request<{ boost: import("@/types").ActiveCoinBoost; quantity: number }>("/api/store/coin-boost/activate", { method: "POST" }),
  getRecaps: () => request<{ recaps: import("@/types").MonthlyRecap[] }>("/api/recap"),
  generateRecap: (month?: string) =>
    request<{ recap: import("@/types").MonthlyRecap }>(month ? `/api/recap?month=${month}` : "/api/recap", { method: "POST" }),
  shareRecap: (recapId: number) =>
    request<{ success: boolean; newBalance: number; wasFirstShare: boolean; coinsAwarded: number }>("/api/recap/share", { method: "POST", body: JSON.stringify({ recapId }) }),
};

// ── Painel de administração (todas as rotas exigem role admin no servidor) ──

export interface AdminUserSummary {
  id: string;
  displayName: string;
  email: string | null;
  username: string | null;
  photoUrl: string | null;
  role: "user" | "admin" | "owner";
  createdAt: string;
  lastActiveAt: string | null;
  level: number | null;
  totalXp: number | null;
  currentStreak: number;
  isPremium: boolean;
  bannedUntil: string | null;
  banReason: string | null;
  deletedAt: string | null;
}

export interface AdminUserDetail extends AdminUserSummary {
  focusMinutesTotal: number;
  focusMinutesLast7Days: number;
  focusSessions: number;
  checkins: number;
  completedTasks: number;
  habitCompletions: number;
  completedGoals: number;
  storePurchases: number;
  coinsSpent: number;
  xpBySource: Array<{ source: string; total: number }>;
  groups: Array<{ id: number; name: string; role: string; isBanned: boolean }>;
}

export interface AdminGroupSummary {
  id: number;
  name: string;
  description: string | null;
  isPublic: boolean;
  createdAt: string;
  memberCount: number;
  ownerName: string | null;
  members: Array<{ id: string; displayName: string; role: string; isBanned: boolean }>;
}

export interface AdminStats {
  activeUsersDay: number;
  activeUsersWeek: number;
  activeUsersMonth: number;
  newUsersDay: number;
  newUsersWeek: number;
  newUsersMonth: number;
  totalUsers: number;
  premiumUsers: number;
  premiumPaidUsers: number;
  premiumGrantedUsers: number;
  bannedUsers: number;
  focusMinutesTotal: number;
  focusMinutesLast7Days: number;
  totalCheckins: number;
  totalHabitsCompleted: number;
  totalGoalsCompleted: number;
  totalTasksCompleted: number;
  avgStreak: number;
  storePurchases: number;
  retention7Days: number | null;
  timeline: Array<{ date: string; focusMinutes: number; activeUsers: number }>;
  topUsers: Array<{ id: string; displayName: string; photoUrl: string | null; focusMinutes: number; xp: number; lastActiveAt: string | null }>;
  featureUsage: Array<{ feature: string; uses: number }>;
  segmentationPremium: Array<{ segment: string; count: number }>;
  segmentationLevel: Array<{ level: string; count: number }>;
}

export interface AuditEntry {
  id: number;
  adminId: string;
  adminName: string | null;
  action: string;
  targetType: "user" | "group" | "delete_request";
  targetId: string;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminDeleteRequest {
  id: number;
  targetProfileId: string;
  targetName: string;
  targetEmail: string | null;
  requestedBy: string;
  requestedByName: string | null;
  reason: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  expiresAt: string;
  createdAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
}

export const adminApi = {
  getStats: (days: number) =>
    request<{ stats: AdminStats }>(`/api/admin/stats?days=${days}`),

  listUsers: (params: { search?: string; status?: string; page?: number; pageSize?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.search) qs.set("search", params.search);
    if (params.status && params.status !== "all") qs.set("status", params.status);
    if (params.page) qs.set("page", String(params.page));
    if (params.pageSize) qs.set("pageSize", String(params.pageSize));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<{ users: AdminUserSummary[]; total: number; page: number; pageSize: number }>(`/api/admin/users${suffix}`);
  },

  getUser: (id: string) => request<{ user: AdminUserDetail }>(`/api/admin/users/${id}`),

  createUser: (input: { displayName: string; email: string; password: string }) =>
    request<{ user: { id: string; email: string; displayName: string } }>("/api/admin/users", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  renameUser: (id: string, displayName: string) =>
    request<{ ok: boolean; user: AdminUserDetail }>(`/api/admin/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ displayName }),
    }),

  restoreUser: (id: string) =>
    request<{ ok: boolean; user: AdminUserDetail }>(`/api/admin/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ action: "restore" }),
    }),

  /** Owner: exclusão direta. Admin: cria solicitação pendente (mode="requested"). */
  deleteUser: (id: string, reason?: string) =>
    request<{ ok: boolean; mode: "deleted" | "requested"; request?: AdminDeleteRequest }>(
      `/api/admin/users/${id}`,
      { method: "DELETE", body: JSON.stringify({ reason }) },
    ),

  banUser: (id: string, days: number, reason: string) =>
    request<{ ok: boolean; user: AdminUserDetail }>(`/api/admin/users/${id}/ban`, {
      method: "POST",
      body: JSON.stringify({ days, reason }),
    }),

  unbanUser: (id: string) =>
    request<{ ok: boolean; user: AdminUserDetail }>(`/api/admin/users/${id}/ban`, { method: "DELETE" }),

  setUserRole: (id: string, role: "user" | "admin") =>
    request<{ ok: boolean; user: AdminUserDetail }>(`/api/admin/users/${id}/role`, {
      method: "POST",
      body: JSON.stringify({ role }),
    }),

  listGroups: () => request<{ groups: AdminGroupSummary[] }>("/api/admin/groups"),

  createGroup: (input: { name: string; description?: string; isPublic?: boolean }) =>
    request<{ group: AdminGroupSummary }>("/api/admin/groups", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  renameGroup: (id: number, name: string) =>
    request<{ ok: boolean }>(`/api/admin/groups/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    }),

  deleteGroup: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/groups/${id}`, { method: "DELETE" }),

  addGroupMember: (id: number, memberId: string) =>
    request<{ ok: boolean }>(`/api/admin/groups/${id}/members`, {
      method: "POST",
      body: JSON.stringify({ memberId }),
    }),

  removeGroupMember: (id: number, memberId: string) =>
    request<{ ok: boolean }>(`/api/admin/groups/${id}/members?memberId=${encodeURIComponent(memberId)}`, {
      method: "DELETE",
    }),

  getTeam: () =>
    request<{ team: Array<AdminUserSummary & { isAdmin: true }>; audit: AuditEntry[] }>("/api/admin/team"),

  /** Apenas Owner. */
  getAudit: (limit = 200) =>
    request<{ audit: AuditEntry[] }>(`/api/admin/audit?limit=${limit}`),

  /** Apenas Owner. */
  getDeleteRequests: (all = false) =>
    request<{ requests: AdminDeleteRequest[] }>(`/api/admin/delete-requests${all ? "?all=1" : ""}`),

  /** Apenas Owner: aprova (executa exclusão) ou recusa. */
  decideDeleteRequest: (id: number, decision: "approve" | "reject", note?: string) =>
    request<{ ok: boolean; request: AdminDeleteRequest }>(`/api/admin/delete-requests/${id}`, {
      method: "POST",
      body: JSON.stringify({ decision, note }),
    }),

  getPremiumStats: () =>
    request<{ paid: number; courtesy: number; late: number; canceled: number; mrrCents: number; currency: string }>(
      "/api/admin/premium?stats=1",
    ),

  listPremium: (params: {
    search?: string; status?: string; plan?: string;
    sort?: string; dir?: "asc" | "desc"; page?: number; pageSize?: number;
  } = {}) => {
    const qs = new URLSearchParams();
    if (params.search) qs.set("search", params.search);
    if (params.status && params.status !== "all") qs.set("status", params.status);
    if (params.plan && params.plan !== "all") qs.set("plan", params.plan);
    if (params.sort) qs.set("sort", params.sort);
    if (params.dir) qs.set("dir", params.dir);
    if (params.page) qs.set("page", String(params.page));
    if (params.pageSize) qs.set("pageSize", String(params.pageSize));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<{
      rows: PremiumAdminRow[]; total: number; page: number; pageSize: number;
    }>(`/api/admin/premium${suffix}`);
  },

  getPremiumDetail: (id: number) =>
    request<{ subscription: Record<string, unknown>; events: PremiumEvent[]; courtesyGrants: CourtesyGrant[] }>(
      `/api/admin/premium/detail?id=${id}`,
    ),

  grantCourtesy: (input: { profileId: string; reason: string; accessUntil?: string | null }) =>
    request<{ grantId: string }>("/api/admin/premium/courtesy", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  revokeCourtesy: (grantId: number, reason: string) =>
    request<{ ok: boolean }>("/api/admin/premium/courtesy", {
      method: "DELETE",
      body: JSON.stringify({ grantId, reason }),
    }),

  listUnmatchedPayments: () =>
    request<{ payments: UnmatchedPayment[] }>("/api/admin/premium/unmatched"),

  linkUnmatchedPayment: (pendingId: number, profileId: string) =>
    request<{ ok: boolean }>("/api/admin/premium/unmatched", {
      method: "POST",
      body: JSON.stringify({ pendingId, profileId }),
    }),
};

export interface PremiumAdminRow {
  subscriptionId: number;
  profileId: string;
  displayName: string | null;
  email: string | null;
  photoUrl: string | null;
  provider: string;
  plan: string;
  frequency: string | null;
  status: string;
  badge: "paid" | "courtesy" | "late" | "canceled" | "expired" | "refunded" | "charged_back";
  accountCreatedAt: string;
  subscribedAt: string;
  lastPaymentAt: string | null;
  amountCents: number | null;
  currency: string | null;
  nextBillingAt: string | null;
  accessUntil: string;
}

export interface PremiumEvent {
  id: number;
  event_type: string;
  provider_order_id: string;
  created_at: string;
  payload: Record<string, unknown> | null;
}

export interface CourtesyGrant {
  id: number;
  profile_id: string;
  reason: string;
  status: string;
  access_until: string | null;
  created_at: string;
  revoked_at: string | null;
  revoke_reason: string | null;
}

export interface UnmatchedPayment {
  id: number;
  provider_subscription_id: string | null;
  provider_order_id: string;
  buyer_email: string;
  plan: string;
  status: string;
  access_until: string;
  amount_cents: number | null;
  currency: string | null;
  created_at: string;
}

export type AdminRole = "user" | "admin" | "owner";

/** Retorna o papel do usuário logado ("user", "admin" ou "owner"). */
export async function getMyRole(): Promise<AdminRole> {
  const { user } = await request<{ user: { role?: AdminRole } }>("/api/profile");
  return user.role ?? "user";
}
