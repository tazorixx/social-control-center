/**
 * Picks posting times from the owner's daily slots (e.g. 10:00 and 18:00 IST).
 * Pure functions, no dependencies: timezone maths uses Intl.
 */

/** Offset in minutes of `timeZone` from UTC at the given instant (IST = +330). */
export function timezoneOffsetMinutes(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - instant.getTime()) / 60000);
}

/** Local calendar date (YYYY-MM-DD) of an instant in `timeZone`. */
export function localDate(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant);
}

/** UTC instant for local `YYYY-MM-DD` + `HH:MM` in `timeZone`. */
export function zonedTimeToUtc(date: string, time: string, timeZone: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d, hh, mm));
  const offset = timezoneOffsetMinutes(guess, timeZone);
  const result = new Date(guess.getTime() - offset * 60000);
  // Correct once more in case the offset differs at the real instant (DST zones).
  const offset2 = timezoneOffsetMinutes(result, timeZone);
  return offset2 === offset ? result : new Date(guess.getTime() - offset2 * 60000);
}

function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * Next slot at least `minLeadMinutes` after `now` that is not already taken.
 * `taken` holds ISO instants of posts already scheduled; a slot within
 * `toleranceMinutes` of a taken time counts as taken.
 */
export function pickNextSlot(params: {
  now?: Date;
  timezone: string;
  slots: string[];
  taken: string[];
  minLeadMinutes?: number;
  toleranceMinutes?: number;
  searchDays?: number;
}): Date | null {
  const now = params.now ?? new Date();
  const lead = (params.minLeadMinutes ?? 10) * 60000;
  const tolerance = (params.toleranceMinutes ?? 30) * 60000;
  const takenMs = params.taken.map((t) => new Date(t).getTime()).filter((n) => Number.isFinite(n));
  const startDate = localDate(now, params.timezone);
  const slots = [...params.slots].sort();

  for (let day = 0; day < (params.searchDays ?? 30); day++) {
    const date = addDays(startDate, day);
    for (const slot of slots) {
      const candidate = zonedTimeToUtc(date, slot, params.timezone);
      if (candidate.getTime() < now.getTime() + lead) continue;
      if (takenMs.some((t) => Math.abs(t - candidate.getTime()) < tolerance)) continue;
      return candidate;
    }
  }
  return null;
}
