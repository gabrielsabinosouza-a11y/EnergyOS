import assert from "node:assert/strict";
import test from "node:test";
import {
  countFocusRoomsByFilter,
  focusRoomRemainingMs,
  formatFocusRoomDurationLabel,
  isExpiredFocusRoom,
  selectFocusRooms,
} from "./focus-room-timer";

test("uses endsAt minus server-adjusted now while active", () => {
  const room = { status: "active", durationMinutes: 30, endsAt: "2026-01-01T00:00:30.000Z" };
  const nowMs = new Date("2026-01-01T00:00:00.000Z").getTime();
  assert.equal(focusRoomRemainingMs(room, nowMs, 0), 30000);
});

test("server offset corrects client clock skew", () => {
  const room = { status: "active", durationMinutes: 30, endsAt: "2026-01-01T00:00:30.000Z" };
  // client clock is 5 seconds ahead
  const nowMs = new Date("2026-01-01T00:00:05.000Z").getTime();
  const serverOffsetMs = new Date("2026-01-01T00:00:00.000Z").getTime() - nowMs; // -5000
  assert.equal(focusRoomRemainingMs(room, nowMs, serverOffsetMs), 30000);
});

test("paused returns remainingSeconds", () => {
  const room = { status: "paused", durationMinutes: 30, remainingSeconds: 120 };
  assert.equal(focusRoomRemainingMs(room, Date.now(), 0), 120000);
});

test("returns null when not running", () => {
  const room = { status: "waiting", durationMinutes: 30 };
  assert.equal(focusRoomRemainingMs(room, Date.now(), 0), null);
});

test("clamps negative to zero", () => {
  const room = { status: "active", durationMinutes: 30, endsAt: "2026-01-01T00:00:00.000Z" };
  const nowMs = new Date("2026-01-01T00:00:10.000Z").getTime();
  assert.equal(focusRoomRemainingMs(room, nowMs, 0), 0);
});

// ─── List grouping: filters, counts, ordering ────────────────────────────────

const room = (id: number, status: string) => ({ id, status, durationMinutes: 30 });

test("isExpiredFocusRoom groups only terminal statuses as expired", () => {
  for (const status of ["waiting", "active", "paused", "restarting", "confirming"]) {
    assert.equal(isExpiredFocusRoom(room(1, status)), false, status);
  }
  for (const status of ["expired", "completed"]) {
    assert.equal(isExpiredFocusRoom(room(1, status)), true, status);
  }
});

test("counts rooms per filter bucket", () => {
  const rooms = [
    room(1, "active"), room(2, "waiting"), room(3, "paused"),
    room(4, "completed"), room(5, "expired"),
  ];
  assert.deepEqual(countFocusRoomsByFilter(rooms), { all: 5, active: 3, expired: 2 });
  assert.deepEqual(countFocusRoomsByFilter([]), { all: 0, active: 0, expired: 0 });
});

test("selectFocusRooms sorts active before expired and filters buckets", () => {
  const rooms = [
    room(1, "expired"), room(2, "active"), room(3, "completed"),
    room(4, "waiting"), room(5, "paused"), room(6, "expired"),
  ];
  assert.deepEqual(selectFocusRooms(rooms, "all").map((r) => r.id), [2, 4, 5, 1, 3, 6]);
  assert.deepEqual(selectFocusRooms(rooms, "active").map((r) => r.id), [2, 4, 5]);
  assert.deepEqual(selectFocusRooms(rooms, "expired").map((r) => r.id), [1, 3, 6]);
  assert.deepEqual(selectFocusRooms([], "all"), []);
});

test("selectFocusRooms handles 20+ rooms without mutating the input", () => {
  const rooms = Array.from({ length: 25 }, (_, i) =>
    room(i + 1, i % 3 === 0 ? "expired" : "active"),
  );
  const snapshot = rooms.map((r) => r.id);
  const selected = selectFocusRooms(rooms, "all");
  assert.equal(selected.length, 25);
  assert.equal(selected[0].status, "active");
  assert.equal(selected[selected.length - 1].status, "expired");
  assert.deepEqual(rooms.map((r) => r.id), snapshot);
  assert.equal(countFocusRoomsByFilter(rooms).all, 25);
});

test("formatFocusRoomDurationLabel renders compact durations", () => {
  assert.equal(formatFocusRoomDurationLabel(10), "10min");
  assert.equal(formatFocusRoomDurationLabel(45), "45min");
  assert.equal(formatFocusRoomDurationLabel(60), "1h");
  assert.equal(formatFocusRoomDurationLabel(90), "1h 30min");
  assert.equal(formatFocusRoomDurationLabel(120), "2h");
});
