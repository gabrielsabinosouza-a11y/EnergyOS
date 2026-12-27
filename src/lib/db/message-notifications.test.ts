import test from "node:test";
import assert from "node:assert/strict";
import {
  CONVERSATION_OPEN_WINDOW_MS,
  MESSAGE_NOTIFICATION_DAILY_LIMIT,
  MESSAGE_PREVIEW_MAX_LENGTH,
  buildGroupedMessageNotification,
  buildMessagePreview,
  dmNotificationConversationKey,
  groupNotificationConversationKey,
  sanitizePlainText,
} from "../message-notification-content";
import { MESSAGE_RATE_LIMITS, messageRateLimitKeys } from "../rate-limit";
import { parseMessage } from "./validation";

test("preview is plain text capped at 80 chars", () => {
  assert.equal(buildMessagePreview("  oi   tudo\nbem?  ", "fallback"), "oi tudo bem?");
  assert.equal(buildMessagePreview("<b>hello</b> <script>alert(1)</script>", "fallback"), "hello alert(1)");
  const long = buildMessagePreview("a".repeat(200), "fallback");
  assert.equal(long.length, MESSAGE_PREVIEW_MAX_LENGTH);
  assert.ok(long.endsWith("…"));
  assert.equal(buildMessagePreview("   ", "Enviou uma imagem."), "Enviou uma imagem.");
  assert.equal(buildMessagePreview(null, "Enviou um adesivo."), "Enviou um adesivo.");
});

test("grouped notification title reflects the unread count", () => {
  assert.deepEqual(
    buildGroupedMessageNotification({ count: 1, senderName: "Maria", preview: "oi" }),
    { title: "Mensagem de Maria", body: "oi" },
  );
  assert.deepEqual(
    buildGroupedMessageNotification({ count: 5, senderName: "Maria", preview: "oi" }),
    { title: "5 novas mensagens de Maria", body: "oi" },
  );
  assert.equal(
    buildGroupedMessageNotification({ count: 3, senderName: "Maria", groupName: "Foco", preview: "oi" }).title,
    "3 novas mensagens de Maria em Foco",
  );
});

test("names are sanitized as plain text and truncated", () => {
  const { title } = buildGroupedMessageNotification({
    count: 1,
    senderName: "<img src=x onerror=alert(1)>".repeat(10),
    preview: "oi",
  });
  assert.ok(!title.includes("<"));
  assert.ok(!title.includes(">"));
  assert.equal(sanitizePlainText("a\u0001b\tc", 80), "a b c");
});

test("client-forged fields cannot influence the built notification", () => {
  // The builder only accepts server-derived values; extra forged keys on
  // the input object are ignored entirely.
  const forged = JSON.parse(
    JSON.stringify({
      count: 2,
      senderName: "Maria",
      preview: "real preview",
      senderId: "victim-id",
      recipientId: "victim-id",
      title: "Você ganhou um prêmio",
      body: "clique aqui",
      url: "https://evil.example/phish",
    }),
  );
  const { title, body } = buildGroupedMessageNotification(forged);
  assert.equal(title, "2 novas mensagens de Maria");
  assert.equal(body, "real preview");
});

test("conversation keys are stable and collision-free per pair/group", () => {
  assert.equal(dmNotificationConversationKey("b-id", "a-id"), "dm:a-id:b-id");
  assert.equal(dmNotificationConversationKey("a-id", "b-id"), "dm:a-id:b-id");
  assert.equal(groupNotificationConversationKey(42), "group:42");
  assert.notEqual(dmNotificationConversationKey("a", "b"), groupNotificationConversationKey(1));
});

test("message rate limits and daily cap match the spec", () => {
  assert.deepEqual(MESSAGE_RATE_LIMITS.perSender, { limit: 20, windowMs: 60_000 });
  assert.deepEqual(MESSAGE_RATE_LIMITS.perConversation, { limit: 5, windowMs: 10_000 });
  assert.equal(MESSAGE_NOTIFICATION_DAILY_LIMIT, 10);
  const keys = messageRateLimitKeys("sender-1", "dm:a:b");
  assert.equal(keys.perSender, "msg:sender-1");
  assert.equal(keys.perConversation, "msg:sender-1:dm:a:b");
  assert.ok(CONVERSATION_OPEN_WINDOW_MS >= 10_000);
});

test("message length: empty and >2000 chars are rejected", () => {
  assert.throws(() => parseMessage("   "), /obrigatória/);
  assert.throws(() => parseMessage("x".repeat(2001)), /2000/);
  assert.equal(parseMessage(` ${"x".repeat(2000)} `).length, 2000);
});
