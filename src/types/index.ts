import type { NewLeagueTier } from "@/lib/league-new-meta";

export type TaskCategory = "FOCO" | "CORPO" | "MENTE" | "ORDEM" | "ENERGIA";
export type GoalCategory = "sono" | "estudo" | "treino" | "saude" | "foco";

/** Categoria (padrão do sistema ou criada pelo usuário) usada por metas, tarefas, Kanban e plano semanal. */
export interface Category {
  id: number;
  userId: string | null;
  name: string;
  color: string;
  icon: string | null;
  isCustom: boolean;
  createdAt: string;
}
export type MetricKind = "sleep" | "study" | "training" | "energy" | "tasks";

export type UserRole = "user" | "admin" | "owner";

export interface User {
  id: string;
  displayName: string;
  email: string;
  photoUrl?: string;
  username?: string;
  createdAt: string;
  lastActiveAt?: string;
  currentStreak?: number;
  longestStreak?: number;
  coinBalance?: number;
  hasCustomBanner?: boolean;
  bannerImageUrl?: string;
  equippedDecorationId?: string;
  streakShieldCount?: number;
  equippedShieldDesignId?: string;
  featuredAchievementIds?: string[];
  timesTop1Global?: number;
  role?: UserRole;
  /** Rank mais alto já alcançado (1-4). Nunca diminui. Usado para o rank exibido nunca descer. */
  maxRankTier?: number;
  /** Último rank já celebrado (1-4). Usado para a celebração de rank-up disparar uma vez. */
  seenRankTier?: number;
  /** Assinatura Premium ativa (badge + entitlements). */
  isPremium?: boolean;
  /** Início da sequência Premium atual (streak), se Premium ativo. */
  premium_since?: string;
  /** Último tier celebrado do achievement "Membro Premium desde". */
  seenPremiumSinceTier?: number;
  /** User bio (max 100 characters). */
  bio?: string;
}

export type FriendshipStatus = "pending" | "accepted";
export type LeagueTier = "faisca" | "chama" | "aura" | "nucleo";
export type LeagueResult = "promoted" | "demoted" | "stayed";

// League values and hierarchy are defined in src/lib/league-new-meta.ts.
export type { NewLeagueTier } from "@/lib/league-new-meta";

export interface LeagueGroup {
  id: number;
  tier: NewLeagueTier;
  weekStartDate: string;
  weekEndDate: string;
  isLegendsGroup: boolean;
  createdAt: string;
}

export interface LeagueGroupMember {
  id: number;
  leagueGroupId: number;
  profileId: string;
  displayName?: string;
  isPremium?: boolean;
  profile?: {
    id: string;
    displayName: string;
    photoUrl?: string;
    username?: string;
    equippedDecorationId?: string;
    isPremium?: boolean;
  };
  weeklyXP: number;
  rank: number;
  joinedAt: string;
  timesTop1Global: number;
}

export interface NewLeagueSnapshot {
  currentTier: NewLeagueTier;
  currentGroup: LeagueGroup;
  members: LeagueGroupMember[];
  weekStart: string;
  weekEnd: string;
  resetIn: string; // "2d 3h 15m"
  isLegendsGroup: boolean;
  // For display
  promotionZoneEnd: number; // Top N ranks for promotion
  demotionZoneStart: number; // Bottom N ranks for demotion
  legendsQualificationInfo?: {
    isDiamante: boolean;
    top5FromEachDiamanteGroup: boolean;
  };
  liveCohort?: {
    title: string;
    members: CohortMember[];
  };
}

export interface CohortMember {
  profileId: string;
  displayName: string;
  photoUrl?: string;
  equippedDecorationId?: string;
  sessionStartTime: string;
}

export interface ProfileData {
  id: string;
  displayName: string;
  username?: string;
  photoUrl?: string;
  role?: UserRole;
  createdAt?: string;
  lastActiveAt?: string;
  currentStreak: number;
  longestStreak: number;
  lifetimeFocusMinutes: number;
  equippedDecorationId?: string;
  timesTop1Global?: number;
  hasCustomBanner?: boolean;
  bannerImageUrl?: string;
  achievements: AchievementProgress[];
  featuredAchievementIds: string[];
  featuredAchievements: AchievementProgress[];
  /** Nível/XP do usuário. */
  xp?: UserXP;
  maxRankTier?: number;
  seenRankTier?: number;
  isPremium?: boolean;
  bio?: string;
  /** Maior tier alcançado de "Membro Premium desde" (inclui unlock instantâneo do plano anual). */
  maxPremiumSinceTier?: number;
  /** Último tier celebrado de "Membro Premium desde". */
  seenPremiumSinceTier?: number;
}

