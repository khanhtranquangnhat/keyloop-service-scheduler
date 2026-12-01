import { Injectable, Logger } from '@nestjs/common';
import { Clock } from '../common/clock';
import { DomainError } from '../common/domain-error';
import { CustomersService } from '../customers/customers.service';
import { DealershipsService } from '../dealerships/dealerships.service';
import { PG_EXCLUSION_VIOLATION, PgError } from '../infrastructure/database/database.module';
import { BookingOutcome, MetricsService } from '../infrastructure/metrics/metrics.service';
import { SlotLockService } from '../infrastructure/redis/slot-lock.service';
import { AppointmentView, toAppointmentView } from './appointment.view';
import { AppointmentsRepository, InsertResult, NewAppointment } from './appointments.repository';
import {
  computeInterval,
  fitsDailyWindow,
  Interval,
  isOnLocalGrid,
  localDateAndWeekday,
  localDayRange,
  meetsLeadTime,
} from './domain/scheduling';
import { orderTechniciansForAssignment } from './domain/technician-assignment';

export interface BookAppointmentCommand {
  customerId: string;
  dealershipId: string;
  vehicleId: string;
  serviceId: string;
  /** Optional: when omitted, a technician is assigned automatically (BR-010a). */
  technicianId?: string;
  startAt: Date;
}

/**
 * Booking orchestration (FR-007, docs/system-design.md §6.2):
 * validate everything again -> for each candidate technician (the selected one, or BR-010a order):
 * technician slot lock -> pick a free bay (bay lock) -> single atomic INSERT.
 */
@Injectable()
export class BookingService {
  private readonly logger = new Logger(BookingService.name);

  constructor(
    private readonly dealerships: DealershipsService,
    private readonly customers: CustomersService,
    private readonly appointments: AppointmentsRepository,
    private readonly locks: SlotLockService,
    private readonly clock: Clock,
    private readonly metrics: MetricsService,
  ) {}

  async book(cmd: BookAppointmentCommand): Promise<AppointmentView> {
    const stopTimer = this.metrics.bookingDuration.startTimer();
    try {
      const view = await this.doBook(cmd);
      this.record('created', 'NONE');
      this.logger.log(
        {
          appointmentId: view.id,
          technicianId: view.technicianId,
          serviceBayId: view.serviceBayId,
          assignment: cmd.technicianId ? 'selected' : 'automatic',
        },
        'Booking created',
      );
      return view;
    } catch (err) {
      if (err instanceof DomainError) {
        this.record(err.httpStatus === 409 ? 'rejected_conflict' : 'rejected_validation', err.code);
        this.logger.log({ code: err.code, technicianId: cmd.technicianId, startAt: cmd.startAt }, 'Booking rejected');
      } else {
        this.record('error', 'INTERNAL_ERROR');
      }
      throw err;
    } finally {
      stopTimer();
    }
  }

  private async doBook(cmd: BookAppointmentCommand): Promise<AppointmentView> {
    const dealership = await this.dealerships.getDealership(cmd.dealershipId);
    const service = await this.dealerships.getOfferedService(dealership.id, cmd.serviceId);
    const selected = cmd.technicianId
      ? await this.dealerships.getActiveTechnician(dealership.id, cmd.technicianId)
      : undefined;
    if (selected && !selected.skillIds.includes(service.skillId)) {
      throw new DomainError('TECHNICIAN_NOT_QUALIFIED', 'The technician lacks the skill required by the service', {
        technicianId: selected.id,
      });
    }
    if (!(await this.customers.isAssociated(cmd.customerId, cmd.vehicleId))) {
      throw new DomainError('VEHICLE_NOT_ASSOCIATED', 'The vehicle is not associated with this customer');
    }

    const tz = dealership.timezone;
    const interval = computeInterval(cmd.startAt, service.durationMinutes);
    if (!isOnLocalGrid(interval.start, tz)) {
      throw new DomainError('START_TIME_NOT_ON_GRID', 'Start time must be on a 30-minute boundary in dealership time');
    }
    if (!meetsLeadTime(interval.start, this.clock.now())) {
      throw new DomainError('LEAD_TIME_NOT_MET', 'Appointments must be booked at least one hour in advance');
    }
    const { weekday } = localDateAndWeekday(interval.start, tz);
    if (!fitsDailyWindow(interval, await this.dealerships.getOperatingWindow(dealership.id, weekday), tz)) {
      throw new DomainError('OUTSIDE_OPERATING_HOURS', 'The appointment does not fit the dealership operating hours');
    }
    if (selected && !fitsDailyWindow(interval, await this.dealerships.getTechnicianWindow(selected.id, weekday), tz)) {
      throw new DomainError('OUTSIDE_WORKING_HOURS', "The appointment does not fit the technician's working hours");
    }

    const candidates = selected
      ? [selected.id]
      : await this.automaticCandidates(dealership.id, service.skillId, weekday, interval, tz);
    const base = {
      dealershipId: dealership.id,
      customerId: cmd.customerId,
      vehicleId: cmd.vehicleId,
      serviceId: service.id,
      interval,
      now: this.clock.now(),
    };

    for (const technicianId of candidates) {
      const id = await this.tryTechnician({ ...base, technicianId }, !selected);
      if (id) return toAppointmentView((await this.appointments.findById(id))!);
    }
    if (selected) throw technicianUnavailable();
    throw new DomainError('NO_TECHNICIAN_AVAILABLE', 'No qualified technician is available for the whole appointment');
  }

