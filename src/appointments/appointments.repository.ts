import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../infrastructure/database/database.module';
import { AppointmentStatus } from './domain/appointment-status';
import { Interval } from './domain/scheduling';

export interface AppointmentRecord {
  id: string;
  status: AppointmentStatus;
  dealershipId: string;
  customerId: string;
  vehicleId: string;
  serviceId: string;
  technicianId: string;
  serviceBayId: string;
  startAt: Date;
  endAt: Date;
  checkedInAt: Date | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
  noShowAt: Date | null;
  createdAt: Date;
  timezone: string;
}

export interface NewAppointment {
  dealershipId: string;
  customerId: string;
  vehicleId: string;
  serviceId: string;
  technicianId: string;
  serviceBayId: string;
  interval: Interval;
  now: Date;
}

export type InsertRejection =
  | 'VEHICLE_NOT_ASSOCIATED'
  | 'TECHNICIAN_INACTIVE'
  | 'TECHNICIAN_NOT_QUALIFIED'
  | 'SERVICE_INACTIVE'
  | 'SERVICE_BAY_INACTIVE';

export type InsertResult = { id: string } | { rejected: InsertRejection };

export interface BlockingAppointment {
  technicianId: string;
  serviceBayId: string;
  start: Date;
  end: Date;
}

const ACTIVE = `status IN ('Scheduled', 'Checked-in')`;
const ACTIVE_A = `a.status IN ('Scheduled', 'Checked-in')`;
const OVERLAPS = `tstzrange(start_at, end_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')`;

const SELECT_APPOINTMENT = `
  SELECT a.id, a.status, a.dealership_id AS "dealershipId", a.customer_id AS "customerId",
         a.vehicle_id AS "vehicleId", a.service_id AS "serviceId", a.technician_id AS "technicianId",
         a.service_bay_id AS "serviceBayId", a.start_at AS "startAt", a.end_at AS "endAt",
         a.checked_in_at AS "checkedInAt", a.completed_at AS "completedAt", a.cancelled_at AS "cancelledAt",
         a.no_show_at AS "noShowAt", a.created_at AS "createdAt", d.timezone
    FROM appointments a JOIN dealerships d ON d.id = a.dealership_id`;

/** The only writer of the appointments table. */
@Injectable()
export class AppointmentsRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async findById(id: string): Promise<AppointmentRecord | undefined> {
    const { rows } = await this.pool.query(`${SELECT_APPOINTMENT} WHERE a.id = $1`, [id]);
    return rows[0];
  }

  async findConflicts(technicianId: string, vehicleId: string, interval: Interval) {
    const { rows } = await this.pool.query(
      `SELECT
         EXISTS (SELECT 1 FROM appointments WHERE technician_id = $1 AND ${ACTIVE} AND ${OVERLAPS}) AS "technicianBusy",
         EXISTS (SELECT 1 FROM appointments WHERE vehicle_id = $4 AND ${ACTIVE} AND ${OVERLAPS}) AS "vehicleBusy"`,
      [technicianId, interval.start, interval.end, vehicleId],
    );
    return rows[0] as { technicianBusy: boolean; vehicleBusy: boolean };
  }

  /**
   * BR-010a inputs per technician: busy during the interval, and minutes of active appointments starting within
   * the dealership-local day (appointments never cross midnight, so start-in-day is enough).
   */
  async technicianWorkload(
    technicianIds: string[],
    interval: Interval,
    day: Interval,
  ): Promise<{ id: string; busy: boolean; bookedMinutes: number }[]> {
    const { rows } = await this.pool.query(
      `SELECT t.id,
              EXISTS (SELECT 1 FROM appointments a WHERE a.technician_id = t.id AND ${ACTIVE_A}
                         AND tstzrange(a.start_at, a.end_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')) AS busy,
              COALESCE((SELECT sum(extract(epoch FROM a.end_at - a.start_at)) / 60 FROM appointments a
                         WHERE a.technician_id = t.id AND ${ACTIVE_A} AND a.start_at >= $4 AND a.start_at < $5), 0)::int
                AS "bookedMinutes"
         FROM unnest($1::uuid[]) AS t(id)`,
      [technicianIds, interval.start, interval.end, day.start, day.end],
    );
    return rows;
  }

  async findFreeBayIds(dealershipId: string, interval: Interval): Promise<string[]> {
    const { rows } = await this.pool.query(
      `SELECT b.id FROM service_bays b
        WHERE b.dealership_id = $1 AND b.is_active
          AND NOT EXISTS (SELECT 1 FROM appointments WHERE service_bay_id = b.id AND ${ACTIVE} AND ${OVERLAPS})
        ORDER BY b.code`,
      [dealershipId, interval.start, interval.end],
    );
    return rows.map((r) => r.id);
  }

  async findBlocking(dealershipId: string, range: Interval): Promise<BlockingAppointment[]> {
    const { rows } = await this.pool.query(
      `SELECT technician_id AS "technicianId", service_bay_id AS "serviceBayId", start_at AS start, end_at AS end
         FROM appointments WHERE dealership_id = $1 AND ${ACTIVE} AND ${OVERLAPS}`,
      [dealershipId, range.start, range.end],
    );
    return rows;
  }

  /**
   * Inserts the appointment only if it is still eligible, checked in the same statement (DEC-016):
   * customer-vehicle association (BR-003), active technician holding the service's skill (BR-004, BR-005),
   * active service and active bay. The technician, service, bay and skill rows are read FOR SHARE, so a
   * concurrent deactivation waits for this insert (or vice versa) instead of slipping in between.
   * Composite FKs and exclusion constraints remain the final guard against cross-dealership and overlap.
   *
   * Concurrent inserts that conflict on different exclusion constraints (e.g. A vs B on the bay, B vs A on
   * the technician) can deadlock inside PostgreSQL. Taking transaction-scoped advisory locks on the
   * technician, bay and vehicle in a global sorted order serialises inserts that share a resource and makes
   * such deadlocks impossible (DEC-013).
   */
  async insertIfEligible(a: NewAppointment): Promise<InsertResult> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const lockKeys = [`technician:${a.technicianId}`, `bay:${a.serviceBayId}`, `vehicle:${a.vehicleId}`].sort();
      for (const key of lockKeys) {
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [key]);
      }
      const { rows } = await client.query(INSERT_IF_ELIGIBLE, [
        a.dealershipId,
        a.customerId,
        a.vehicleId,
        a.serviceId,
        a.technicianId,
        a.serviceBayId,
        a.interval.start,
        a.interval.end,
        a.now,
      ]);
      await client.query('COMMIT');
      const r = rows[0] as EligibilityRow;
      if (r.id) return { id: r.id };
      return { rejected: firstRejection(r) };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  /** Conditional transitions: a lost race updates zero rows instead of corrupting state (DEC-010). */
  async checkIn(id: string, now: Date): Promise<boolean> {
    return this.update(
      `UPDATE appointments SET status = 'Checked-in', checked_in_at = $2, updated_at = $2
        WHERE id = $1 AND status = 'Scheduled'
          AND $2 >= start_at - interval '60 minutes' AND $2 < start_at + interval '30 minutes'`,
      id,
      now,
    );
  }

  async complete(id: string, now: Date): Promise<boolean> {
    return this.update(
      `UPDATE appointments SET status = 'Completed', completed_at = $2, updated_at = $2
        WHERE id = $1 AND status = 'Checked-in'`,
      id,
      now,
    );
  }

  async cancel(id: string, now: Date): Promise<boolean> {
    return this.update(
      `UPDATE appointments SET status = 'Cancelled', cancelled_at = $2, updated_at = $2
        WHERE id = $1 AND status = 'Scheduled'`,
      id,
      now,
    );
  }

  /** Idempotent; safe to run concurrently on several instances (FR-009). */
  async markNoShows(now: Date): Promise<number> {
    const { rowCount } = await this.pool.query(
      `UPDATE appointments SET status = 'No-show', no_show_at = $1, updated_at = $1
        WHERE status = 'Scheduled' AND start_at <= $1::timestamptz - interval '30 minutes'`,
      [now],
    );
    return rowCount ?? 0;
  }

  async historyForVehicle(vehicleId: string, dealershipId?: string): Promise<AppointmentRecord[]> {
    const { rows } = await this.pool.query(
      `${SELECT_APPOINTMENT} WHERE a.vehicle_id = $1 AND ($2::uuid IS NULL OR a.dealership_id = $2)
        ORDER BY a.start_at DESC`,
      [vehicleId, dealershipId ?? null],
    );
    return rows;
  }

  private async update(sql: string, id: string, now: Date): Promise<boolean> {
    const { rowCount } = await this.pool.query(sql, [id, now]);
    return rowCount === 1;
  }
}

