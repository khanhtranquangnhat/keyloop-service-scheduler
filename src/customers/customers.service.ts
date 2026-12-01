import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../infrastructure/database/database.module';

export interface Vehicle {
  id: string;
  vin: string | null;
  make: string;
  model: string;
  modelYear: number;
  variant: string | null;
  engine: string | null;
}

export interface RegisterVehicleCommand {
  vin?: string;
  make: string;
  model: string;
  modelYear: number;
  variant?: string;
  engine?: string;
}

const VEHICLE_COLUMNS = `v.id, v.vin, v.make, v.model, v.model_year AS "modelYear", v.variant, v.engine`;

@Injectable()
export class CustomersService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async listVehicles(customerId: string): Promise<Vehicle[]> {
    const { rows } = await this.pool.query(
      `SELECT ${VEHICLE_COLUMNS} FROM vehicles v
         JOIN customer_vehicles cv ON cv.vehicle_id = v.id
        WHERE cv.customer_id = $1 ORDER BY v.make, v.model`,
      [customerId],
    );
    return rows;
  }

  async isAssociated(customerId: string, vehicleId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      'SELECT 1 FROM customer_vehicles WHERE customer_id = $1 AND vehicle_id = $2',
      [customerId, vehicleId],
    );
    return rowCount === 1;
  }

  /**
   * Registers a vehicle for the customer. A vehicle with a known VIN is linked rather than duplicated,
   * so its service history stays in one place (DEC-001).
   */
  async registerVehicle(customerId: string, cmd: RegisterVehicleCommand): Promise<Vehicle> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      let vehicleId: string | undefined;
      if (cmd.vin) {
        const existing = await client.query('SELECT id FROM vehicles WHERE vin = $1', [cmd.vin]);
        vehicleId = existing.rows[0]?.id;
      }
      if (!vehicleId) {
        const inserted = await client.query(
          `INSERT INTO vehicles (vin, make, model, model_year, variant, engine) VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (vin) WHERE vin IS NOT NULL DO UPDATE SET vin = EXCLUDED.vin
           RETURNING id`,
          [cmd.vin ?? null, cmd.make, cmd.model, cmd.modelYear, cmd.variant ?? null, cmd.engine ?? null],
        );
        vehicleId = inserted.rows[0].id;
      }
      await client.query(
        'INSERT INTO customer_vehicles (customer_id, vehicle_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [customerId, vehicleId],
      );
      const { rows } = await client.query(`SELECT ${VEHICLE_COLUMNS} FROM vehicles v WHERE v.id = $1`, [vehicleId]);
      await client.query('COMMIT');
      return rows[0];
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
