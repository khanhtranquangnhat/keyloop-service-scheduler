import { Injectable, Logger } from '@nestjs/common';
import { Actor } from '../auth/actor';
import { Clock } from '../common/clock';
import { DomainError } from '../common/domain-error';
import { CustomersService } from '../customers/customers.service';
import { MetricsService } from '../infrastructure/metrics/metrics.service';
import { AppointmentView, toAppointmentView } from './appointment.view';
import { AppointmentRecord, AppointmentsRepository } from './appointments.repository';
import { AppointmentStatus, assertTransition, checkInDecision } from './domain/appointment-status';

type Staff = Extract<Actor, { role: 'staff' }>;

/** Status updates, appointment reads and service history (FR-008, FR-009, FR-010, BR-013b). */
@Injectable()
export class AppointmentLifecycleService {
  private readonly logger = new Logger(AppointmentLifecycleService.name);

  constructor(
    private readonly appointments: AppointmentsRepository,
    private readonly customers: CustomersService,
    private readonly clock: Clock,
    private readonly metrics: MetricsService,
  ) {}

  async get(actor: Actor, id: string): Promise<AppointmentView> {
    const appointment = await this.load(id);
    this.assertCanAccess(actor, appointment);
    return toAppointmentView(appointment);
  }

  async checkIn(actor: Staff, id: string): Promise<AppointmentView> {
    const appointment = await this.load(id);
    this.assertSameDealership(actor, appointment);
    assertTransition(appointment.status, AppointmentStatus.CheckedIn);

    const now = this.clock.now();
    const decision = checkInDecision(now, appointment.startAt);
    if (decision === 'too-early') {
      throw new DomainError('CHECK_IN_TOO_EARLY', 'Check-in opens 60 minutes before the start time');
    }
    if (decision === 'closed') {
      throw new DomainError('CHECK_IN_WINDOW_CLOSED', 'Check-in closed 30 minutes after the start time');
    }
    return this.applied(await this.appointments.checkIn(id, now), id, AppointmentStatus.CheckedIn);
  }

  async complete(actor: Staff, id: string): Promise<AppointmentView> {
    const appointment = await this.load(id);
    this.assertSameDealership(actor, appointment);
    assertTransition(appointment.status, AppointmentStatus.Completed);
    return this.applied(await this.appointments.complete(id, this.clock.now()), id, AppointmentStatus.Completed);
  }

  async cancel(actor: Actor, id: string): Promise<AppointmentView> {
    const appointment = await this.load(id);
    this.assertCanAccess(actor, appointment);
    assertTransition(appointment.status, AppointmentStatus.Cancelled);
    return this.applied(await this.appointments.cancel(id, this.clock.now()), id, AppointmentStatus.Cancelled);
  }

  /** FR-009: invoked every 15 minutes by NoShowScheduler. Returns the number of appointments marked. */
  async markNoShows(): Promise<number> {
    const marked = await this.appointments.markNoShows(this.clock.now());
    if (marked > 0) {
      this.metrics.noShowMarked.inc(marked);
      this.metrics.statusTransitions.inc({ to: AppointmentStatus.NoShow }, marked);
    }
    this.logger.log({ marked }, 'No-show sweep completed');
    return marked;
  }

  async serviceHistory(actor: Actor, vehicleId: string): Promise<AppointmentView[]> {
    if (actor.role === 'customer') {
      if (!(await this.customers.isAssociated(actor.customerId, vehicleId))) {
        throw new DomainError('FORBIDDEN', 'Service history is only available for your associated vehicles');
      }
      return (await this.appointments.historyForVehicle(vehicleId)).map(toAppointmentView);
    }
    return (await this.appointments.historyForVehicle(vehicleId, actor.dealershipId)).map(toAppointmentView);
  }

  private async load(id: string): Promise<AppointmentRecord> {
    const appointment = await this.appointments.findById(id);
    if (!appointment) throw new DomainError('APPOINTMENT_NOT_FOUND', 'Appointment not found');
    return appointment;
  }

  /** A zero-row conditional update means another request changed the status first. */
  private async applied(updated: boolean, id: string, to: AppointmentStatus): Promise<AppointmentView> {
    const current = await this.load(id);
    if (!updated) {
      throw new DomainError('INVALID_STATUS_TRANSITION', `Cannot change appointment status from ${current.status} to ${to}`, {
        from: current.status,
        to,
      });
    }
    this.metrics.statusTransitions.inc({ to });
    return toAppointmentView(current);
  }

  private assertCanAccess(actor: Actor, appointment: AppointmentRecord): void {
    if (actor.role === 'customer') {
      if (actor.customerId !== appointment.customerId) {
        throw new DomainError('FORBIDDEN', 'Only the booking customer or dealership staff can access this appointment');
      }
      return;
    }
    this.assertSameDealership(actor, appointment);
  }

  private assertSameDealership(actor: Staff, appointment: AppointmentRecord): void {
    if (actor.dealershipId !== appointment.dealershipId) {
      throw new DomainError('FORBIDDEN', 'Staff can only manage appointments of their own dealership');
    }
  }
}
