import { AppointmentStatus, assertTransition, canTransition, checkInDecision, isNoShowDue } from './appointment-status';

const { Scheduled, CheckedIn, Completed, Cancelled, NoShow } = AppointmentStatus;

describe('status lifecycle (BR-013)', () => {
  it.each([
    [Scheduled, CheckedIn],
    [Scheduled, Cancelled],
    [Scheduled, NoShow],
    [CheckedIn, Completed],
  ])('allows %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  it.each([
    [Scheduled, Completed],
    [CheckedIn, Cancelled],
    [CheckedIn, NoShow],
    [Completed, Scheduled],
    [Completed, Cancelled],
    [Cancelled, Scheduled],
    [Cancelled, CheckedIn],
    [NoShow, CheckedIn],
    [NoShow, Scheduled],
  ])('rejects %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });

  it('assertTransition throws INVALID_STATUS_TRANSITION for a disallowed transition', () => {
    expect(() => assertTransition(Completed, Cancelled)).toThrow(
      expect.objectContaining({ code: 'INVALID_STATUS_TRANSITION' }),
    );
  });
});

describe('check-in window (BR-013a)', () => {
  const start = new Date('2026-12-01T09:00:00Z');
  const at = (iso: string) => new Date(iso);

  it('rejects check-in more than 60 minutes before start', () => {
    expect(checkInDecision(at('2026-12-01T07:59:59Z'), start)).toBe('too-early');
  });

  it('accepts from exactly 60 minutes before start', () => {
    expect(checkInDecision(at('2026-12-01T08:00:00Z'), start)).toBe('allowed');
  });

  it('accepts up to just before start + 30 minutes', () => {
    expect(checkInDecision(at('2026-12-01T09:29:59Z'), start)).toBe('allowed');
  });

  it('rejects at exactly start + 30 minutes even if the no-show job has not run', () => {
    expect(checkInDecision(at('2026-12-01T09:30:00Z'), start)).toBe('closed');
    expect(checkInDecision(at('2026-12-01T09:35:00Z'), start)).toBe('closed');
  });
});

describe('no-show due (FR-009)', () => {
  const start = new Date('2026-12-01T09:00:00Z');
  it('is not due before the 30 minute grace period ends', () => {
    expect(isNoShowDue(new Date('2026-12-01T09:29:59Z'), start)).toBe(false);
  });
  it('is due at and after start + 30 minutes', () => {
    expect(isNoShowDue(new Date('2026-12-01T09:30:00Z'), start)).toBe(true);
  });
});
