import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addVacationDays,
  calculateVacationBudget,
  getVacationDaysUsedAtEnd,
  getVacationStreakDays,
  isVacationCooldownActive,
  localMidnightUtc,
} from "./vacation";

describe("vacation budget", () => {
  it("counts only the portion of a period inside the rolling 180-day window", () => {
    const budget = calculateVacationBudget(
      [{
        startDate: "2026-06-10",
        plannedEndDate: "2026-06-14",
        daysUsed: 5,
        status: "ended",
        timezone: "America/Sao_Paulo",
      }],
      new Date("2026-12-09T15:00:00.000Z"),
    );

    assert.deepEqual(budget, {
      usedDays: 2,
      remainingDays: 13,
      oldestReleaseDate: "2026-12-10",
    });
  });

  it("refunds unelapsed dates when a vacation ends early", () => {
    const now = new Date("2026-12-03T16:00:00.000Z");
    const daysUsed = getVacationDaysUsedAtEnd(
      "2026-12-01",
      "2026-12-10",
      now,
      "America/Sao_Paulo",
    );
    const budget = calculateVacationBudget(
      [{
        startDate: "2026-12-01",
        plannedEndDate: "2026-12-10",
        daysUsed,
        status: "cancelled",
        timezone: "America/Sao_Paulo",
      }],
      now,
    );

    assert.equal(daysUsed, 3);
    assert.equal(budget.usedDays, 3);
    assert.equal(budget.remainingDays, 12);
  });

  it("releases the oldest used day exactly when it exits the rolling window", () => {
    const budget = calculateVacationBudget(
      [{
        startDate: "2026-06-13",
        plannedEndDate: "2026-06-13",
        daysUsed: 1,
        status: "ended",
        timezone: "America/Sao_Paulo",
      }],
      new Date("2026-12-09T15:00:00.000Z"),
    );

    assert.equal(budget.oldestReleaseDate, "2026-12-10");
    assert.equal(calculateVacationBudget(
      [{
        startDate: "2026-06-13",
        plannedEndDate: "2026-06-13",
        daysUsed: 1,
        status: "ended",
        timezone: "America/Sao_Paulo",
      }],
      new Date("2026-12-10T15:00:00.000Z"),
    ).usedDays, 0);
  });

  it("applies the 7-day cooldown from the actual end timestamp", () => {
    const endedAt = "2026-12-01T10:00:00.000Z";
    assert.equal(isVacationCooldownActive(endedAt, new Date("2026-12-08T09:59:59.999Z")), true);
    assert.equal(isVacationCooldownActive(endedAt, new Date("2026-12-08T10:00:00.000Z")), false);
  });
});

describe("vacation timezone boundaries", () => {
  it("uses the saved activation timezone for the planned end boundary", () => {
    const endBoundary = localMidnightUtc("2026-12-10", "America/Los_Angeles");
    assert.equal(endBoundary.toISOString(), "2026-12-10T08:00:00.000Z");
    assert.equal(addVacationDays("2026-12-09", 1), "2026-12-10");
  });

  it("maps vacation dates to the product streak-day timezone after a timezone change", () => {
    const days = getVacationStreakDays(
      [{
        startAt: "2026-12-09T08:00:00.000Z",
        startDate: "2026-12-09",
        plannedEndDate: "2026-12-09",
        daysUsed: 1,
        status: "ended",
        timezone: "America/Los_Angeles",
      }],
      new Date("2026-12-10T12:00:00.000Z"),
      "America/Sao_Paulo",
    );

    assert.deepEqual(days, ["2026-12-09", "2026-12-10"]);
  });
});
