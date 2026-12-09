import test from "node:test";
import assert from "node:assert/strict";
import {
  applyGuardrails,
  defaultSlots,
  hhmm,
  isInQuietHours,
  minutesOfDay,
  shiftTime,
  suggestNewTime,
  dueSlots,
  rotationIndex,
  clampDailyCap,
} from "./premium-reminder-schedule";
import {
  SLOT_URLS,
  generatePremiumReminder,
  slotKindFor,
  type PremiumReminderSlotKind,
  type ReminderUserContext,
} from "./premium-reminder-messages";

test("minutesOfDay and hhmm round-trip", () => {
  assert.equal(minutesOfDay("22:30"), 22 * 60 + 30);
  assert.equal(hhmm(22 * 60 + 30), "22:30");
  assert.equal(hhmm(24 * 60 + 15), "00:15");
  assert.equal(minutesOfDay("25:00"), null);
  assert.equal(minutesOfDay("bad"), null);
});

test("shiftTime wraps across midnight", () => {
  assert.equal(shiftTime("23:30", 60), "00:30");
  assert.equal(shiftTime("01:00", -120), "23:00");
});

test("quiet hours wrap midnight", () => {
  // 22:30 → 05:00
  assert.equal(isInQuietHours(22 * 60 + 45, "22:30", "05:00"), true);
  assert.equal(isInQuietHours(3 * 60, "22:30", "05:00"), true);
  assert.equal(isInQuietHours(5 * 60, "22:30", "05:00"), false); // end is exclusive
  assert.equal(isInQuietHours(12 * 60, "22:30", "05:00"), false);
  assert.equal(isInQuietHours(22 * 60 + 30, "22:30", "05:00"), true);
});

test("default slots derive from base times", () => {
  const slots = defaultSlots({ focusTime: "08:00", sleepTime: "23:00" });
  assert.deepEqual(
    slots.map((s) => `${s.reminderType}:${s.slotIndex}:${s.time}`),
    [
      "focus:1:08:00",
      "focus:2:14:00",
      "checkin:1:08:00",
      "checkin:2:20:00",
      "sleep:1:22:00",
      "sleep:2:23:00",
    ],
  );
});

test("guardrails: quiet hours block non-sleep slots but never the bedtime reminder", () => {
  const due: Parameters<typeof applyGuardrails>[0]["candidates"] = [
    { reminderType: "focus", slotIndex: 2, time: "23:00" },
    { reminderType: "sleep", slotIndex: 2, time: "23:00" },
  ];
  const result = applyGuardrails({
    candidates: due,
    sentTodayMinutes: [],
    quietStart: "22:30",
    quietEnd: "05:00",
    dailyCap: 8,
    currentMinute: 23 * 60,
  });
  assert.deepEqual(result.allowed.map((s) => s.reminderType), ["sleep"]);
  assert.equal(result.blocked[0].reason, "quiet_hours");
});

test("guardrails: daily cap and 45-minute minimum gap", () => {
  const due: Parameters<typeof applyGuardrails>[0]["candidates"] = [
    { reminderType: "focus", slotIndex: 1, time: "08:00" },
    { reminderType: "checkin", slotIndex: 1, time: "08:20" }, // 20min after 08:00 send → gap block
    { reminderType: "checkin", slotIndex: 2, time: "09:00" }, // 60min after → allowed
    { reminderType: "sleep", slotIndex: 1, time: "22:00" }, // cap of 2 already used → cap block
  ];
  const result = applyGuardrails({
    candidates: due,
    sentTodayMinutes: [7 * 60, 12 * 60], // 2 already sent today, cap = 4
    quietStart: "22:30",
    quietEnd: "05:00",
    dailyCap: 4,
    currentMinute: 8 * 60,
  });
  assert.deepEqual(
    result.allowed.map((s) => `${s.reminderType}:${s.slotIndex}`),
    ["focus:1", "checkin:2"],
  );
  assert.deepEqual(
    result.blocked.map((b) => b.reason),
    ["min_gap", "daily_cap"],
  );
});

test("suggestNewTime shifts out of quiet hours and never moves sleep slots", () => {
  const focus = { reminderType: "focus" as const, slotIndex: 2 as const, time: "21:45" };
  // 22:45 and 23:45 are inside quiet hours; 00:45 too; ... 06:45 is the first clear slot? 21:45+1h=22:45 (quiet), +2h=23:45 (quiet), +3h=00:45 (quiet) ... +6h=03:45(quiet), +7h=04:45(quiet), +8h=05:45 → outside (quiet ends 05:00)
  assert.equal(suggestNewTime(focus, null, "22:30", "05:00"), "05:45");
  const sleep = { reminderType: "sleep" as const, slotIndex: 1 as const, time: "22:00" };
  assert.equal(suggestNewTime(sleep, null, "22:30", "05:00"), null);
  // Same value as the current suggestion → null (no change to announce).
  assert.equal(suggestNewTime({ ...focus }, "05:45", "22:30", "05:00"), null);
});

