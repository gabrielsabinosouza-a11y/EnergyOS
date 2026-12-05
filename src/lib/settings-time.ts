const TIME_24H = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/;
const TIME_12H = /^(0?[1-9]|1[0-2]):([0-5]\d)\s*(AM|PM)$/i;

/** Converts legacy 12-hour strings and database time values to canonical HH:mm. */
export function normalizeSettingsTime(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const raw = value.trim();
  const time24 = TIME_24H.exec(raw);
  if (time24) return `${time24[1]}:${time24[2]}`;

  const time12 = TIME_12H.exec(raw);
  if (!time12) return undefined;
  const hour = Number(time12[1]) % 12 + (time12[3].toUpperCase() === "PM" ? 12 : 0);
  return `${String(hour).padStart(2, "0")}:${time12[2]}`;
}

/** Duration from bedtime to wake/focus time, wrapping across midnight. */
export function sleepDurationMinutes(sleepTime: string, focusTime: string): number | null {
  const sleep = normalizeSettingsTime(sleepTime);
  const focus = normalizeSettingsTime(focusTime);
  if (!sleep || !focus) return null;
  const toMinutes = (time: string) => {
    const [hours, minutes] = time.split(":").map(Number);
    return hours * 60 + minutes;
  };
  return (toMinutes(focus) - toMinutes(sleep) + 24 * 60) % (24 * 60);
}
