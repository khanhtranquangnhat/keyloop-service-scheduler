import { DateTime } from 'luxon';

/** Scheduling unit for start times, durations and schedule boundaries (BR-006, DEC-009). */
export const SLOT_MINUTES = 30;
/** Minimum booking lead time (BR-007). */
export const LEAD_TIME_MINUTES = 60;

const MINUTE_MS = 60_000;

/** Half-open interval [start, end) (BR-008). */
export interface Interval {
  start: Date;
  end: Date;
}

/** Local wall-clock window, "HH:mm" or "HH:mm:ss" (PostgreSQL TIME). */
export interface DailyWindow {
  start: string;
  end: string;
}

export function isValidDuration(durationMinutes: number): boolean {
  return Number.isInteger(durationMinutes) && durationMinutes > 0 && durationMinutes % SLOT_MINUTES === 0;
}

export function computeInterval(start: Date, durationMinutes: number): Interval {
  if (!isValidDuration(durationMinutes)) {
    throw new Error(`Service duration must be a positive multiple of ${SLOT_MINUTES} minutes, got ${durationMinutes}`);
  }
  return { start, end: new Date(start.getTime() + durationMinutes * MINUTE_MS) };
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start.getTime() < b.end.getTime() && b.start.getTime() < a.end.getTime();
}

export function toLocal(instant: Date, timezone: string): DateTime {
  return DateTime.fromJSDate(instant, { zone: timezone });
}

export function isOnLocalGrid(instant: Date, timezone: string): boolean {
  const local = toLocal(instant, timezone);
  return local.minute % SLOT_MINUTES === 0 && local.second === 0 && local.millisecond === 0;
}

export function meetsLeadTime(start: Date, now: Date): boolean {
  return start.getTime() >= now.getTime() + LEAD_TIME_MINUTES * MINUTE_MS;
}

/** Local calendar date and ISO weekday (1 = Monday ... 7 = Sunday) in the dealership timezone. */
export function localDateAndWeekday(instant: Date, timezone: string): { date: string; weekday: number } {
  const local = toLocal(instant, timezone);
  return { date: local.toISODate()!, weekday: local.weekday };
}

/** The dealership-local calendar day containing the instant, as UTC instants [start, end). DST-aware. */
export function localDayRange(instant: Date, timezone: string): Interval {
  const day = toLocal(instant, timezone).startOf('day');
  return { start: day.toJSDate(), end: day.plus({ days: 1 }).toJSDate() };
}

export function parseTimeOfDay(value: string): number {
  const [h, m] = value.split(':').map(Number);
  return h * 60 + m;
}

/**
 * True when the interval lies within the window on a single local date.
 * Appointments crossing local midnight are not supported (BR-009).
 */
export function fitsDailyWindow(interval: Interval, window: DailyWindow | undefined, timezone: string): boolean {
  if (!window) return false;
  const localStart = toLocal(interval.start, timezone);
  const localEnd = toLocal(interval.end, timezone);
  if (localStart.toISODate() !== localEnd.toISODate()) return false;
  const startMinutes = localStart.hour * 60 + localStart.minute;
  const endMinutes = localEnd.hour * 60 + localEnd.minute;
  return startMinutes >= parseTimeOfDay(window.start) && endMinutes <= parseTimeOfDay(window.end);
}

/** Start instant of every 30-minute slot occupied by the interval. */
export function slotStartsOf(interval: Interval): Date[] {
  const slots: Date[] = [];
  for (let t = interval.start.getTime(); t < interval.end.getTime(); t += SLOT_MINUTES * MINUTE_MS) {
    slots.push(new Date(t));
  }
  return slots;
}
