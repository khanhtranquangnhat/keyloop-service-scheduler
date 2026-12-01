import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { DailyWindow } from '../appointments/domain/scheduling';
import { DomainError } from '../common/domain-error';
import { PG_POOL } from '../infrastructure/database/database.module';

export interface Dealership {
  id: string;
  name: string;
  address: string;
  phone: string | null;
  email: string | null;
  timezone: string;
}

export interface OfferedService {
  id: string;
  dealershipId: string;
  skillId: string;
  name: string;
  description: string | null;
  durationMinutes: number;
}

export interface Technician {
  id: string;
  dealershipId: string;
  fullName: string;
  skillIds: string[];
}

export interface TechnicianWithWindow {
  id: string;
  fullName: string;
  window?: DailyWindow;
}

/** Read model of dealership resources. Other modules depend on this service, never on its tables. */
@Injectable()
export class DealershipsService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async listDealerships(): Promise<Dealership[]> {
    const { rows } = await this.pool.query('SELECT id, name, address, phone, email, timezone FROM dealerships ORDER BY name');
    return rows;
  }

  async getDealership(id: string): Promise<Dealership> {
    const { rows } = await this.pool.query(
      'SELECT id, name, address, phone, email, timezone FROM dealerships WHERE id = $1',
      [id],
    );
    if (!rows[0]) throw new DomainError('DEALERSHIP_NOT_FOUND', 'Dealership not found', { dealershipId: id });
    return rows[0];
  }

  async getOperatingWindow(dealershipId: string, weekday: number): Promise<DailyWindow | undefined> {
    const { rows } = await this.pool.query(
      `SELECT open_time AS start, close_time AS end FROM dealership_operating_hours
        WHERE dealership_id = $1 AND day_of_week = $2`,
      [dealershipId, weekday],
    );
    return rows[0];
  }

  async listActiveServices(dealershipId: string): Promise<OfferedService[]> {
    const { rows } = await this.pool.query(
      `${SERVICE_SELECT} WHERE dealership_id = $1 AND is_active ORDER BY name`,
      [dealershipId],
    );
    return rows;
  }

  /** The service must exist, be active, and belong to the dealership (FR-006, FR-007). */
  async getOfferedService(dealershipId: string, serviceId: string): Promise<OfferedService> {
    const { rows } = await this.pool.query(`${SERVICE_SELECT} WHERE id = $1 AND dealership_id = $2 AND is_active`, [
      serviceId,
      dealershipId,
    ]);
    if (!rows[0]) {
      throw new DomainError('SERVICE_NOT_OFFERED', 'The service is not offered by this dealership', { serviceId });
    }
    return rows[0];
  }

  async listActiveTechnicians(dealershipId: string, skillId?: string): Promise<Technician[]> {
    const { rows } = await this.pool.query(
      `${TECHNICIAN_SELECT}
        WHERE t.dealership_id = $1 AND t.is_active
          AND ($2::uuid IS NULL OR EXISTS (
            SELECT 1 FROM technician_skills s WHERE s.technician_id = t.id AND s.skill_id = $2))
        GROUP BY t.id ORDER BY t.full_name`,
      [dealershipId, skillId ?? null],
    );
    return rows;
  }

  /** The technician must exist, be active, and belong to the dealership (BR-010). */
  async getActiveTechnician(dealershipId: string, technicianId: string): Promise<Technician> {
    const { rows } = await this.pool.query(
      `${TECHNICIAN_SELECT} WHERE t.id = $1 AND t.dealership_id = $2 AND t.is_active GROUP BY t.id`,
      [technicianId, dealershipId],
    );
    if (!rows[0]) {
      throw new DomainError('TECHNICIAN_NOT_IN_DEALERSHIP', 'The technician does not work at this dealership', {
        technicianId,
      });
    }
    return rows[0];
  }

  async getTechnicianWindow(technicianId: string, weekday: number): Promise<DailyWindow | undefined> {
    const { rows } = await this.pool.query(
      `SELECT start_time AS start, end_time AS end FROM technician_working_hours
        WHERE technician_id = $1 AND day_of_week = $2`,
      [technicianId, weekday],
    );
    return rows[0];
  }

  /** Active technicians with the skill, and their working window for the weekday (undefined = not working). */
  async listQualifiedTechniciansForDay(
    dealershipId: string,
    skillId: string,
    weekday: number,
    technicianId?: string,
  ): Promise<TechnicianWithWindow[]> {
    const { rows } = await this.pool.query(
      `SELECT t.id, t.full_name AS "fullName", h.start_time AS start, h.end_time AS end
         FROM technicians t
         JOIN technician_skills s ON s.technician_id = t.id AND s.skill_id = $2
         LEFT JOIN technician_working_hours h ON h.technician_id = t.id AND h.day_of_week = $3
        WHERE t.dealership_id = $1 AND t.is_active AND ($4::uuid IS NULL OR t.id = $4)
        ORDER BY t.full_name`,
      [dealershipId, skillId, weekday, technicianId ?? null],
    );
    return rows.map((r) => ({
      id: r.id,
      fullName: r.fullName,
      window: r.start ? { start: r.start, end: r.end } : undefined,
    }));
  }

  async listActiveBayIds(dealershipId: string): Promise<string[]> {
    const { rows } = await this.pool.query(
      'SELECT id FROM service_bays WHERE dealership_id = $1 AND is_active ORDER BY code',
      [dealershipId],
    );
    return rows.map((r) => r.id);
  }
}

const SERVICE_SELECT = `SELECT id, dealership_id AS "dealershipId", skill_id AS "skillId", name, description,
  duration_minutes AS "durationMinutes" FROM services`;

const TECHNICIAN_SELECT = `SELECT t.id, t.dealership_id AS "dealershipId", t.full_name AS "fullName",
  COALESCE(array_agg(ts.skill_id) FILTER (WHERE ts.skill_id IS NOT NULL), '{}') AS "skillIds"
  FROM technicians t LEFT JOIN technician_skills ts ON ts.technician_id = t.id`;
