import {
  computeInterval,
  fitsDailyWindow,
  isOnLocalGrid,
  localDateAndWeekday,
  localDayRange,
  meetsLeadTime,
  overlaps,
  slotStartsOf,
} from './scheduling';

const utc = (iso: string) => new Date(iso);

describe('computeInterval', () => {
  it('derives end from service duration as a half-open interval', () => {
    const i = computeInterval(utc('2026-12-01T09:00:00Z'), 90);
    expect(i.start.toISOString()).toBe('2026-12-01T09:00:00.000Z');
    expect(i.end.toISOString()).toBe('2026-12-01T10:30:00.000Z');
  });

  it.each([0, -30, 45, 31])('rejects duration %p that is not a positive multiple of 30', (d) => {
    expect(() => computeInterval(utc('2026-12-01T09:00:00Z'), d)).toThrow();
  });
});

describe('overlaps (half-open [start, end))', () => {
  const a = { start: utc('2026-12-01T09:00:00Z'), end: utc('2026-12-01T10:00:00Z') };

  it('treats back-to-back intervals as not overlapping', () => {
    expect(overlaps(a, { start: utc('2026-12-01T10:00:00Z'), end: utc('2026-12-01T11:00:00Z') })).toBe(false);
    expect(overlaps(a, { start: utc('2026-12-01T08:00:00Z'), end: utc('2026-12-01T09:00:00Z') })).toBe(false);
  });

  it('detects partial, contained and identical overlaps', () => {
    expect(overlaps(a, { start: utc('2026-12-01T09:30:00Z'), end: utc('2026-12-01T10:30:00Z') })).toBe(true);
    expect(overlaps(a, { start: utc('2026-12-01T09:00:00Z'), end: utc('2026-12-01T09:30:00Z') })).toBe(true);
    expect(overlaps(a, { start: utc('2026-12-01T08:00:00Z'), end: utc('2026-12-01T12:00:00Z') })).toBe(true);
    expect(overlaps(a, a)).toBe(true);
  });
});

describe('isOnLocalGrid', () => {
  it('accepts :00 and :30 local times', () => {
    expect(isOnLocalGrid(utc('2026-12-01T09:00:00Z'), 'Europe/London')).toBe(true);
    expect(isOnLocalGrid(utc('2026-12-01T09:30:00Z'), 'Europe/London')).toBe(true);
  });

  it('rejects off-grid minutes and non-zero seconds', () => {
    expect(isOnLocalGrid(utc('2026-12-01T09:15:00Z'), 'Europe/London')).toBe(false);
    expect(isOnLocalGrid(utc('2026-12-01T09:00:01Z'), 'Europe/London')).toBe(false);
  });

  it('evaluates the grid in local time for :45 offset zones (Asia/Kathmandu, UTC+05:45)', () => {
    // 03:15Z == 09:00 local
    expect(isOnLocalGrid(utc('2026-12-01T03:15:00Z'), 'Asia/Kathmandu')).toBe(true);
    // 03:00Z == 08:45 local
    expect(isOnLocalGrid(utc('2026-12-01T03:00:00Z'), 'Asia/Kathmandu')).toBe(false);
  });
});

describe('meetsLeadTime (minimum one hour)', () => {
  const now = utc('2026-12-01T08:00:00Z');
  it('accepts exactly one hour ahead (boundary)', () => {
    expect(meetsLeadTime(utc('2026-12-01T09:00:00Z'), now)).toBe(true);
  });
  it('rejects less than one hour ahead', () => {
    expect(meetsLeadTime(utc('2026-12-01T08:59:59Z'), now)).toBe(false);
    expect(meetsLeadTime(utc('2026-12-01T08:30:00Z'), now)).toBe(false);
  });
});

describe('localDateAndWeekday', () => {
  it('uses the dealership timezone, not UTC, to determine the day', () => {
    // 2026-12-01 23:30Z is Wednesday 2026-12-02 07:30 in Singapore (UTC+8)
    expect(localDateAndWeekday(utc('2026-12-01T23:30:00Z'), 'Asia/Singapore')).toEqual({
      date: '2026-12-02',
      weekday: 3,
    });
  });
});

describe('localDayRange (BR-010a load window)', () => {
  it('spans the dealership-local calendar day as UTC instants', () => {
    expect(localDayRange(utc('2026-12-01T23:30:00Z'), 'Asia/Singapore')).toEqual({
      start: utc('2026-12-01T16:00:00Z'),
      end: utc('2026-12-02T16:00:00Z'),
    });
  });

  it('is 23 hours long on the spring-forward day', () => {
    const range = localDayRange(utc('2026-03-29T12:00:00Z'), 'Europe/London');
    expect(range).toEqual({ start: utc('2026-03-29T00:00:00Z'), end: utc('2026-03-29T23:00:00Z') });
  });
});

describe('fitsDailyWindow', () => {
  const window = { start: '08:00', end: '17:00' };
  const tz = 'Europe/London';

  it('accepts an interval exactly filling the window boundaries', () => {
    expect(fitsDailyWindow(computeInterval(utc('2026-12-01T08:00:00Z'), 60), window, tz)).toBe(true);
    expect(fitsDailyWindow(computeInterval(utc('2026-12-01T16:00:00Z'), 60), window, tz)).toBe(true);
  });

  it('rejects an interval starting before opening or ending after closing', () => {
    expect(fitsDailyWindow(computeInterval(utc('2026-12-01T07:30:00Z'), 60), window, tz)).toBe(false);
    expect(fitsDailyWindow(computeInterval(utc('2026-12-01T16:30:00Z'), 60), window, tz)).toBe(false);
  });

  it('rejects when no window exists (closed / not working)', () => {
    expect(fitsDailyWindow(computeInterval(utc('2026-12-01T09:00:00Z'), 60), undefined, tz)).toBe(false);
  });

  it('rejects an interval that crosses local midnight', () => {
    const lateWindow = { start: '00:00', end: '23:30' };
    expect(fitsDailyWindow(computeInterval(utc('2026-12-01T23:30:00Z'), 60), lateWindow, tz)).toBe(false);
  });

  it('accepts HH:mm:ss values as returned by PostgreSQL TIME columns', () => {
    expect(
      fitsDailyWindow(computeInterval(utc('2026-12-01T08:00:00Z'), 60), { start: '08:00:00', end: '17:00:00' }, tz),
    ).toBe(true);
  });

  it('interprets the window in local time during summer time (BST, UTC+1)', () => {
    // 07:00Z == 08:00 BST
    expect(fitsDailyWindow(computeInterval(utc('2026-07-01T07:00:00Z'), 60), window, tz)).toBe(true);
    // 16:30Z == 17:30 BST -> after close
    expect(fitsDailyWindow(computeInterval(utc('2026-07-01T15:30:00Z'), 60), window, tz)).toBe(false);
  });
});

describe('slotStartsOf', () => {
  it('lists every 30-minute slot occupied by the interval', () => {
    const slots = slotStartsOf(computeInterval(utc('2026-12-01T09:00:00Z'), 90)).map((d) => d.toISOString());
    expect(slots).toEqual(['2026-12-01T09:00:00.000Z', '2026-12-01T09:30:00.000Z', '2026-12-01T10:00:00.000Z']);
  });
});