export interface PublicProfile extends ProfileData {
  isFriend?: boolean;
  isOwner?: boolean;
}

export interface FriendSummary {
  id: string;
  displayName: string;
  username?: string;
  photoUrl?: string;
  equippedDecorationId?: string;
  lastActiveAt?: string;
  currentStreak: number;
  friendshipId: number;
  unreadCount: number;
  isPremium?: boolean;
}

export interface FriendRequest {
  id: number;
  direction: "incoming" | "outgoing";
  createdAt: string;
  user: {
    id: string;
    displayName: string;
    username?: string;
    photoUrl?: string;
    equippedDecorationId?: string;
    isPremium?: boolean;
  };
}

export interface UserSearchResult {
  id: string;
  displayName: string;
  username?: string;
  photoUrl?: string;
  equippedDecorationId?: string;
  isPremium?: boolean;
  relation: "none" | "pending_outgoing" | "pending_incoming" | "friends";
}

export interface UserProfileForChat {
  id: string;
  displayName: string;
  username: string;
  photoUrl?: string;
}

export interface StartChatResult {
  conversationWith: UserProfileForChat;
  isFriend: boolean;
  friendRequestSent: boolean;
}

export type DirectMessageType = "TEXT" | "IMAGE" | "STICKER" | "DOCUMENT";

export interface DirectMessage {
  id: number;
  senderId: string;
  recipientId: string;
  body?: string;
  messageType?: DirectMessageType;
  mediaUrl?: string;
  mediaDurationSeconds?: number;
  mediaFileName?: string;
  mediaMimeType?: string;
  mediaSizeBytes?: number;
  createdAt: string;
  replyToId?: number;
  replyToBody?: string;
  replyToSenderName?: string;
  editedAt?: string;
  reactions?: MessageReactionSummary[];
  isPinned?: boolean;
  pinnedAt?: string;
  pinnedBy?: string;
  /** Optimistic flag: shown in the UI before the server confirms the send. */
  pending?: boolean;
}

export interface MessageReactionSummary {
  emoji: string;
  count: number;
  userNames: string[];
  reactedByMe: boolean;
}

/* Unified message type used by the shared ChatThread component */
export interface ChatMessage {
  id: number;
  senderId: string;
  senderName?: string;
  senderPhotoUrl?: string;
  senderEquippedDecorationId?: string;
  senderLevel?: number;
  senderRole?: GroupRole;
  body?: string;
  messageType?: string;
  mediaUrl?: string;
  mediaDurationSeconds?: number;
  mediaFileName?: string;
  mediaMimeType?: string;
  mediaSizeBytes?: number;
  createdAt: string;
  replyToId?: number;
  replyToBody?: string;
  replyToSenderName?: string;
  editedAt?: string;
  reactions?: MessageReactionSummary[];
  isPinned?: boolean;
  pinnedAt?: string;
  pinnedUntil?: string;
  pinnedBy?: string;
  /** Optimistic flag: shown in the UI before the server confirms the send. */
  pending?: boolean;
}

/** Convert a DirectMessage to the unified ChatMessage format.
 *  Sender identity (senderId) is preserved as-is; ChatThread compares it
 *  against the current user's PROFILE id (never the Firebase uid) — see
 *  amigos/page.tsx myProfileId. */
