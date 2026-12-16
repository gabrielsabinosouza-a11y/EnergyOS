import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addVacationDays,
  calculateVacationBudget,
  getVacationUnavailableReason,
  getVacationStreakDays,
  isVacationCooldownActive,
  localMidnightUtc,
} from "./vacation";
import { runVacationActivationAfterConfirmation } from "./vacation-confirmation";

describe("vacation budget", () => {
  it("makes first use available immediately regardless of account age", () => {
    const createdAt = new Date("2026-06-10T15:00:00.000Z");
    const budget = calculateVacationBudget([], createdAt, new Date("2026-06-10T15:00:00.000Z"));

    assert.deepEqual(budget, {
      remainingDays: 15,
      nextUnlockAt: null,
    });
  });

  it("starts the next six-month period from the latest vacation", () => {
    const period = {
      startAt: new Date("2026-06-10T15:00:00.000Z"),
      endedAt: new Date("2026-06-14T15:00:00.000Z"),
      startDate: "2026-06-10",
      plannedEndDate: "2026-06-14",
      daysUsed: 5,
      status: "ended" as const,
      timezone: "America/Sao_Paulo",
    };
    const beforeUnlock = calculateVacationBudget(
      [period],
      new Date("2025-01-01T00:00:00.000Z"),
      new Date("2026-12-14T14:59:59.999Z"),
    );
    const atUnlock = calculateVacationBudget(
      [period],
      new Date("2025-01-01T00:00:00.000Z"),
      new Date("2026-12-14T15:00:00.000Z"),
    );

    assert.equal(beforeUnlock.remainingDays, 0);
    assert.equal(beforeUnlock.nextUnlockAt, "2026-12-14T15:00:00.000Z");
    assert.equal(atUnlock.remainingDays, 15);
  });

  it("uses the later of profile eligibility and the latest vacation", () => {
    const budget = calculateVacationBudget(
      [{
        startAt: new Date("2027-01-10T15:00:00.000Z"),
        endedAt: new Date("2027-01-14T15:00:00.000Z"),
        startDate: "2027-01-10",
        plannedEndDate: "2027-01-14",
        daysUsed: 5,
        status: "ended",
        timezone: "America/Sao_Paulo",
      }],
      new Date("2026-01-01T00:00:00.000Z"),
      new Date("2027-07-14T14:59:59.999Z"),
    );

    assert.deepEqual(budget, {
      remainingDays: 0,
      nextUnlockAt: "2027-07-14T15:00:00.000Z",
    });
  });

  it("clamps six month unlocks to the final calendar day when needed", () => {
    const budget = calculateVacationBudget(
      [{
        startAt: new Date("2026-03-31T15:00:00.000Z"),
        endedAt: new Date("2026-03-31T15:00:00.000Z"),
        startDate: "2026-03-31",
        plannedEndDate: "2026-04-01",
        daysUsed: 2,
        status: "ended",
        timezone: "America/Sao_Paulo",
      }],
      new Date("2025-01-01T00:00:00.000Z"),
      new Date("2026-09-30T15:00:00.000Z"),
    );

    assert.deepEqual(budget, {
      remainingDays: 15,
      nextUnlockAt: "2026-09-30T15:00:00.000Z",
    });
  });

  it("reports whether the unlock timestamp has passed", () => {
    const unlockAt = "2026-12-10T15:00:00.000Z";
    assert.equal(isVacationCooldownActive(unlockAt, new Date("2026-12-10T14:59:59.999Z")), true);
    assert.equal(isVacationCooldownActive(unlockAt, new Date("2026-12-10T15:00:00.000Z")), false);
  });

  it("keeps non-Premium users blocked regardless of vacation history", () => {
    const now = new Date("2027-01-01T00:00:00.000Z");
    const availableBudget = calculateVacationBudget([], new Date("2020-01-01T00:00:00.000Z"), now);
    const lockedBudget = calculateVacationBudget([{
      startAt: new Date("2026-06-01T00:00:00.000Z"),
      endedAt: new Date("2026-12-01T00:00:00.000Z"),
      startDate: "2026-06-01",
      plannedEndDate: "2026-06-15",
      daysUsed: 15,
      status: "ended",
      timezone: "America/Sao_Paulo",
    }], new Date("2020-01-01T00:00:00.000Z"), now);

    assert.equal(getVacationUnavailableReason(false, false, availableBudget, now), "premium_required");
    assert.equal(getVacationUnavailableReason(false, false, lockedBudget, now), "premium_required");
  });
});

describe("vacation activation confirmation", () => {
  it("activates only after explicit confirmation", async () => {
    let activationCalls = 0;
    await runVacationActivationAfterConfirmation(true, async () => { activationCalls += 1; });
    assert.equal(activationCalls, 1);
  });

  it("does not call activation when the user cancels", async () => {
    let activationCalls = 0;
    await runVacationActivationAfterConfirmation(false, async () => { activationCalls += 1; });
    assert.equal(activationCalls, 0);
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
