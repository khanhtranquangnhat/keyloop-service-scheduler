import { computeAvailableSlots, AvailabilityInput } from './availability';

const utc = (iso: string) => new Date(iso);
const iv = (s: string, e: string) => ({ start: utc(s), end: utc(e) });

function baseInput(overrides: Partial<AvailabilityInput> = {}): AvailabilityInput {
  return {
    date: '2026-12-01',
    timezone: 'Europe/London',
    durationMinutes: 60,
    operatingWindow: { start: '09:00', end: '12:00' },
    technicians: [{ id: 't1', fullName: 'Tech One', window: { start: '09:00', end: '12:00' }, busy: [] }],
    bays: [{ id: 'b1', busy: [] }],
    now: utc('2026-11-30T00:00:00Z'),
    ...overrides,
  };
}

const starts = (input: AvailabilityInput) => computeAvailableSlots(input).map((s) => s.localStart);

describe('computeAvailableSlots', () => {
  it('generates 30-minute starts where the whole service fits the operating window', () => {
    expect(starts(baseInput())).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00']);
  });

  it('returns nothing when the dealership is closed that day', () => {
    expect(starts(baseInput({ operatingWindow: undefined }))).toEqual([]);
  });

  it('respects the technician working window', () => {
    const input = baseInput({
      technicians: [{ id: 't1', fullName: 'Tech One', window: { start: '10:00', end: '11:30' }, busy: [] }],
    });
    expect(starts(input)).toEqual(['10:00', '10:30']);
  });

  it('excludes slots overlapping a technician appointment, allowing back-to-back', () => {
    const input = baseInput({
      technicians: [
        {
          id: 't1',
          fullName: 'Tech One',
          window: { start: '09:00', end: '12:00' },
          busy: [iv('2026-12-01T10:00:00Z', '2026-12-01T11:00:00Z')],
        },
      ],
    });
    expect(starts(input)).toEqual(['09:00', '11:00']);
  });

  it('excludes slots when no service bay is free for the whole interval', () => {
    const input = baseInput({ bays: [{ id: 'b1', busy: [iv('2026-12-01T09:30:00Z', '2026-12-01T10:00:00Z')] }] });
    expect(starts(input)).toEqual(['10:00', '10:30', '11:00']);
  });

  it('reports available bay count and the free technicians per slot', () => {
    const input = baseInput({
      technicians: [
        { id: 't1', fullName: 'Tech One', window: { start: '09:00', end: '12:00' }, busy: [] },
        {
          id: 't2',
          fullName: 'Tech Two',
          window: { start: '09:00', end: '12:00' },
          busy: [iv('2026-12-01T09:00:00Z', '2026-12-01T10:00:00Z')],
        },
      ],
      bays: [{ id: 'b1', busy: [] }, { id: 'b2', busy: [iv('2026-12-01T09:00:00Z', '2026-12-01T09:30:00Z')] }],
    });
    const [first] = computeAvailableSlots(input);
    expect(first.localStart).toBe('09:00');
    expect(first.technicians.map((t) => t.id)).toEqual(['t1']);
    expect(first.availableBayCount).toBe(1);
    expect(first.start.toISOString()).toBe('2026-12-01T09:00:00.000Z');
    expect(first.end.toISOString()).toBe('2026-12-01T10:00:00.000Z');
  });

  it('applies the minimum one-hour lead time', () => {
    expect(starts(baseInput({ now: utc('2026-12-01T08:30:00Z') }))).toEqual(['09:30', '10:00', '10:30', '11:00']);
  });

  it('returns nothing when no technician is qualified/available', () => {
    expect(starts(baseInput({ technicians: [] }))).toEqual([]);
  });

  it('skips local times that do not exist on a DST spring-forward day', () => {
    // Europe/London 2026-03-29: 01:00 -> 02:00, so 01:00 and 01:30 local do not exist
    const input = baseInput({
      date: '2026-03-29',
      operatingWindow: { start: '00:00', end: '03:00' },
      durationMinutes: 30,
      technicians: [{ id: 't1', fullName: 'Tech One', window: { start: '00:00', end: '03:00' }, busy: [] }],
      now: utc('2026-03-01T00:00:00Z'),
    });
    expect(starts(input)).toEqual(['00:00', '00:30', '02:00', '02:30']);
  });
});
