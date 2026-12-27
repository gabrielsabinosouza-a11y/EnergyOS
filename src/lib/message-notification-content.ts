/**
 * Pure builders for DM/group message notifications.
 *
 * Everything here is derived from server-side values only (sender display
 * name, group name, the saved message text). Client-supplied titles,
 * recipients or previews must never reach these helpers — the bell payload
 * is built exclusively from what the server already persisted.
 */

export const MESSAGE_PREVIEW_MAX_LENGTH = 80;
/** Daily cap for *new* message notifications per recipient. Updates to an
 * existing unread grouped notification do not consume a slot. */
export const MESSAGE_NOTIFICATION_DAILY_LIMIT = 10;
/** A recipient whose read marker is fresher than this is treated as having
 * the conversation open (chat clients refresh it while visible/polling). */
export const CONVERSATION_OPEN_WINDOW_MS = 15_000;

/** Strip markup/control characters and collapse whitespace so names and
 * previews are always plain text (the bell also renders via React text). */
export function sanitizePlainText(value: string | null | undefined, maxLength: number): string {
  if (!value) return "";
  const withoutControls = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ");
  const withoutTags = withoutControls.replace(/<[^>]*>/g, " ");
  const collapsed = withoutTags.replace(/\s+/g, " ").trim();
  return collapsed.length > maxLength ? collapsed.slice(0, maxLength) : collapsed;
}

/** Preview of the saved message text, capped at 80 chars (with ellipsis).
 * Falls back to a server-chosen label for media-only messages. */
export function buildMessagePreview(
  text: string | null | undefined,
  fallbackLabel: string,
): string {
  const clean = sanitizePlainText(text, MESSAGE_PREVIEW_MAX_LENGTH + 1);
  if (!clean) return sanitizePlainText(fallbackLabel, MESSAGE_PREVIEW_MAX_LENGTH);
  if (clean.length > MESSAGE_PREVIEW_MAX_LENGTH) {
    return `${clean.slice(0, MESSAGE_PREVIEW_MAX_LENGTH - 1)}…`;
  }
  return clean;
}

export interface GroupedMessageNotificationInput {
  /** Unread messages in this episode (1 = first message since last read). */
  count: number;
  senderName: string;
  groupName?: string;
  preview: string;
}

/** Title/body for the single grouped notification per conversation. */
export function buildGroupedMessageNotification(
  input: GroupedMessageNotificationInput,
): { title: string; body: string } {
  const sender = sanitizePlainText(input.senderName, MESSAGE_PREVIEW_MAX_LENGTH) || "Alguém";
  const group = input.groupName
    ? sanitizePlainText(input.groupName, MESSAGE_PREVIEW_MAX_LENGTH)
    : "";
  const count = Math.max(1, Math.floor(input.count) || 1);
  const title =
    count > 1
      ? group
        ? `${count} novas mensagens de ${sender} em ${group}`
        : `${count} novas mensagens de ${sender}`
      : group
        ? `Mensagem de ${sender} em ${group}`
        : `Mensagem de ${sender}`;
  return { title, body: input.preview };
}

/** Stable conversation keys for grouped message notifications. The DM key
 * matches the legacy idempotency-key format (`dm:<least>:<greatest>`), so
 * pre-migration rows map onto the same conversation after backfill. */
export function dmNotificationConversationKey(a: string, b: string): string {
  return `dm:${[a, b].sort().join(":")}`;
}

export function groupNotificationConversationKey(groupId: number): string {
  return `group:${groupId}`;
}
