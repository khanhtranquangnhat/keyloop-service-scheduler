import { Pool } from 'pg';
import { TestApp } from './test-app';

/** Deterministic ids keep test failures readable. */
export const IDS = {
  dealership: '10000000-0000-4000-8000-000000000001',
  otherDealership: '10000000-0000-4000-8000-000000000002',
  skillOil: '20000000-0000-4000-8000-000000000001',
  skillBrakes: '20000000-0000-4000-8000-000000000002',
  serviceOil: '30000000-0000-4000-8000-000000000001', // 60 min, oil skill
  serviceBrakes: '30000000-0000-4000-8000-000000000002', // 90 min, brakes skill
  serviceOtherDealership: '30000000-0000-4000-8000-000000000003',
  techAlice: '40000000-0000-4000-8000-000000000001', // oil
  techBob: '40000000-0000-4000-8000-000000000002', // oil
  techCarol: '40000000-0000-4000-8000-000000000003', // oil + brakes
  techDave: '40000000-0000-4000-8000-000000000004', // brakes only
  techOtherDealership: '40000000-0000-4000-8000-000000000005',
  bay1: '50000000-0000-4000-8000-000000000001',
  bay2: '50000000-0000-4000-8000-000000000002',
  bayOtherDealership: '50000000-0000-4000-8000-000000000003',
  customerAnna: '60000000-0000-4000-8000-000000000001',
  customerBen: '60000000-0000-4000-8000-000000000002',
  customerCorp: '60000000-0000-4000-8000-000000000003',
  vehicleShared: '70000000-0000-4000-8000-000000000001', // Anna + Ben
  vehicleAnna: '70000000-0000-4000-8000-000000000002', // Anna only
  vehicleCorp: '70000000-0000-4000-8000-000000000003', // Corp only
  staff: '80000000-0000-4000-8000-000000000001',
} as const;

const TABLES = [
  'appointments',
  'customer_vehicles',
  'vehicles',
  'customers',
  'technician_working_hours',
  'technician_skills',
  'technicians',
  'service_bays',
  'services',
  'skills',
  'dealership_operating_hours',
  'dealerships',
];

export async function resetDatabase(pool: Pool): Promise<void> {
  await pool.query(`TRUNCATE ${TABLES.join(', ')} CASCADE`);
}

/**
 * Main dealership: Europe/London, open Mon-Sat 08:00-18:00, closed Sunday.
 * Technicians work 08:00-17:00 Mon-Sat. Two service bays.
 */