export function dmToChatMessage(dm: DirectMessage): ChatMessage {
  return {
    id: dm.id,
    senderId: dm.senderId,
    body: dm.body,
    messageType: dm.messageType,
    mediaUrl: dm.mediaUrl,
    mediaDurationSeconds: dm.mediaDurationSeconds,
    mediaFileName: dm.mediaFileName,
    mediaMimeType: dm.mediaMimeType,
    mediaSizeBytes: dm.mediaSizeBytes,
    createdAt: dm.createdAt,
    replyToId: dm.replyToId,
    replyToBody: dm.replyToBody,
    replyToSenderName: dm.replyToSenderName,
    editedAt: dm.editedAt,
    reactions: dm.reactions,
    isPinned: dm.isPinned,
    pinnedAt: dm.pinnedAt,
    pinnedBy: dm.pinnedBy,
    pending: dm.pending,
  };
}

/** Convert a GroupMessage to the unified ChatMessage format */
export function groupToChatMessage(gm: GroupMessage): ChatMessage {
  const g = gm as GroupMessage & { senderRole?: GroupRole };
  return {
    id: gm.id,
    senderId: gm.senderId,
    senderName: gm.senderName,
    senderPhotoUrl: gm.senderPhotoUrl,
    senderEquippedDecorationId: gm.senderEquippedDecorationId,
    senderLevel: gm.senderLevel,
    senderRole: g.senderRole,
    body: gm.body,
    messageType: gm.messageType,
    mediaUrl: gm.mediaUrl,
    mediaDurationSeconds: gm.mediaDurationSeconds,
    mediaFileName: gm.mediaFileName,
    mediaMimeType: gm.mediaMimeType,
    mediaSizeBytes: gm.mediaSizeBytes,
    createdAt: gm.createdAt,
    replyToId: (gm as GroupMessage & { replyToId?: number }).replyToId,
    replyToBody: (gm as GroupMessage & { replyToBody?: string }).replyToBody,
    replyToSenderName: (gm as GroupMessage & { replyToSenderName?: string }).replyToSenderName,
    editedAt: (gm as GroupMessage & { editedAt?: string }).editedAt,
    reactions: gm.reactions,
    isPinned: gm.isPinned,
    pinnedAt: gm.pinnedAt,
    pinnedUntil: gm.pinnedUntil,
    pinnedBy: gm.pinnedBy,
    pending: gm.pending,
  };
}

/** Allowed pin durations (days), chosen at pin time. */
export type PinDurationDays = 7 | 14 | 30;

/** A message currently pinned in a group (server-filtered for expiry, max 3). */
export interface GroupPinnedMessage {
  id: number;
  body?: string;
  messageType: GroupMessageType;
  mediaUrl?: string;
  senderName?: string;
  createdAt: string;
  pinnedAt: string;
  pinnedUntil?: string;
  pinnedBy?: string;
}

/** Convert a pinned-message summary to the unified ChatMessage format (for the banner). */
export function groupPinnedToChatMessage(p: GroupPinnedMessage): ChatMessage {
  return {
    id: p.id,
    senderId: p.pinnedBy ?? "",
    senderName: p.senderName,
    body: p.body,
    messageType: p.messageType,
    mediaUrl: p.mediaUrl,
    createdAt: p.createdAt,
    isPinned: true,
    pinnedAt: p.pinnedAt,
    pinnedUntil: p.pinnedUntil,
    pinnedBy: p.pinnedBy,
  };
}

export interface GroupMemberPreview {
  id: string;
  displayName: string;
  photoUrl?: string;
  role: GroupRole;
}

export interface GroupSummary {
  id: number;
  name: string;
  avatarEmoji: string;
  avatarUrl?: string;
  description?: string;
  memberCount: number;
  /** Members currently in an open focus session (live presence). */
  focusNowCount?: number;
  weeklyFocusMinutes: number;
  /** Group focus minutes contributed today (America/Sao_Paulo product day). */
  todayFocusMinutes?: number;
  /** Current user's position in today's group focus ranking (1-based, contributors only). */
  myRank?: number;
  /** Up to 4 member previews for avatar stacks. */
  membersPreview?: GroupMemberPreview[];
  unreadCount: number;
  /** Unread group messages where the current user was @-mentioned (or @everyone). */
  mentionCount: number;
}

export interface GroupInvite {
  id: number;
  groupId: number;
  groupName: string;
  groupAvatarEmoji: string;
  groupAvatarUrl?: string;
  invitedBy: {
    id: string;
    displayName: string;
    photoUrl?: string;
  };
  createdAt: string;
}

export type GroupRole = "OWNER" | "ADMIN" | "MEMBER";

