import { bookingBody, countActiveOverlaps, IDS, seedScenario, tokenFor } from './support/fixtures';
import { createTestApp, TestApp } from './support/test-app';

/**
 * AGENTS.md §4.1: concurrent requests for the same exclusive resource must not all succeed.
 * Runs against real PostgreSQL + Redis, with the Redis pre-filter on and off, to prove that
 * PostgreSQL constraints alone are sufficient.
 */
describe.each([
  ['Redis slot locks enabled', true],
  ['Redis slot locks disabled (PostgreSQL only)', false],
])('concurrent booking - %s', (_label, slotLocksEnabled) => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ slotLocksEnabled });
  });
  afterAll(() => t.close());

  beforeEach(async () => {
    await seedScenario(t.pool);
    await t.redis.flushall();
  });

  async function addBaysAndVehicles(bays: number, vehicles: number) {
    await t.pool.query(
      `INSERT INTO service_bays (dealership_id, code) SELECT $1, 'EXTRA-' || g FROM generate_series(1, $2) g`,
      [IDS.dealership, bays],
    );
    const { rows } = await t.pool.query<{ id: string }>(
      `WITH v AS (
         INSERT INTO vehicles (make, model, model_year) SELECT 'Make', 'Model-' || g, 2020 FROM generate_series(1, $2) g RETURNING id
       )
       INSERT INTO customer_vehicles (customer_id, vehicle_id) SELECT $1, id FROM v RETURNING vehicle_id AS id`,
      [IDS.customerAnna, vehicles],
    );
    return rows.map((r) => r.id);
  }

  const statuses = (results: { status: number }[]) => results.map((r) => r.status).sort();

  it('accepts exactly one of 20 parallel bookings for the same technician and slot', async () => {
    const vehicles = await addBaysAndVehicles(20, 20);
    const anna = await tokenFor(t, { customerId: IDS.customerAnna });

    const results = await Promise.all(
      vehicles.map((vehicleId) =>
        t.http().post('/appointments').set('Authorization', anna).send(bookingBody({ vehicleId })),
      ),
    );

    expect(statuses(results).filter((s) => s === 201)).toHaveLength(1);
    expect(statuses(results).filter((s) => s === 409)).toHaveLength(19);
    for (const r of results.filter((r) => r.status === 409)) {
      expect(r.body.error.code).toBe('TECHNICIAN_UNAVAILABLE');
    }
    const { rows } = await t.pool.query(`SELECT count(*)::int AS n FROM appointments WHERE status = 'Scheduled'`);
    expect(rows[0].n).toBe(1);
    expect(await countActiveOverlaps(t.pool, 'technician_id')).toBe(0);
  });

  it('assigns at most one appointment per bay when technicians compete for 2 bays', async () => {
    const anna = await tokenFor(t, { customerId: IDS.customerAnna });
    const ben = await tokenFor(t, { customerId: IDS.customerBen });
    const corp = await tokenFor(t, { customerId: IDS.customerCorp });

    const results = await Promise.all([
      t.http().post('/appointments').set('Authorization', anna).send(bookingBody({ technicianId: IDS.techAlice, vehicleId: IDS.vehicleAnna })),
      t.http().post('/appointments').set('Authorization', ben).send(bookingBody({ technicianId: IDS.techBob, vehicleId: IDS.vehicleShared })),
      t.http().post('/appointments').set('Authorization', corp).send(bookingBody({ technicianId: IDS.techCarol, vehicleId: IDS.vehicleCorp })),
    ]);

    const created = results.filter((r) => r.status === 201);
    expect(created).toHaveLength(2);
    expect(new Set(created.map((r) => r.body.serviceBayId)).size).toBe(2);
    const rejected = results.filter((r) => r.status !== 201);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].status).toBe(409);
    expect(rejected[0].body.error.code).toBe('NO_SERVICE_BAY_AVAILABLE');
    expect(await countActiveOverlaps(t.pool, 'service_bay_id')).toBe(0);
  });

  it('accepts exactly one of two customers booking the same vehicle in parallel', async () => {
    const anna = await tokenFor(t, { customerId: IDS.customerAnna });
    const ben = await tokenFor(t, { customerId: IDS.customerBen });

    const results = await Promise.all([
      t.http().post('/appointments').set('Authorization', anna).send(bookingBody({ technicianId: IDS.techAlice, vehicleId: IDS.vehicleShared })),
      t.http().post('/appointments').set('Authorization', ben).send(bookingBody({ technicianId: IDS.techBob, vehicleId: IDS.vehicleShared })),
    ]);

    expect(statuses(results)).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.body.error.code).toBe('VEHICLE_ALREADY_BOOKED');
    expect(await countActiveOverlaps(t.pool, 'vehicle_id')).toBe(0);
  });

  it('keeps integrity and never deadlocks under mixed cross-resource load (5 rounds)', async () => {
    const techs = [IDS.techAlice, IDS.techBob, IDS.techCarol];
    const starts = ['09:00', '09:30', '10:00', '10:30'];

    for (let round = 0; round < 5; round++) {
      await seedScenario(t.pool);
      await t.redis.flushall();
      // 6 vehicles shared across the 24 requests: vehicle, technician and bay conflicts interleave.
      const vehicles = await addBaysAndVehicles(0, 6);
      const anna = await tokenFor(t, { customerId: IDS.customerAnna });

      const results = await Promise.all(
        Array.from({ length: 24 }, (_, i) =>
          t
            .http()
            .post('/appointments')
            .set('Authorization', anna)
            .send(
              bookingBody({
                vehicleId: vehicles[i % 6],
                technicianId: techs[i % 3],
                startAt: `2026-12-01T${starts[(i + round) % 4]}:00Z`,
              }),
            ),
        ),
      );

      const unexpected = results
        .filter((r) => ![201, 409].includes(r.status))
        .map((r) => ({ round, status: r.status, body: r.body }));
      expect(unexpected).toEqual([]);
      expect(results.some((r) => r.status === 201)).toBe(true);
      expect(await countActiveOverlaps(t.pool, 'technician_id')).toBe(0);
      expect(await countActiveOverlaps(t.pool, 'service_bay_id')).toBe(0);
      expect(await countActiveOverlaps(t.pool, 'vehicle_id')).toBe(0);
    }
  });
});
