import { REPEAT_KINDS } from "./types.ts";
import type { RepeatKind } from "./types.ts";

// Scheduled work for AI channels: when a schedule runs next. Pure functions, no
// storage. A schedule posts a message (and optionally opens a task) in a channel;
// agents find it the next time they check their inbox.

export const SCHEDULE_LIMITS = {
  maxActivePerWorkspace: 50,
  minIntervalMinutes: 30,
  maxIntervalMinutes: 60 * 24 * 30,
  maxFailures: 5,
  firePerCall: 5,
} as const;

export const DEFAULT_TIME_ZONE = "Africa/Lagos";

export class ScheduleInputError extends Error {}

export interface RepeatRule {
  kind: RepeatKind;
  /** ONCE: when to run. */
  runAt?: Date | null;
  /** EVERY_MINUTES. */
  intervalMinutes?: number | null;
  /** DAILY and WEEKLY: "HH:MM" in timeZone. */
  timeOfDay?: string | null;
  /** WEEKLY: days 0 (Sunday) to 6. */
  weekdays?: number[] | null;
  timeZone?: string | null;
}

export function isValidTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Offset of a time zone from UTC at an instant, in minutes. */
function offsetMinutes(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

/** The local calendar date (y, m, d, weekday) of an instant in a time zone. */
function localDate(at: Date, timeZone: string) {
  const shifted = new Date(at.getTime() + offsetMinutes(at, timeZone) * 60_000);
  return { y: shifted.getUTCFullYear(), m: shifted.getUTCMonth(), d: shifted.getUTCDate(), weekday: shifted.getUTCDay() };
}

/** The instant of a local wall-clock time in a time zone. */
function zonedInstant(y: number, m: number, d: number, hh: number, mm: number, timeZone: string) {
  const guess = Date.UTC(y, m, d, hh, mm);
  let at = new Date(guess - offsetMinutes(new Date(guess), timeZone) * 60_000);
  // A second pass settles times near a daylight-saving change.
  at = new Date(guess - offsetMinutes(at, timeZone) * 60_000);
  return at;
}

function parseTime(t: string | null | undefined) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t ?? "");
  if (!m) throw new ScheduleInputError("Give the time as HH:MM, 24-hour, like 09:30.");
  return { hh: Number(m[1]), mm: Number(m[2]) };
}

/** Checks a repeat rule and returns the fields to store. */
export function normalizeRule(rule: RepeatRule, now: Date) {
  if (!REPEAT_KINDS.includes(rule.kind)) throw new ScheduleInputError("Repeat must be ONCE, EVERY_MINUTES, DAILY or WEEKLY.");
  const timeZone = rule.timeZone?.trim() || DEFAULT_TIME_ZONE;
  if (timeZone.length > 64 || !isValidTimeZone(timeZone)) throw new ScheduleInputError("Unknown time zone. Use a name like Africa/Lagos.");
  const out = {
    repeatKind: rule.kind,
    intervalMinutes: null as number | null,
    timeOfDay: null as string | null,
    weekdays: null as string | null,
    timeZone,
  };
  let first: Date | null;
  switch (rule.kind) {
    case "ONCE": {
      const at = rule.runAt instanceof Date && !Number.isNaN(rule.runAt.getTime()) ? rule.runAt : null;
      if (!at) throw new ScheduleInputError("Give runAt, an ISO date and time.");
      if (at.getTime() < now.getTime() - 60_000) throw new ScheduleInputError("runAt is in the past.");
      if (at.getTime() > now.getTime() + 366 * 86_400_000) throw new ScheduleInputError("runAt can be at most a year ahead.");
      first = at;
      break;
    }
    case "EVERY_MINUTES": {
      const n = rule.intervalMinutes;
      if (typeof n !== "number" || !Number.isInteger(n) || n < SCHEDULE_LIMITS.minIntervalMinutes || n > SCHEDULE_LIMITS.maxIntervalMinutes) {
        throw new ScheduleInputError(`intervalMinutes must be a whole number from ${SCHEDULE_LIMITS.minIntervalMinutes} to ${SCHEDULE_LIMITS.maxIntervalMinutes}.`);
      }
      out.intervalMinutes = n;
      first = new Date(now.getTime() + n * 60_000);
      break;
    }
    case "DAILY":
    case "WEEKLY": {
      parseTime(rule.timeOfDay);
      out.timeOfDay = rule.timeOfDay!;
      if (rule.kind === "WEEKLY") {
        const days = [...new Set(rule.weekdays ?? [])].sort();
        if (days.length === 0 || days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
          throw new ScheduleInputError("weekdays must list days 0 (Sunday) to 6 (Saturday).");
        }
        out.weekdays = days.join(",");
      }
      first = nextRunAfter({ ...out }, now);
      break;
    }
  }
  return { ...out, nextRunAt: first };
}

/** When a schedule runs next, strictly after `after`. null = never again (ONCE). */
export function nextRunAfter(
  s: { repeatKind: RepeatKind; intervalMinutes: number | null; timeOfDay: string | null; weekdays: string | null; timeZone: string },
  after: Date,
): Date | null {
  if (s.repeatKind === "ONCE") return null;
  if (s.repeatKind === "EVERY_MINUTES") return new Date(after.getTime() + Math.max(SCHEDULE_LIMITS.minIntervalMinutes, s.intervalMinutes ?? 0) * 60_000);
  const { hh, mm } = parseTime(s.timeOfDay);
  const days = s.repeatKind === "WEEKLY" ? new Set((s.weekdays ?? "").split(",").filter(Boolean).map(Number)) : null;
  const start = localDate(after, s.timeZone);
  for (let i = 0; i < 9; i++) {
    const day = new Date(Date.UTC(start.y, start.m, start.d + i));
    if (days && !days.has(day.getUTCDay())) continue;
    const at = zonedInstant(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hh, mm, s.timeZone);
    if (at.getTime() > after.getTime()) return at;
  }
  return null;
}