export interface GroupMember {
  id: string;
  displayName: string;
  username?: string;
  photoUrl?: string;
  equippedDecorationId?: string;
  role: GroupRole;
  currentStreak: number;
  isMuted?: boolean;
  isBanned?: boolean;
  isPremium?: boolean;
}

export interface GroupDetail {
  id: number;
  name: string;
  avatarEmoji: string;
  avatarUrl?: string;
  createdBy: string;
  createdAt: string;
  members: GroupMember[];
  weeklyFocusMinutes: number;
  description?: string;
  isPublic: boolean;
}

export type GroupMessageType = "TEXT" | "IMAGE" | "STICKER" | "DOCUMENT";

export interface GroupMessage {
  id: number;
  groupId: number;
  senderId: string;
  senderName: string;
  senderPhotoUrl?: string;
  senderEquippedDecorationId?: string;
  senderLevel?: number;
  senderRole?: GroupRole;
  body?: string;
  messageType: GroupMessageType;
  mediaUrl?: string;
  mediaDurationSeconds?: number;
  mediaFileName?: string;
  mediaMimeType?: string;
  mediaSizeBytes?: number;
  createdAt: string;
  replyToId?: number;
  replyToBody?: string;
  replyToSenderName?: string;
  editedAt?: string;
  /** Member profile ids mentioned in this message; includes the "everyone" sentinel on @everyone. */
  mentions?: string[];
  reactions?: MessageReactionSummary[];
  isPinned?: boolean;
  pinnedAt?: string;
  pinnedUntil?: string;
  pinnedBy?: string;
  /** Optimistic flag: shown in the UI before the server confirms the send. */
  pending?: boolean;
}

export interface LeagueEntry {
  profileId: string;
  displayName: string;
  username?: string;
  photoUrl?: string;
  xp: number;
  rank: number;
  currentStreak: number;
  isCurrentUser: boolean;
  isFriend: boolean;
}

export interface LeagueSnapshot {
  tier: LeagueTier;
  weekStart: string;
  resetsAt: string;
  entries: LeagueEntry[];
  promotionUntilRank: number | null;
  demotionFromRank: number | null;
  lastWeekResult?: LeagueResult;
  lastWeekRank?: number;
}

export interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
  category: string;
  thresholds: number[];
}

export interface AchievementProgress {
  id: string;
  title: string;
  description: string;
  category: string;
  thresholds: number[];
  currentValue: number;
  unlockedTier: number;
  /** Tier before this unlock (0 = first unlock; >0 = level-up). */
  previousTier: number;
  justUnlocked: boolean;
  unlockedAt?: string;
  isFeatured: boolean;
  featuredOrder?: number;
  lastTop1GlobalWeek?: string;
}

export interface Task {
  id: number;
  profileId: string;
  title: string;
  categoryId: number;
  category: Category;
  dueDate: string;
  completedAt?: string;
  startTime?: string;
  endTime?: string;
}

export interface DailyCheckin {
  id: number;
  profileId: string;
  checkinDate: string;
  sleepHours?: number;
  studyMinutes?: number;
  trainingMinutes?: number;
  energyScore?: number;
}

export interface Goal {
  id: number;
  profileId: string;
  title: string;
  categoryId: number;
  category: Category;
  targetValue: number;
  currentValue: number;
  /** Unidade livre opcional: "livros", "horas", "páginas"... */
  unit: string | null;
  /** Prazo opcional (YYYY-MM-DD, fuso America/Sao_Paulo). */
  deadline: string | null;
  /** ISO — preenchida quando current >= target, removida se o progresso cair. */
  completedAt: string | null;
  /** Indica se esta meta já concedeu recompensa de conclusão. */
  rewardsAwarded: boolean;
  /**
   * Metas são sempre "unique" (única): acontecem uma vez na vida e não resetam.
   * A coluna ainda existe no banco para compatibilidade, mas todos os valores são "unique".
   */
  frequency: "unique";
}

export interface Habit {
  id: number;
  goalId: number;
  title: string;
  frequency: "daily" | "weekly";
  active: boolean;
}