export async function seedScenario(pool: Pool): Promise<void> {
  await resetDatabase(pool);
  await pool.query(
    `INSERT INTO dealerships (id, name, address, phone, email, timezone) VALUES
       ($1, 'Keyloop Motors London', '1 High St, London', '+44 20 0000 0000', 'london@example.test', 'Europe/London'),
       ($2, 'Keyloop Motors Singapore', '1 Orchard Rd, Singapore', '+65 0000 0000', 'sg@example.test', 'Asia/Singapore')`,
    [IDS.dealership, IDS.otherDealership],
  );
  await pool.query(
    `INSERT INTO dealership_operating_hours (dealership_id, day_of_week, open_time, close_time)
     SELECT d, dow, '08:00', '18:00' FROM unnest($1::uuid[]) d, generate_series(1, 6) dow`,
    [[IDS.dealership, IDS.otherDealership]],
  );
  await pool.query(
    `INSERT INTO skills (id, code, name) VALUES ($1, 'OIL', 'Oil service'), ($2, 'BRAKES', 'Brake repair')`,
    [IDS.skillOil, IDS.skillBrakes],
  );
  await pool.query(
    `INSERT INTO services (id, dealership_id, skill_id, name, description, duration_minutes) VALUES
       ($1, $4, $6, 'Oil change', 'Engine oil and filter', 60),
       ($2, $4, $7, 'Brake service', 'Pads and discs', 90),
       ($3, $5, $6, 'Oil change (SG)', 'Engine oil and filter', 60)`,
    [IDS.serviceOil, IDS.serviceBrakes, IDS.serviceOtherDealership, IDS.dealership, IDS.otherDealership, IDS.skillOil, IDS.skillBrakes],
  );
  await pool.query(
    `INSERT INTO technicians (id, dealership_id, full_name) VALUES
       ($1, $6, 'Alice Oil'), ($2, $6, 'Bob Oil'), ($3, $6, 'Carol Allround'), ($4, $6, 'Dave Brakes'),
       ($5, $7, 'Sam Singapore')`,
    [IDS.techAlice, IDS.techBob, IDS.techCarol, IDS.techDave, IDS.techOtherDealership, IDS.dealership, IDS.otherDealership],
  );
  await pool.query(
    `INSERT INTO technician_skills (technician_id, skill_id) VALUES
       ($1, $6), ($2, $6), ($3, $6), ($3, $7), ($4, $7), ($5, $6)`,
    [IDS.techAlice, IDS.techBob, IDS.techCarol, IDS.techDave, IDS.techOtherDealership, IDS.skillOil, IDS.skillBrakes],
  );
  await pool.query(
    `INSERT INTO technician_working_hours (technician_id, day_of_week, start_time, end_time)
     SELECT t, dow, '08:00', '17:00' FROM unnest($1::uuid[]) t, generate_series(1, 6) dow`,
    [[IDS.techAlice, IDS.techBob, IDS.techCarol, IDS.techDave, IDS.techOtherDealership]],
  );
  await pool.query(
    `INSERT INTO service_bays (id, dealership_id, code) VALUES ($1, $4, 'BAY-1'), ($2, $4, 'BAY-2'), ($3, $5, 'SG-1')`,
    [IDS.bay1, IDS.bay2, IDS.bayOtherDealership, IDS.dealership, IDS.otherDealership],
  );
  await pool.query(
    `INSERT INTO customers (id, customer_type, name, email, phone) VALUES
       ($1, 'individual', 'Anna Driver', 'anna@example.test', '+44 7000 000001'),
       ($2, 'individual', 'Ben Driver', 'ben@example.test', '+44 7000 000002'),
       ($3, 'organization', 'Fleet Corp', 'fleet@example.test', '+44 20 0000 0003')`,
    [IDS.customerAnna, IDS.customerBen, IDS.customerCorp],
  );
  await pool.query(
    `INSERT INTO vehicles (id, vin, make, model, model_year) VALUES
       ($1, 'WVWZZZ1JZXW000001', 'Volkswagen', 'Golf', 2021),
       ($2, 'WBA00000000000002', 'BMW', '320i', 2019),
       ($3, NULL, 'Ford', 'Transit', 2022)`,
    [IDS.vehicleShared, IDS.vehicleAnna, IDS.vehicleCorp],
  );
  await pool.query(
    `INSERT INTO customer_vehicles (customer_id, vehicle_id) VALUES ($1, $4), ($2, $4), ($1, $5), ($3, $6)`,
    [IDS.customerAnna, IDS.customerBen, IDS.customerCorp, IDS.vehicleShared, IDS.vehicleAnna, IDS.vehicleCorp],
  );
}

export async function tokenFor(
  t: TestApp,
  who: { customerId: string } | { staffId?: string; dealershipId: string },
): Promise<string> {
  const body =
    'customerId' in who
      ? { role: 'customer', subjectId: who.customerId }
      : { role: 'staff', subjectId: who.staffId ?? IDS.staff, dealershipId: who.dealershipId };
  const res = await t.http().post('/auth/dev-token').send(body).expect(200);
  return `Bearer ${res.body.accessToken}`;
}

/** Tuesday 2026-12-01, London is on GMT so local == UTC. */
export const TUESDAY = (hhmm: string) => `2026-12-01T${hhmm}:00Z`;

export function bookingBody(overrides: Record<string, unknown> = {}) {
  return {
    dealershipId: IDS.dealership,
    vehicleId: IDS.vehicleAnna,
    serviceId: IDS.serviceOil,
    technicianId: IDS.techAlice,
    startAt: TUESDAY('09:00'),
    ...overrides,
  };
}

/** Post-condition: no two active appointments overlap on the given column. */
export async function countActiveOverlaps(
  pool: Pool,
  column: 'technician_id' | 'service_bay_id' | 'vehicle_id',
): Promise<number> {
  const { rows } = await pool.query<{ n: string }>(
    `SELECT count(*) AS n FROM appointments a JOIN appointments b
       ON a.id < b.id AND a.${column} = b.${column}
      AND tstzrange(a.start_at, a.end_at, '[)') && tstzrange(b.start_at, b.end_at, '[)')
     WHERE a.status IN ('Scheduled', 'Checked-in') AND b.status IN ('Scheduled', 'Checked-in')`,
  );
  return Number(rows[0].n);
}