test("dueSlots matches the current minute", () => {
  const slots = defaultSlots({ focusTime: "08:00", sleepTime: "23:00" });
  assert.deepEqual(dueSlots(slots, 14 * 60).map((s) => s.slotIndex), [2]);
  assert.equal(dueSlots(slots, 9 * 60).length, 0);
});

test("rotationIndex is deterministic and within range", () => {
  assert.equal(rotationIndex("user:2026-12-12:focus-morning", 10), rotationIndex("user:2026-12-12:focus-morning", 10));
  for (let i = 0; i < 50; i += 1) {
    const index = rotationIndex(`seed-${i}`, 10);
    assert.ok(index >= 0 && index < 10);
  }
});

test("clampDailyCap enforces 4..12", () => {
  assert.equal(clampDailyCap(2), 4);
  assert.equal(clampDailyCap(99), 12);
  assert.equal(clampDailyCap("7"), 7);
  assert.equal(clampDailyCap(undefined), 8);
});

// ── Message generator ───────────────────────────────────────────────────────

const RICH_CONTEXT: ReminderUserContext = {
  language: "pt-BR",
  streak: 12,
  level: 2,
  xpToNextLevel: 340,
  leaguePosition: 5,
  shieldsLeft: 3,
  focusMinutesToday: 0,
  lastSleepHours: 7.5,
  checkinDoneToday: false,
};

const KINDS: PremiumReminderSlotKind[] = [
  "focus-morning",
  "focus-afternoon",
  "checkin-morning",
  "checkin-evening",
  "sleep-winddown",
  "sleep-final",
];

function kindToTypeSlot(kind: PremiumReminderSlotKind): { type: "focus" | "checkin" | "sleep"; slotIndex: 1 | 2 } {
  switch (kind) {
    case "focus-morning": return { type: "focus", slotIndex: 1 };
    case "focus-afternoon": return { type: "focus", slotIndex: 2 };
    case "checkin-morning": return { type: "checkin", slotIndex: 1 };
    case "checkin-evening": return { type: "checkin", slotIndex: 2 };
    case "sleep-winddown": return { type: "sleep", slotIndex: 1 };
    case "sleep-final": return { type: "sleep", slotIndex: 2 };
  }
}

test("every kind deep-links to the right page", () => {
  for (const kind of KINDS) {
    const { type, slotIndex } = kindToTypeSlot(kind);
    const message = generatePremiumReminder(type, slotIndex, RICH_CONTEXT, "seed");
    assert.equal(message.url, SLOT_URLS[kind]);
  }
  assert.equal(slotKindFor("checkin", 2), "checkin-evening");
});

test("title + body stay under 90 characters across seeds, kinds and languages", () => {
  for (const language of ["pt-BR", "en"] as const) {
    const context = { ...RICH_CONTEXT, language };
    for (const kind of KINDS) {
      const { type, slotIndex } = kindToTypeSlot(kind);
      for (let i = 0; i < 60; i += 1) {
        const message = generatePremiumReminder(type, slotIndex, context, `seed-${i}`);
        const total = Array.from(message.title + message.body).length;
        assert.ok(total < 90, `${language}/${kind} seed-${i} is ${total} chars: ${message.title} ${message.body}`);
      }
    }
  }
});

test("rotation produces at least 10 distinct variations per kind", () => {
  for (const language of ["pt-BR", "en"] as const) {
    const context = { ...RICH_CONTEXT, language };
    for (const kind of KINDS) {
      const { type, slotIndex } = kindToTypeSlot(kind);
      const messages = new Set<string>();
      for (let i = 0; i < 40; i += 1) {
        const message = generatePremiumReminder(type, slotIndex, context, `seed-${i}`);
        messages.add(`${message.title}|${message.body}`);
      }
      assert.ok(messages.size >= 10, `${language}/${kind} only rotated ${messages.size} variations`);
    }
  }
});

test("generator never fails on a sparse context", () => {
  const sparse: ReminderUserContext = {
    language: "en",
    streak: 0,
    level: 1,
    xpToNextLevel: 1000,
    leaguePosition: null,
    shieldsLeft: 0,
    focusMinutesToday: 0,
    lastSleepHours: null,
    checkinDoneToday: false,
  };
  for (const kind of KINDS) {
    const { type, slotIndex } = kindToTypeSlot(kind);
    for (let i = 0; i < 20; i += 1) {
      const message = generatePremiumReminder(type, slotIndex, sparse, `sparse-${i}`);
      assert.ok(message.title.length > 0);
      assert.ok(message.body.length > 0);
    }
  }
});

test("same seed yields the same message (stable within the day)", () => {
  const a = generatePremiumReminder("focus", 1, RICH_CONTEXT, "user:2026-12-12:focus-morning");
  const b = generatePremiumReminder("focus", 1, RICH_CONTEXT, "user:2026-12-12:focus-morning");
  assert.equal(a.title, b.title);
  assert.equal(a.body, b.body);
});