export interface UserSettings {
  profileId: string;
  notificationsEnabled: boolean;
  plannerRemindersEnabled?: boolean;
  preferredTheme: "system" | "light" | "dark";
  timezone?: string;
  sleepTime?: string;
  focusTime?: string;
  coins: number;
  soundNotificationsEnabled: boolean;
  lastSelectedAura?: string;
  onboardingCompleted: boolean;
  reminderCheckinEnabled: boolean;
  reminderFocusEnabled: boolean;
  reminderSleepEnabled: boolean;
  seasonalThemesEnabled?: boolean;
  /** 'auto' | SeasonId | 'prime' — Premium theme preference. */
  seasonalTheme?: string | null;
  /** User preference for animated Prime effects. */
  primeEffectsEnabled?: boolean;
  /** True once the user has visited /loja — hides the seasonal dot forever. */
  storeNotificationSeen?: boolean | null;
  dailyFocusRankingVisible?: boolean;
  /** Exibe o selo Premium ao lado do nome (padrão: true). */
  showPremiumBadge?: boolean;
  /** User's language preference: 'pt-BR' | 'es' | 'en'. */
  language?: "pt-BR" | "es" | "en";
}

// ── Premium Smart Reminders ─────────────────────────────────────────────────

export type PremiumReminderType = "focus" | "checkin" | "sleep";

export interface PremiumReminderSlotState {
  reminderType: PremiumReminderType;
  slotIndex: 1 | 2;
  enabled: boolean;
  /** "HH:MM" */
  time: string;
  /** Scheduler-suggested new time ("HH:MM") after repeated ignores, if any. */
  suggestedTime: string | null;
}

export interface PremiumReminderSettingsState {
  enabled: boolean;
  /** "HH:MM" — notifications outside this window are suppressed. */
  quietStart: string;
  quietEnd: string;
  /** Hard daily cap (4–12). */
  dailyCap: number;
  vacationMode: boolean;
  slots: PremiumReminderSlotState[];
  /** True when at least one active web-push subscription exists. */
  pushActive: boolean;
  isPremium: boolean;
}

export interface PremiumReminderScheduleSlot {
  reminderType: PremiumReminderType;
  slotIndex: 1 | 2;
  time: string;
  title: string;
  body: string;
  url: string;
  deliveryKey: string;
}

export interface Metric {
  kind: MetricKind;
  label: string;
  value: number;
  unit: string;
  trend?: number;
  period: "day" | "week" | "month";
}

export interface Insight {
  id: string;
  profileId: string;
  title: string;
  description: string;
  metricKind?: MetricKind;
  createdAt: string;
}

export type KanbanStatus = "todo" | "doing" | "done";
export type KanbanCategory = "FOCO" | "CORPO" | "MENTE" | "ORDEM" | "ENERGIA";
export type KanbanPriority = "low" | "medium" | "high";

export interface KanbanLabel {
  id: number;
  name: string;
  color: string;
  profileId: string;
}

