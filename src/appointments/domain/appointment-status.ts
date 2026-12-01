import { DomainError } from '../../common/domain-error';

export const AppointmentStatus = {
  Scheduled: 'Scheduled',
  CheckedIn: 'Checked-in',
  Completed: 'Completed',
  Cancelled: 'Cancelled',
  NoShow: 'No-show',
} as const;

export type AppointmentStatus = (typeof AppointmentStatus)[keyof typeof AppointmentStatus];

/** Statuses that occupy Technician, Service Bay and Vehicle (BR-012, BR-014). */
export const BLOCKING_STATUSES: readonly AppointmentStatus[] = [AppointmentStatus.Scheduled, AppointmentStatus.CheckedIn];

const ALLOWED: Record<AppointmentStatus, readonly AppointmentStatus[]> = {
  [AppointmentStatus.Scheduled]: [AppointmentStatus.CheckedIn, AppointmentStatus.Cancelled, AppointmentStatus.NoShow],
  [AppointmentStatus.CheckedIn]: [AppointmentStatus.Completed],
  [AppointmentStatus.Completed]: [],
  [AppointmentStatus.Cancelled]: [],
  [AppointmentStatus.NoShow]: [],
};

export function canTransition(from: AppointmentStatus, to: AppointmentStatus): boolean {
  return ALLOWED[from].includes(to);
}

export function assertTransition(from: AppointmentStatus, to: AppointmentStatus): void {
  if (!canTransition(from, to)) {
    throw new DomainError('INVALID_STATUS_TRANSITION', `Cannot change appointment status from ${from} to ${to}`, {
      from,
      to,
    });
  }
}

export const CHECK_IN_EARLIEST_MINUTES_BEFORE_START = 60;
export const NO_SHOW_GRACE_MINUTES = 30;

const MINUTE_MS = 60_000;

/** BR-013a: [start - 60 min, start + 30 min). */
export function checkInDecision(now: Date, start: Date): 'allowed' | 'too-early' | 'closed' {
  const t = now.getTime();
  if (t < start.getTime() - CHECK_IN_EARLIEST_MINUTES_BEFORE_START * MINUTE_MS) return 'too-early';
  if (t >= start.getTime() + NO_SHOW_GRACE_MINUTES * MINUTE_MS) return 'closed';
  return 'allowed';
}

export function isNoShowDue(now: Date, start: Date): boolean {
  return now.getTime() >= start.getTime() + NO_SHOW_GRACE_MINUTES * MINUTE_MS;
}