interface EligibilityRow {
  id: string | null;
  associated: boolean;
  serviceActive: boolean;
  technicianActive: boolean;
  qualified: boolean;
  bayActive: boolean;
}

/** The most fundamental failed check wins, so the caller can map it to one business error. */
function firstRejection(r: EligibilityRow): InsertRejection {
  if (!r.associated) return 'VEHICLE_NOT_ASSOCIATED';
  if (!r.serviceActive) return 'SERVICE_INACTIVE';
  if (!r.technicianActive) return 'TECHNICIAN_INACTIVE';
  if (!r.qualified) return 'TECHNICIAN_NOT_QUALIFIED';
  return 'SERVICE_BAY_INACTIVE';
}

const INSERT_IF_ELIGIBLE = `
  WITH service AS (
         SELECT id, skill_id FROM services
          WHERE id = $4::uuid AND dealership_id = $1::uuid AND is_active FOR SHARE),
       technician AS (
         SELECT id FROM technicians
          WHERE id = $5::uuid AND dealership_id = $1::uuid AND is_active FOR SHARE),
       skill AS (
         SELECT ts.technician_id FROM technician_skills ts JOIN service s ON s.skill_id = ts.skill_id
          WHERE ts.technician_id = $5::uuid FOR SHARE OF ts),
       bay AS (
         SELECT id FROM service_bays
          WHERE id = $6::uuid AND dealership_id = $1::uuid AND is_active FOR SHARE),
       checks AS (
         SELECT EXISTS (SELECT 1 FROM customer_vehicles WHERE customer_id = $2::uuid AND vehicle_id = $3::uuid) AS associated,
                EXISTS (SELECT 1 FROM service) AS "serviceActive",
                EXISTS (SELECT 1 FROM technician) AS "technicianActive",
                EXISTS (SELECT 1 FROM skill) AS qualified,
                EXISTS (SELECT 1 FROM bay) AS "bayActive"),
       inserted AS (
         INSERT INTO appointments
                (dealership_id, customer_id, vehicle_id, service_id, technician_id, service_bay_id, start_at, end_at,
                 status, created_at, updated_at)
         SELECT $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7::timestamptz, $8::timestamptz,
                'Scheduled', $9::timestamptz, $9::timestamptz
           FROM checks
          WHERE associated AND "serviceActive" AND "technicianActive" AND qualified AND "bayActive"
         RETURNING id)
  SELECT (SELECT id FROM inserted) AS id, checks.* FROM checks`;