export interface KanbanTask {
  id: number;
  profileId: string;
  title: string;
  description?: string;
  status: KanbanStatus;
  position: number;
  categoryId: number;
  category: Category;
  labels: string[];
  dueDate?: string;
  priority: KanbanPriority;
  assigneeId?: string;
  /** Reference image for planning/ideas (optional, max 1 per task) */
  imageUrl?: string;
  /** Server path to the image file */
  imagePath?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WeeklyPlan {
  id: number;
  profileId: string;
  planDate?: string;
  title: string;
  categoryId: number;
  category: Category;
  taskId?: number;
  completedAt?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  allDay: boolean;
  reminderOffsetMin: number | null;
  note: string | null;
}

// ── Recurring weekly plan series ─────────────────────────────────────────

export type PlanRepeatType = "once" | "weekly" | "interval";
export type PlanEndType = "never" | "date" | "count";

export interface WeeklyPlanSeries {
  id: number;
  profileId: string;
  title: string;
  categoryId: number;
  category: Category;
  iconType: "asset" | "emoji" | "image" | null;
  iconValue: string | null;
  color: string | null;
  note: string | null;
  repeatType: PlanRepeatType;
  repeatDays: number[] | null;
  repeatInterval: number | null;
  startTime: string | null;
  reminderOffsetMin: number | null;
  durationMinutes: number | null;
  startDate: string;
  endType: PlanEndType;
  endDate: string | null;
  endCount: number | null;
  timezone: string;
  archived: boolean;
  createdAt: string;
}

export interface WeeklyPlanOccurrence {
  id: number;
  seriesId: number;
  occurrenceDate: string;
  completedAt: string | null;
  skipped: boolean;
  overrideTitle: string | null;
  overrideStartTime: string | null;
  reminderOffsetMin: number | null;
}

/** Unified type for the UI — combines old WeeklyPlan and new series occurrences. */
export interface WeeklyPlanItem {
  id: number; // occurrence id or old plan id
  seriesId: number | null; // null for old one-time plans
  planDate?: string;
  title: string;
  categoryId: number;
  category: Category;
  iconType: "asset" | "emoji" | "image" | null;
  iconValue: string | null;
  color: string | null;
  note: string | null;
  completedAt: string | null;
  skipped: boolean;
  startTime: string | null;
  /** Fim do evento "HH:MM" (prioridade sobre startTime + durationMinutes). */
  endTime?: string | null;
  durationMinutes: number | null;
  repeatType: PlanRepeatType | null;
  repeatDays: number[] | null;
  isRecurring: boolean;
  /** Rule metadata for editing a series from one of its visible occurrences. */
  seriesStartDate?: string | null;
  repeatInterval?: number | null;
  repeatEndType?: PlanEndType;
  repeatEndDate?: string | null;
  repeatEndCount?: number | null;
  reminderOffsetMin: number | null;
}

// ── Task sharing ────────────────────────────────────────────────────────────

export type TaskShareResourceType = "plan" | "series";
export type TaskShareTargetType = "friend" | "group";
export type TaskShareRole = "VIEWER" | "COMMENTER" | "EDITOR";
export type SharedTaskAccessRole = TaskShareRole | "OWNER";

export interface TaskSharingUser {
  id: string;
  displayName: string;
  username?: string | null;
  photoUrl?: string | null;
  equippedDecorationId?: string | null;
}

export interface SharedTaskSource {
  targetType: TaskShareTargetType;
  targetId: string;
  targetName: string;
}

export interface TaskSharePermissions {
  canView: boolean;
  canComment: boolean;
  canEdit: boolean;
  canManageShares: boolean;
  canDelete: boolean;
}

export interface SharedTaskSummary {
  owner: TaskSharingUser;
  resourceType: TaskShareResourceType;
  resourceId: number;
  title: string;
  note: string | null;
  category: Category;
  planDate: string | null;
  startTime: string | null;
  endTime: string | null;
  durationMinutes: number | null;
  isRecurring: boolean;
  repeatType: PlanRepeatType | null;
  repeatDays: number[] | null;
  repeatInterval: number | null;
  repeatEndType: PlanEndType | null;
  repeatEndDate: string | null;
  repeatEndCount: number | null;
  completedAt: string | null;
  createdAt: string;
  role: SharedTaskAccessRole;
  sources: SharedTaskSource[];
  commentsCount: number;
  sharesCount: number;
  permissions: TaskSharePermissions;
}

export interface TaskShareRecord {
  id: number;
  ownerId: string;
  resourceType: TaskShareResourceType;
  resourceId: number;
  targetType: TaskShareTargetType;
  targetId: string;
  targetName: string;
  targetUsername: string | null;
  targetPhotoUrl: string | null;
  targetAvatarEmoji: string | null;
  targetAvatarUrl: string | null;
  role: TaskShareRole;
  createdAt: string;
  updatedAt: string;
}

export interface SharedTaskComment {
  id: number;
  ownerId: string;
  resourceType: TaskShareResourceType;
  resourceId: number;
  author: TaskSharingUser;
  body: string;
  createdAt: string;
  canDelete: boolean;
}

export interface SharedTaskDetail {
  task: SharedTaskSummary;
  comments: SharedTaskComment[];
  shares: TaskShareRecord[];
}

export interface SharedTasksResponse {
  incoming: SharedTaskSummary[];
  outgoing: SharedTaskSummary[];
}

export interface FocusSession {
  id: number;
  profileId: string;
  roomId?: number;
  durationMinutes: number;
  targetDurationMinutes: number;
  startedAt: string;
  endedAt?: string;
  taskId?: number;
  xpEarned: number;
  endReason?: "completed" | "gave_up";
  focusedSeconds?: number;
  /** Aura equipped when the session started — stored on the session so later
   *  changes to the equipped aura do not affect ongoing or past sessions. */
  energyType?: string;
}

export interface UserXP {
  profileId: string;
  totalXP: number;
  level: number;
}

export interface XPLedgerEntry {
  id: number;
  profileId: string;
  source: "task" | "kanban" | "focus" | "streak_bonus" | "achievement";
  sourceId?: number;
  xpAmount: number;
  createdAt: string;
}

export function getTaskProgress(tasks: Array<Pick<Task, "completedAt"> & { done?: boolean }>) {
  if (tasks.length === 0) return { completed: 0, total: 0, percentage: 0, streakQualified: false };

  const completed = tasks.filter((task) => Boolean(task.completedAt) || task.done === true).length;
  const percentage = Math.round((completed / tasks.length) * 100);
  return { completed, total: tasks.length, percentage, streakQualified: percentage >= 50 };
}

// ========================================
// Daily Quests System
// ========================================

export type QuestType = "SESSIONS_COUNT" | "TOTAL_MINUTES" | "ROOM_SESSION";

// Machine-readable event used to drive a mission's progress. Each trackable
// daily event maps to exactly one metric.
export type MissionMetric =
  | "SESSIONS_COMPLETED"
  | "TOTAL_MINUTES"
  | "ROOM_SESSION_COMPLETED"
  | "DISTINCT_ROOMS"
  | "TASKS_COMPLETED"
  | "STREAK_DAY"
  | "LONG_SESSION_60"
  | "HABITS_COMPLETED"
  | "EARLY_SESSION_9AM"
  | "WEEKLY_PLAN_COMPLETED"
  | "XP_EARNED";

export interface DailyQuest {
  id: number;
  title: string;
  description: string;
  type: QuestType | null;
  metric?: MissionMetric | string | null;
  targetValue: number;
  coinReward: number;
  isActive: boolean;
  createdAt: string;
}

export interface UserQuestProgress {
  id: number;
  profileId: string;
  questId: number;
  questDate: string;
  currentValue: number;
  isCompleted: boolean;
  isClaimed: boolean;
  completedAt?: string;
  claimedAt?: string;
  createdAt: string;
  quest?: DailyQuest;
}

export interface QuestProgressWithQuest extends UserQuestProgress {
  quest: DailyQuest;
}

/** Icon source type for a habit. */
export type HabitIconType = "asset" | "emoji" | "image";

/** Frequency schedule type for a habit. */
export type HabitFrequencyType = "daily" | "weekdays" | "times_per_week";

/** Goal tracking type for a habit. */
export type HabitGoalType = "check" | "measurable";

export interface UserDailyTask {
  id: number;
  title: string;
  taskDate: string;
  isCompleted: boolean;
  completedAt?: string;
  /** Number of times this habit should be completed each day. */
  dailyTarget: number;
  /** Count logged for the taskDate. */
  completedCount: number;

