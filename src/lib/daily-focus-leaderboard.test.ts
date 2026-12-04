import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDailyFocusResponse,
  nextLocalMidnight,
  orderDailyFocusEntries,
  type DailyFocusResponseRow,
} from "./daily-focus-leaderboard";

test("daily focus orders higher totals first and breaks ties by when the total was reached", () => {
  const ordered = orderDailyFocusEntries([
    { userId: "later", totalMinutes: 120, reachedAt: "2026-12-02T18:00:00.000Z" },
    { userId: "low", totalMinutes: 90, reachedAt: "2026-12-02T12:00:00.000Z" },
    { userId: "first", totalMinutes: 120, reachedAt: "2026-12-02T17:00:00.000Z" },
  ]);
  assert.deepEqual(ordered.map(({ userId }) => userId), ["first", "later", "low"]);
});

test("daily focus reset follows local midnight across a daylight-saving transition", () => {
  const reset = nextLocalMidnight(new Date("2026-03-08T05:30:00.000Z"), "America/New_York");
  assert.equal(reset.toISOString(), "2026-03-09T04:00:00.000Z");
  const nextDayReset = nextLocalMidnight(reset, "America/New_York");
  assert.equal(nextDayReset.toISOString(), "2026-03-10T04:00:00.000Z");
});

test("the endpoint payload hides opted-out users but keeps the viewer's private position", () => {
  const rows: DailyFocusResponseRow[] = [
    {
      bucket: "top",
      userId: "public-user",
      displayName: "Public",
      avatarUrl: null,
      badge: null,
      totalMinutes: 90,
      reachedAt: "2026-12-02T10:00:00.000Z",
      visible: true,
      rank: 1,
    },
    {
      bucket: "viewer",
      userId: "private-viewer",
      displayName: "Private",
      avatarUrl: "https://example.test/avatar.png",
      badge: "TOP 1",
      rankTitle: "Veterano",
      totalMinutes: 30,
      reachedAt: "2026-12-02T11:00:00.000Z",
      visible: false,
      rank: 2,
    },
  ];
  const response = buildDailyFocusResponse(
    rows,
    "private-viewer",
    "2026-12-02",
    "America/Sao_Paulo",
    "2026-12-03T03:00:00.000Z",
  );
  assert.deepEqual(response.top.map(({ userId }) => userId), ["public-user"]);
  assert.deepEqual(response.yourPosition, {
    userId: "private-viewer",
    displayName: "Private",
    avatarUrl: "https://example.test/avatar.png",
    badge: "TOP 1",
    rankTitle: "Veterano",
    rank: 2,
    totalMinutes: 30,
    visible: false,
  });
});

test("a viewer outside the first ten still receives a pinned own-position row", () => {
  const rows: DailyFocusResponseRow[] = [
    ...Array.from({ length: 10 }, (_, index) => ({
      bucket: "top" as const,
      userId: `user-${index + 1}`,
      displayName: `User ${index + 1}`,
      avatarUrl: null,
      badge: null,
      totalMinutes: 600 - index,
      reachedAt: `2026-12-02T0${index}:00:00.000Z`,
      visible: true,
      rank: index + 1,
    })),
    {
      bucket: "viewer",
      userId: "viewer",
      displayName: "Viewer",
      avatarUrl: null,
      badge: null,
      totalMinutes: 300,
      reachedAt: "2026-12-02T20:00:00.000Z",
      visible: true,
      rank: 11,
    },
  ];
  const response = buildDailyFocusResponse(rows, "viewer", "2026-12-02", "UTC", "2026-12-03T00:00:00.000Z");
  assert.equal(response.top.length, 10);
  assert.equal(response.yourPosition?.rank, 11);
});

test("the endpoint response exposes only the documented leaderboard fields", () => {
  const response = buildDailyFocusResponse(
    [
      {
        bucket: "top",
        userId: "u1",
        displayName: "Name",
        avatarUrl: null,
        badge: "CREATOR",
        totalMinutes: 842,
        reachedAt: "2026-12-02T10:00:00.000Z",
        visible: true,
        rank: 1,
      },
      {
        bucket: "viewer",
        userId: "u1",
        displayName: "Name",
        avatarUrl: null,
        badge: "CREATOR",
        totalMinutes: 842,
        reachedAt: "2026-12-02T10:00:00.000Z",
        visible: true,
        rank: 1,
      },
    ],
    "u1",
    "2026-12-02",
    "UTC",
    "2026-12-03T00:00:00.000Z",
  );
  assert.deepEqual(Object.keys(response).sort(), ["date", "resetAt", "timezone", "top", "yourPosition"]);
  assert.deepEqual(Object.keys(response.top[0]).sort(), [
    "avatarUrl", "badge", "displayName", "isCurrentUser", "rank", "rankTitle", "totalMinutes", "userId",
  ]);
  assert.deepEqual(Object.keys(response.yourPosition ?? {}).sort(), [
    "avatarUrl", "badge", "displayName", "rank", "rankTitle", "totalMinutes", "userId", "visible",
  ]);
});

test("rank titles flow from rows into top entries and the pinned viewer row", () => {
  const rows: DailyFocusResponseRow[] = [
    {
      bucket: "top",
      userId: "u1",
      displayName: "One",
      avatarUrl: null,
      badge: null,
      rankTitle: "Mestre",
      totalMinutes: 200,
      reachedAt: "2026-12-02T10:00:00.000Z",
      visible: true,
      rank: 1,
    },
    {
      bucket: "viewer",
      userId: "me",
      displayName: "Me",
      avatarUrl: null,
      badge: null,
      rankTitle: "Aprendiz",
      totalMinutes: 60,
      reachedAt: "2026-12-02T11:00:00.000Z",
      visible: true,
      rank: 11,
    },
  ];
  const response = buildDailyFocusResponse(rows, "me", "2026-12-02", "UTC", "2026-12-03T00:00:00.000Z");
  assert.equal(response.top[0].rankTitle, "Mestre");
  assert.equal(response.yourPosition?.rankTitle, "Aprendiz");
});
