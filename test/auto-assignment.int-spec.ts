import { bookingBody, countActiveOverlaps, IDS, seedScenario, tokenFor, TUESDAY } from './support/fixtures';
import { createTestApp, TestApp } from './support/test-app';

/** SPEC: docs/specs/automatic-technician-assignment.md (BR-010a, BR-010b). */
const OIL_TECHNICIANS = [IDS.techAlice, IDS.techBob, IDS.techCarol];

async function addVehicles(t: TestApp, count: number): Promise<string[]> {
  const { rows } = await t.pool.query<{ id: string }>(
    `WITH v AS (
       INSERT INTO vehicles (make, model, model_year) SELECT 'Make', 'Auto-' || g, 2022 FROM generate_series(1, $2) g RETURNING id
     )
     INSERT INTO customer_vehicles (customer_id, vehicle_id) SELECT $1, id FROM v RETURNING vehicle_id AS id`,
    [IDS.customerAnna, count],
  );
  return rows.map((r) => r.id);
}

const addBay = (t: TestApp) =>
  t.pool.query(`INSERT INTO service_bays (dealership_id, code) VALUES ($1, 'BAY-3')`, [IDS.dealership]);

describe('Automatic technician assignment (BR-010a)', () => {
  let t: TestApp;
  let anna: string;
  let vehicles: string[];

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  beforeEach(async () => {
    await seedScenario(t.pool);
    await t.redis.flushall();
    anna = await tokenFor(t, { customerId: IDS.customerAnna });
    vehicles = await addVehicles(t, 8);
  });

  const book = (body: Record<string, unknown>) => t.http().post('/appointments').set('Authorization', anna).send(body);
  /** Automatic assignment: no technicianId in the body. */
  const autoBook = (vehicleId: string, hhmm: string) =>
    book(bookingBody({ technicianId: undefined, vehicleId, startAt: TUESDAY(hhmm) }));
  const bookWith = async (technicianId: string, vehicleId: string, hhmm: string) =>
    expect((await book(bookingBody({ technicianId, vehicleId, startAt: TUESDAY(hhmm) }))).status).toBe(201);

  it('assigns a qualified technician when none is selected', async () => {
    const res = await autoBook(vehicles[0], '09:00');
    expect(res.status).toBe(201);
    expect(OIL_TECHNICIANS).toContain(res.body.technicianId);
    expect(res.body.serviceBayId).toEqual(expect.any(String));
  });

  it('assigns the technician with the fewest booked minutes that day', async () => {
    await bookWith(IDS.techAlice, vehicles[0], '08:00');
    await bookWith(IDS.techBob, vehicles[1], '10:00');

    const res = await autoBook(vehicles[2], '13:00');
    expect(res.status).toBe(201);
    expect(res.body.technicianId).toBe(IDS.techCarol);
  });

  it('skips the least-loaded technician when they are busy at that time', async () => {
    await bookWith(IDS.techAlice, vehicles[0], '08:00');
    await bookWith(IDS.techAlice, vehicles[1], '10:00');
    await bookWith(IDS.techBob, vehicles[2], '08:00');
    await bookWith(IDS.techBob, vehicles[3], '10:00');
    await bookWith(IDS.techCarol, vehicles[4], '13:00'); // Carol has the lightest day but is busy at 13:00

    const res = await autoBook(vehicles[5], '13:00');
    expect(res.status).toBe(201);
    expect([IDS.techAlice, IDS.techBob]).toContain(res.body.technicianId);
  });

  it('never assigns a technician whose working hours do not cover the interval', async () => {
    await t.pool.query(
      `UPDATE technician_working_hours SET end_time = '12:00' WHERE technician_id = $1 AND day_of_week = 2`,
      [IDS.techCarol],
    );
    await bookWith(IDS.techAlice, vehicles[0], '08:00');
    await bookWith(IDS.techBob, vehicles[1], '08:00');

    const res = await autoBook(vehicles[2], '13:00');
    expect(res.status).toBe(201);
    expect([IDS.techAlice, IDS.techBob]).toContain(res.body.technicianId);
  });

  it('answers 409 NO_TECHNICIAN_AVAILABLE when every qualified technician is busy', async () => {
    await addBay(t);
    await bookWith(IDS.techAlice, vehicles[0], '09:00');
    await bookWith(IDS.techBob, vehicles[1], '09:00');
    await bookWith(IDS.techCarol, vehicles[2], '09:00');

    const res = await autoBook(vehicles[3], '09:00');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('NO_TECHNICIAN_AVAILABLE');
  });

  it('answers 409 NO_SERVICE_BAY_AVAILABLE when every bay is busy', async () => {
    await bookWith(IDS.techAlice, vehicles[0], '09:00');
    await bookWith(IDS.techBob, vehicles[1], '09:00');

    const res = await autoBook(vehicles[2], '09:00');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('NO_SERVICE_BAY_AVAILABLE');
  });

  it('answers 409 VEHICLE_ALREADY_BOOKED when the vehicle has an overlapping appointment', async () => {
    await bookWith(IDS.techAlice, vehicles[0], '09:00');

    const res = await autoBook(vehicles[0], '09:30');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('VEHICLE_ALREADY_BOOKED');
  });

  it('keeps the selected-technician behaviour: a busy selected technician is TECHNICIAN_UNAVAILABLE', async () => {
    await bookWith(IDS.techAlice, vehicles[0], '09:00');
    const res = await book(bookingBody({ technicianId: IDS.techAlice, vehicleId: vehicles[1] }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('TECHNICIAN_UNAVAILABLE');
  });

  it('rejects a malformed technicianId with 400', async () => {
    const res = await book(bookingBody({ technicianId: 'not-a-uuid' }));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });
});

describe.each([
  ['Redis slot locks enabled', true],
  ['Redis slot locks disabled (PostgreSQL only)', false],
])('Concurrent automatic assignment - %s', (_label, slotLocksEnabled) => {
  let t: TestApp;
  let anna: string;

  beforeAll(async () => {
    t = await createTestApp({ slotLocksEnabled });
  });
  afterAll(() => t.close());

  beforeEach(async () => {
    await seedScenario(t.pool);
    await t.redis.flushall();
    anna = await tokenFor(t, { customerId: IDS.customerAnna });
  });

  const burst = (vehicleIds: string[]) =>
    Promise.all(
      vehicleIds.map((vehicleId) =>
        t.http().post('/appointments').set('Authorization', anna).send(bookingBody({ technicianId: undefined, vehicleId })),
      ),
    );

  it('gives 3 simultaneous requests 3 different technicians and bays when 3 of each are free', async () => {
    await addBay(t);
    const results = await burst(await addVehicles(t, 3));

    expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(new Set(results.map((r) => r.body.technicianId)).size).toBe(3);
    expect(new Set(results.map((r) => r.body.serviceBayId)).size).toBe(3);
    expect(await countActiveOverlaps(t.pool, 'technician_id')).toBe(0);
    expect(await countActiveOverlaps(t.pool, 'service_bay_id')).toBe(0);
  });

  it('accepts exactly as many of 12 simultaneous requests as there are bays (2), with no 5xx', async () => {
    const results = await burst(await addVehicles(t, 12));

    const created = results.filter((r) => r.status === 201);
    const rejected = results.filter((r) => r.status !== 201);
    expect(created).toHaveLength(2);
    for (const r of rejected) {
      expect(r.status).toBe(409);
      expect(['NO_SERVICE_BAY_AVAILABLE', 'NO_TECHNICIAN_AVAILABLE']).toContain(r.body.error.code);
    }
    expect(await countActiveOverlaps(t.pool, 'technician_id')).toBe(0);
    expect(await countActiveOverlaps(t.pool, 'service_bay_id')).toBe(0);
  });
});