  /**
   * BR-010a: active technicians with the service's skill whose working hours cover the interval and who are free,
   * least booked minutes on that local day first, ties shuffled. This read is indicative: every candidate is
   * re-checked under locks, and the INSERT re-checks eligibility (DEC-016).
   */
  private async automaticCandidates(
    dealershipId: string,
    skillId: string,
    weekday: number,
    interval: Interval,
    tz: string,
  ): Promise<string[]> {
    const qualified = (await this.dealerships.listQualifiedTechniciansForDay(dealershipId, skillId, weekday)).filter((t) =>
      fitsDailyWindow(interval, t.window, tz),
    );
    if (qualified.length === 0) return [];
    const workload = await this.appointments.technicianWorkload(
      qualified.map((t) => t.id),
      interval,
      localDayRange(interval.start, tz),
    );
    return orderTechniciansForAssignment(
      workload.filter((w) => !w.busy),
      Math.random,
    ).map((w) => w.id);
  }

  /**
   * Books with one technician: technician slot lock -> conflict re-check -> free bays (bay lock) -> INSERT.
   * Returns the new id, or undefined when this technician turned out to be taken (or, for automatic assignment,
   * no longer eligible) so the caller can try the next candidate. Bay exhaustion and vehicle conflicts are final.
   */
  private async tryTechnician(appointment: Omit<NewAppointment, 'serviceBayId'>, automatic: boolean): Promise<string | undefined> {
    const technicianLease = await this.locks.acquire('technician', appointment.technicianId, appointment.interval);
    if (!technicianLease) return undefined;
    try {
      const conflicts = await this.appointments.findConflicts(appointment.technicianId, appointment.vehicleId, appointment.interval);
      if (conflicts.vehicleBusy) throw vehicleAlreadyBooked();
      if (conflicts.technicianBusy) return undefined;

      for (const serviceBayId of await this.appointments.findFreeBayIds(appointment.dealershipId, appointment.interval)) {
        const bayLease = await this.locks.acquire('bay', serviceBayId, appointment.interval);
        if (!bayLease) continue;
        try {
          const outcome = await this.insert({ ...appointment, serviceBayId });
          if (outcome === TECHNICIAN_TAKEN) return undefined;
          if (outcome) return outcome;
        } catch (err) {
          if (automatic && err instanceof DomainError && TECHNICIAN_INELIGIBLE.has(err.code)) return undefined;
          throw err;
        } finally {
          await this.locks.release(bayLease);
        }
      }
      throw new DomainError('NO_SERVICE_BAY_AVAILABLE', 'No service bay is available for the whole appointment');
    } finally {
      await this.locks.release(technicianLease);
    }
  }

  /**
   * Returns the new id; undefined when this bay was taken or deactivated concurrently (caller tries the next bay);
   * TECHNICIAN_TAKEN when the technician was booked concurrently (caller tries the next technician, if any).
   * Other eligibility failures found by the INSERT itself (DEC-016) map to the same errors as the upfront checks.
   */
  private async insert(appointment: NewAppointment): Promise<string | typeof TECHNICIAN_TAKEN | undefined> {
    let result: InsertResult;
    try {
      result = await this.appointments.insertIfEligible(appointment);
    } catch (err) {
      const pg = err as PgError;
      if (pg.code === PG_EXCLUSION_VIOLATION) {
        if (pg.constraint === 'appointments_no_service_bay_overlap') return undefined;
        if (pg.constraint === 'appointments_no_technician_overlap') return TECHNICIAN_TAKEN;
        if (pg.constraint === 'appointments_no_vehicle_overlap') throw vehicleAlreadyBooked();
      }
      throw err;
    }
    if (!('rejected' in result)) return result.id;
    switch (result.rejected) {
      case 'SERVICE_BAY_INACTIVE':
        return undefined;
      case 'VEHICLE_NOT_ASSOCIATED':
        throw new DomainError('VEHICLE_NOT_ASSOCIATED', 'The vehicle is not associated with this customer');
      case 'SERVICE_INACTIVE':
        throw new DomainError('SERVICE_NOT_OFFERED', 'The service is not offered by this dealership', {
          serviceId: appointment.serviceId,
        });
      case 'TECHNICIAN_INACTIVE':
        throw new DomainError('TECHNICIAN_NOT_IN_DEALERSHIP', 'The technician does not work at this dealership', {
          technicianId: appointment.technicianId,
        });
      case 'TECHNICIAN_NOT_QUALIFIED':
        throw new DomainError('TECHNICIAN_NOT_QUALIFIED', 'The technician lacks the skill required by the service', {
          technicianId: appointment.technicianId,
        });
    }
  }

  private record(outcome: BookingOutcome, code: string) {
    this.metrics.bookingAttempts.inc({ outcome, code });
  }
}

const TECHNICIAN_TAKEN = Symbol('technician taken');
/** For automatic assignment these mean "skip this candidate"; for a selected technician they are the answer. */
const TECHNICIAN_INELIGIBLE = new Set(['TECHNICIAN_NOT_IN_DEALERSHIP', 'TECHNICIAN_NOT_QUALIFIED']);

const technicianUnavailable = () =>
  new DomainError('TECHNICIAN_UNAVAILABLE', 'The technician is not available for the whole appointment');
const vehicleAlreadyBooked = () =>
  new DomainError('VEHICLE_ALREADY_BOOKED', 'The vehicle already has an appointment overlapping this time');
