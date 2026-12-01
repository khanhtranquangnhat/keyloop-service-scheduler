import { Injectable } from '@nestjs/common';
import { collectDefaultMetrics, Counter, Histogram, Registry } from 'prom-client';

export type BookingOutcome = 'created' | 'rejected_validation' | 'rejected_conflict' | 'error';

@Injectable()
export class MetricsService {
  readonly registry = new Registry();

  readonly bookingAttempts = new Counter({
    name: 'booking_attempts_total',
    help: 'Booking attempts by outcome',
    labelNames: ['outcome', 'code'] as const,
    registers: [this.registry],
  });

  readonly bookingDuration = new Histogram({
    name: 'booking_duration_seconds',
    help: 'End-to-end booking latency',
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
    registers: [this.registry],
  });

  readonly slotLockContention = new Counter({
    name: 'slot_lock_contention_total',
    help: 'Slot lock acquisitions rejected because another request holds the slot',
    labelNames: ['resource'] as const,
    registers: [this.registry],
  });

  readonly slotLockErrors = new Counter({
    name: 'slot_lock_errors_total',
    help: 'Redis errors in the slot lock layer (booking continued fail-open)',
    registers: [this.registry],
  });

  readonly statusTransitions = new Counter({
    name: 'appointment_status_transitions_total',
    help: 'Appointment status transitions',
    labelNames: ['to'] as const,
    registers: [this.registry],
  });

  readonly noShowMarked = new Counter({
    name: 'no_show_marked_total',
    help: 'Appointments marked No-show by the background job',
    registers: [this.registry],
  });

  constructor() {
    collectDefaultMetrics({ register: this.registry });
  }
}