  // ── Customizable habit fields ──
  iconType: HabitIconType;
  iconValue: string;
  color: string;
  frequencyType: HabitFrequencyType;
  frequencyDays: number[] | null;
  frequencyTarget: number | null;
  goalType: HabitGoalType;
  targetValue: number | null;
  unit: string | null;
  currentProgress: number;
  description: string | null;
  category: string | null;
  startDate: string | null;
  reminderTime: string | null;
  archived: boolean;
  sortOrder: number;
}

export type DecorationRarity = "common" | "rare" | "epic" | "legendary" | "limited";

export interface AvatarDecoration {
  id: string;
  name: string;
  description: string;
  imageUrl: string;
  price: number;
  rarity: DecorationRarity;
  sortOrder: number;
  /** Season id (halloween|christmas|newyear|easter) when this is a seasonal frame. */
  seasonId?: string | null;
}

export interface UserDecoration {
  decorationId: string;
  purchasedAt: string;
}

export interface StreakShieldUsage {
  id: number;
  profileId: string;
  usedOnDate: string;
  streakValueAtUse: number;
}

export type StreakDayStatus = "success" | "protected" | "lost";

export interface StreakDayLog {
  profileId: string;
  logDate: string;
  status: StreakDayStatus;
}

// First month the platform existed (recaps for earlier months are invalid).
export const ENERGYOS_LAUNCH_MONTH = "2026-08-01";

export interface MonthlyRecap {
  id: number;
  profileId: string;
  recapMonth: string;
  totalFocusMinutes: number;
  longestStreak: number;
  streakStartDate?: string;  // First day of the best streak within the month
  streakEndDate?: string;    // Last day of the best streak within the month
  streakIsAlive: boolean;    // Is the streak currently active?
  leagueTier?: string;       // League at the END of the month
  leagueAtStart?: string;    // League at the START of the month (for progression)
  leaguePromoted?: boolean;
  productivityTag?: string;
  gardenCount?: number;
  totalXp: number;           // XP gained IN THIS MONTH (not cumulative!)
  xpSources?: XpSourceBreakdown;  // Breakdown by source for debugging
  coinsGained?: number;      // Coins earned in this month
  coinsSpent?: number;       // Coins spent (purchases) in this month
  missionsCompleted?: number;  // Daily quests completed in this month
  goalsCompleted?: number;   // Goals completed in this month
  achievementsUnlocked?: number;  // Achievements unlocked in this month
  topFocusCategory?: string;  // Most used category for focus sessions
  hasBeenShared?: boolean;
  generatedAt: string;
  finalizedAt?: string;      // When the month was finalized (for past months)
  status: "live" | "final";  // 'live' while month is in progress, 'final' after month end
}

export interface XpSourceBreakdown {
  focus?: number;
  dailyTask?: number;
  checkin?: number;
  achievement?: number;
  [key: string]: number | undefined;
}

export interface StoreItem {
  id: string;
  name: string;
  description: string;
  imageUrl: string;
  price: number;
  rarity: DecorationRarity;
  owned: boolean;
  equipped: boolean;
  /** Season id when this is a seasonal (Edição Limitada) frame. */
  seasonId?: string | null;
  isSeasonal?: boolean;
  isPremiumOnly?: boolean;
  sortOrder?: number;
}

export interface StreakShieldDesign {
  id: string;
  name: string;
  description: string;
  imageUrl: string;
  iconUrl: string;
  price: number;
  rarity: DecorationRarity;
  sortOrder: number;
  isActive: boolean;
}

export interface UserStreakShieldDesign {
  profileId: string;
  shieldDesignId: string;
  purchasedAt: string;
}

export interface ActiveXPBoost {
  userId: string;
  activatedAt: string;
  expiresAt: string;
  multiplier: number;
  isActive: boolean;
}

export interface ActiveCoinBoost {
  userId: string;
  activatedAt: string;
  expiresAt: string;
  multiplier: number;
  isActive: boolean;
}

export interface CoinBoostStoreStatus {
  quantity: number;
  itemType: string;
  boost: ActiveCoinBoost | null;
  multiplier: number;
  isPremium: boolean;
  permanentBoost: boolean;
  maxHeld: number;
  event: { id: string; name: string; accent: string } | null;
  purchasable: boolean;
}

// ── Calendar: external sync types ─────────────────────────────────────────

export interface CalendarConnection {
  id: number;
  profileId: string;
  provider: "google" | "microsoft" | "apple";
  isActive: boolean;
  calendarId?: string;
  connectedAt: string;
  lastSyncedAt?: string;
}

export interface ExternalEvent {
  id: number;
  profileId: string;
  connectionId: number;
  externalId: string;
  title: string;
  description?: string;
  startTime: string;
  endTime: string;
  allDay: boolean;
  location?: string;
  recurrence?: string;
  lastModified?: string;
  isReadonly: boolean;
  createdAt: string;
}

export type CalendarEventSource = "weekly_plan" | "task" | "external";

export interface CalendarEvent {
  id: number;
  source: CalendarEventSource;
  sourceId: number;
  title: string;
  category?: TaskCategory;
  startTime?: string;
  endTime?: string;
  allDay: boolean;
  color: string;
  isReadonly: boolean;
}
