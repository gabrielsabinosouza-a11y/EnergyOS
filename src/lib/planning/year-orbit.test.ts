import test from "node:test";
import assert from "node:assert/strict";
import {
  ORBIT_TAU,
  dayOfYear,
  isoWeekNumber,
  orbitDayAngle,
  orbitPickIndex,
  orbitTargetRotation,
} from "./year-orbit";

/** Day count + keys for a year, built with UTC arithmetic (no TZ drift). */
function yearDays(year: number): string[] {
  const count = Math.round((Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000);
  const keys: string[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(Date.UTC(year, 0, 1 + i));
    keys.push(
      `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`,
    );
  }
  return keys;
}

/** Normalize an angle to [0, 2π). */
function norm(angle: number): number {
  return ((angle % ORBIT_TAU) + ORBIT_TAU) % ORBIT_TAU;
}

/** Smallest absolute angular distance between two angles. */
function angDist(a: number, b: number): number {
  const d = Math.abs(norm(a) - norm(b));
  return Math.min(d, ORBIT_TAU - d);
}

for (const year of [2026, 2028]) {
  test(`orbit rotation/pick consistency — every day of ${year}`, () => {
    const keys = yearDays(year);
    const N = keys.length;
    assert.equal(N, year === 2028 ? 366 : 365, "day count");

    // Sanity: keys are consecutive local dates and day-of-year matches index+1.
    for (let i = 0; i < N; i++) {
      assert.equal(dayOfYear(keys[i]), i + 1, `dayOfYear ${keys[i]}`);
    }

    for (let i = 0; i < N; i++) {
      const theta = orbitDayAngle(i, N);
      // Rotation that focuses this day (minimal arc from rest).
      const R = orbitTargetRotation(theta, 0);
      // World angle where day i sits after rotation: local(-theta) + R.
      const worldOfSelected = norm(-theta + R);
      assert.ok(
        angDist(worldOfSelected, 0) < 1e-9,
        `day ${keys[i]} should sit at front, got ${worldOfSelected}`,
      );

      // Picking at the front must return exactly this day — no ±1 tolerance.
      assert.equal(orbitPickIndex(N, 0, R), i, `front pick for ${keys[i]}`);

      // Picking at the day's own world position must return it too.
      assert.equal(
        orbitPickIndex(N, worldOfSelected, R),
        i,
        `self pick for ${keys[i]}`,
      );

      // Brute-force cross-check: sample world angles every ~0.25° and verify
      // orbitPickIndex returns the geometrically nearest day.
      for (let w = 0; w < ORBIT_TAU; w += ORBIT_TAU / 720) {
        // Nearest day by true geometry: world angle of day j = -theta_j + R.
        let best = 0;
        let bestDist = Infinity;
        for (let j = 0; j < N; j++) {
          const wj = norm(-orbitDayAngle(j, N) + R);
          const d = angDist(w, wj);
          if (d < bestDist) { bestDist = d; best = j; }
        }
        const picked = orbitPickIndex(N, w, R);
        // Allow ties only at exact midpoints (bestDist ~ half spacing).
        const spacing = ORBIT_TAU / N;
        if (bestDist < spacing / 2 - 1e-6) {
          assert.equal(picked, best, `pick mismatch at w=${w} for ${keys[i]}`);
        }
      }
    }
  });
}

test("isoWeekNumber matches known ISO weeks", () => {
  // 2026-01-01 is a Thursday → ISO week 1 of 2026.
  assert.equal(isoWeekNumber(2026, 1, 1), 1);
  // 2026-12-31 is Thursday → ISO week 53 of 2026.
  assert.equal(isoWeekNumber(2026, 12, 31), 53);
  // 2028-01-01 is Saturday → still ISO week 52 of 2027.
  assert.equal(isoWeekNumber(2028, 1, 1), 52);
});
