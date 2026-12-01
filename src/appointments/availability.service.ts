import { Injectable } from '@nestjs/common';
import { DateTime } from 'luxon';
import { Clock } from '../common/clock';
import { DealershipsService } from '../dealerships/dealerships.service';
import { AppointmentsRepository } from './appointments.repository';
import { computeAvailableSlots } from './domain/availability';

export interface AvailabilityQuery {
  dealershipId: string;
  serviceId: string;
  date: string;
  technicianId?: string;
}

/** Indicative availability (FR-006). Booking revalidates every rule. */
@Injectable()
export class AvailabilityService {
  constructor(
    private readonly dealerships: DealershipsService,
    private readonly appointments: AppointmentsRepository,
    private readonly clock: Clock,
  ) {}

  async search(q: AvailabilityQuery) {
    const dealership = await this.dealerships.getDealership(q.dealershipId);
    const service = await this.dealerships.getOfferedService(dealership.id, q.serviceId);

    const day = DateTime.fromISO(q.date, { zone: dealership.timezone }).startOf('day');
    const weekday = day.weekday;
    const dayRange = { start: day.toJSDate(), end: day.plus({ days: 1 }).toJSDate() };

    const [operatingWindow, technicians, bayIds, blocking] = await Promise.all([
      this.dealerships.getOperatingWindow(dealership.id, weekday),
      this.dealerships.listQualifiedTechniciansForDay(dealership.id, service.skillId, weekday, q.technicianId),
      this.dealerships.listActiveBayIds(dealership.id),
      this.appointments.findBlocking(dealership.id, dayRange),
    ]);

    const slots = computeAvailableSlots({
      date: q.date,
      timezone: dealership.timezone,
      durationMinutes: service.durationMinutes,
      operatingWindow,
      technicians: technicians.map((t) => ({
        ...t,
        busy: blocking.filter((b) => b.technicianId === t.id),
      })),
      bays: bayIds.map((id) => ({ id, busy: blocking.filter((b) => b.serviceBayId === id) })),
      now: this.clock.now(),
    });

    return {
      dealershipId: dealership.id,
      serviceId: service.id,
      date: q.date,
      timezone: dealership.timezone,
      durationMinutes: service.durationMinutes,
      slots: slots.map((s) => ({
        startAt: s.start.toISOString(),
        endAt: s.end.toISOString(),
        localStart: s.localStart,
        technicians: s.technicians,
        availableBayCount: s.availableBayCount,
      })),
    };
  }
}
