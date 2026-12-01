import { DateTime } from 'luxon';
import {
  computeInterval,
  DailyWindow,
  fitsDailyWindow,
  Interval,
  meetsLeadTime,
  overlaps,
  parseTimeOfDay,
  SLOT_MINUTES,
} from './scheduling';

export interface TechnicianCandidate {
  id: string;
  fullName: string;
  /** Working window for the requested weekday; undefined when not working. */
  window?: DailyWindow;
  /** Blocking appointments of this technician. */
  busy: Interval[];
}

export interface BayCandidate {
  id: string;
  busy: Interval[];
}

export interface AvailabilityInput {
  /** Local date in the dealership timezone, YYYY-MM-DD. */
  date: string;
  timezone: string;
  durationMinutes: number;
  /** Operating window for the requested weekday; undefined when closed. */
  operatingWindow?: DailyWindow;
  /** Active technicians already filtered for qualification. */
  technicians: TechnicianCandidate[];
  /** Active service bays. */
  bays: BayCandidate[];
  now: Date;
}

export interface AvailableSlot {
  start: Date;
  end: Date;
  localStart: string;
  technicians: { id: string; fullName: string }[];
  availableBayCount: number;
}

const isFree = (busy: Interval[], interval: Interval) => !busy.some((b) => overlaps(b, interval));

/**
 * Indicative availability for one local date (FR-006). Booking revalidates everything.
 */
export function computeAvailableSlots(input: AvailabilityInput): AvailableSlot[] {
  const { operatingWindow, timezone } = input;
  if (!operatingWindow) return [];

  const slots: AvailableSlot[] = [];
  const day = DateTime.fromISO(input.date, { zone: timezone }).startOf('day');
  const openMinutes = parseTimeOfDay(operatingWindow.start);
  const closeMinutes = parseTimeOfDay(operatingWindow.end);

  for (let m = openMinutes; m + input.durationMinutes <= closeMinutes; m += SLOT_MINUTES) {
    const hour = Math.floor(m / 60);
    const minute = m % 60;
    const local = day.set({ hour, minute, second: 0, millisecond: 0 });
    // Local times inside a DST gap do not exist; Luxon shifts them, so skip.
    if (local.hour !== hour || local.minute !== minute || local.toISODate() !== input.date) continue;

    const interval = computeInterval(local.toJSDate(), input.durationMinutes);
    if (!meetsLeadTime(interval.start, input.now)) continue;
    if (!fitsDailyWindow(interval, operatingWindow, timezone)) continue;

    const technicians = input.technicians
      .filter((t) => fitsDailyWindow(interval, t.window, timezone) && isFree(t.busy, interval))
      .map((t) => ({ id: t.id, fullName: t.fullName }));
    if (technicians.length === 0) continue;

    const availableBayCount = input.bays.filter((b) => isFree(b.busy, interval)).length;
    if (availableBayCount === 0) continue;

    slots.push({
      start: interval.start,
      end: interval.end,
      localStart: local.toFormat('HH:mm'),
      technicians,
      availableBayCount,
    });
  }
  return slots;
}
