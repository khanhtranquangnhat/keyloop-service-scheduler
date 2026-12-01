import { bookingBody, IDS, seedScenario, tokenFor, TUESDAY } from './support/fixtures';
import { createTestApp, TestApp } from './support/test-app';

describe('POST /appointments (FR-007)', () => {
  let t: TestApp;
  let anna: string;
  let ben: string;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  beforeEach(async () => {
    await seedScenario(t.pool);
    await t.redis.flushall();
    anna = await tokenFor(t, { customerId: IDS.customerAnna });
    ben = await tokenFor(t, { customerId: IDS.customerBen });
  });

  const book = (token: string, overrides: Record<string, unknown> = {}) =>
    t.http().post('/appointments').set('Authorization', token).send(bookingBody(overrides));

  describe('successful booking', () => {
    it('creates a Scheduled appointment, computes end time and assigns a service bay', async () => {
      const res = await book(anna).expect(201);

      expect(res.body).toMatchObject({
        status: 'Scheduled',
        dealershipId: IDS.dealership,
        customerId: IDS.customerAnna,
        vehicleId: IDS.vehicleAnna,
        serviceId: IDS.serviceOil,
        technicianId: IDS.techAlice,
        startAt: '2026-12-01T09:00:00.000Z',
        endAt: '2026-12-01T10:00:00.000Z',
        timezone: 'Europe/London',
      });
      expect([IDS.bay1, IDS.bay2]).toContain(res.body.serviceBayId);

      const { rows } = await t.pool.query('SELECT * FROM appointments WHERE id = $1', [res.body.id]);
      expect(rows).toHaveLength(1);
      expect(rows[0].customer_id).toBe(IDS.customerAnna);
      expect(rows[0].end_at.toISOString()).toBe('2026-12-01T10:00:00.000Z');
    });

    it('takes the customer from the token and rejects a customerId in the body', async () => {
      const res = await book(anna, { customerId: IDS.customerBen }).expect(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    });

    it('accepts an appointment exactly filling the end of the working day (16:00-17:00)', async () => {
      await book(anna, { startAt: TUESDAY('16:00') }).expect(201);
    });

    it('allows back-to-back appointments for the same technician', async () => {
      await book(anna, { startAt: TUESDAY('09:00') }).expect(201);
      await book(ben, { vehicleId: IDS.vehicleShared, startAt: TUESDAY('10:00') }).expect(201);
    });

    it('accepts an ISO start time expressed with a non-UTC offset', async () => {
      const res = await book(anna, { startAt: '2026-12-01T10:00:00+01:00' }).expect(201);
      expect(res.body.startAt).toBe('2026-12-01T09:00:00.000Z');
    });

    it('keeps end time stable when the service duration changes later (historical integrity)', async () => {
      const res = await book(anna).expect(201);
      await t.pool.query('UPDATE services SET duration_minutes = 120 WHERE id = $1', [IDS.serviceOil]);
      const after = await t.http().get(`/appointments/${res.body.id}`).set('Authorization', anna).expect(200);
      expect(after.body.endAt).toBe('2026-12-01T10:00:00.000Z');
    });
  });

  describe('resource conflicts', () => {
    it('rejects an overlapping booking for the same technician with 409', async () => {
      await book(anna).expect(201);
      const res = await book(ben, { vehicleId: IDS.vehicleShared, startAt: TUESDAY('09:30') }).expect(409);
      expect(res.body.error.code).toBe('TECHNICIAN_UNAVAILABLE');
    });

    it('assigns a different bay when the first is busy, then rejects when all bays are busy', async () => {
      const first = await book(anna, { technicianId: IDS.techAlice }).expect(201);
      const second = await book(ben, { technicianId: IDS.techBob, vehicleId: IDS.vehicleShared }).expect(201);
      expect(second.body.serviceBayId).not.toBe(first.body.serviceBayId);

      const corp = await tokenFor(t, { customerId: IDS.customerCorp });
      const third = await book(corp, { technicianId: IDS.techCarol, vehicleId: IDS.vehicleCorp }).expect(409);
      expect(third.body.error.code).toBe('NO_SERVICE_BAY_AVAILABLE');
    });

    it('rejects booking the same vehicle twice at overlapping times, even by another customer (BR-012a)', async () => {
      await book(anna, { vehicleId: IDS.vehicleShared, technicianId: IDS.techAlice }).expect(201);
      const res = await book(ben, { vehicleId: IDS.vehicleShared, technicianId: IDS.techBob, startAt: TUESDAY('09:30') }).expect(409);
      expect(res.body.error.code).toBe('VEHICLE_ALREADY_BOOKED');
    });

    it('frees the technician and bay once the appointment is cancelled', async () => {
      const first = await book(anna).expect(201);
      await t.http().post(`/appointments/${first.body.id}/cancel`).set('Authorization', anna).expect(200);
      await book(ben, { vehicleId: IDS.vehicleShared }).expect(201);
    });
  });

  describe('business-rule validation (422)', () => {
    it.each([
      ['vehicle not associated with the customer', { vehicleId: IDS.vehicleCorp }, 'VEHICLE_NOT_ASSOCIATED'],
      ['unknown vehicle', { vehicleId: '70000000-0000-4000-8000-0000000000ff' }, 'VEHICLE_NOT_ASSOCIATED'],
      ['service offered by another dealership', { serviceId: IDS.serviceOtherDealership }, 'SERVICE_NOT_OFFERED'],
      ['technician from another dealership', { technicianId: IDS.techOtherDealership }, 'TECHNICIAN_NOT_IN_DEALERSHIP'],
      ['technician without the required skill', { technicianId: IDS.techDave }, 'TECHNICIAN_NOT_QUALIFIED'],
      ['start time off the 30-minute grid', { startAt: TUESDAY('09:15') }, 'START_TIME_NOT_ON_GRID'],
      ['start time with seconds', { startAt: '2026-12-01T09:00:30Z' }, 'START_TIME_NOT_ON_GRID'],
      ['start before opening', { startAt: TUESDAY('07:30') }, 'OUTSIDE_OPERATING_HOURS'],
      ['end after technician working hours (17:00)', { startAt: TUESDAY('16:30') }, 'OUTSIDE_WORKING_HOURS'],
      ['dealership closed on Sunday', { startAt: '2026-12-06T09:00:00Z' }, 'OUTSIDE_OPERATING_HOURS'],
    ])('rejects %s', async (_label, overrides, code) => {
      const res = await book(anna, overrides).expect(422);
      expect(res.body.error.code).toBe(code);
      const { rows } = await t.pool.query('SELECT count(*)::int AS n FROM appointments');
      expect(rows[0].n).toBe(0);
    });

    it('rejects an inactive service', async () => {
      await t.pool.query('UPDATE services SET is_active = false WHERE id = $1', [IDS.serviceOil]);
      const res = await book(anna).expect(422);
      expect(res.body.error.code).toBe('SERVICE_NOT_OFFERED');
    });

    it('rejects an inactive technician', async () => {
      await t.pool.query('UPDATE technicians SET is_active = false WHERE id = $1', [IDS.techAlice]);
      const res = await book(anna).expect(422);
      expect(res.body.error.code).toBe('TECHNICIAN_NOT_IN_DEALERSHIP');
    });

    it('enforces the one-hour minimum lead time at the boundary', async () => {
      t.clock.set('2026-12-01T08:00:01Z');
      const late = await book(anna, { startAt: TUESDAY('09:00') }).expect(422);
      expect(late.body.error.code).toBe('LEAD_TIME_NOT_MET');
      t.clock.set('2026-12-01T08:00:00Z');
      await book(anna, { startAt: TUESDAY('09:00') }).expect(201);
      t.clock.set('2026-11-30T08:00:00Z');
    });

    it('rejects a booking when no service bay exists', async () => {
      await t.pool.query('UPDATE service_bays SET is_active = false WHERE dealership_id = $1', [IDS.dealership]);
      const res = await book(anna).expect(409);
      expect(res.body.error.code).toBe('NO_SERVICE_BAY_AVAILABLE');
    });
  });

  describe('request validation and authentication', () => {
    it('returns 404 for an unknown dealership', async () => {
      const res = await book(anna, { dealershipId: '10000000-0000-4000-8000-0000000000ff' }).expect(404);
      expect(res.body.error.code).toBe('DEALERSHIP_NOT_FOUND');
    });

    it.each([
      // technicianId is optional since BR-010a (test/auto-assignment.int-spec.ts); serviceId stays required.
      ['missing serviceId', { serviceId: undefined }],
      ['malformed uuid', { serviceId: 'not-a-uuid' }],
      ['start time without offset', { startAt: '2026-12-01T09:00:00' }],
      ['start time not a date', { startAt: 'tomorrow' }],
    ])('returns 400 for %s', async (_label, overrides) => {
      const res = await book(anna, overrides).expect(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
      expect(res.body.correlationId).toEqual(expect.any(String));
    });

    it('returns 401 without a token and 401 with a forged token', async () => {
      await t.http().post('/appointments').send(bookingBody()).expect(401);
      await t.http().post('/appointments').set('Authorization', 'Bearer abc.def.ghi').send(bookingBody()).expect(401);
    });

    it('returns 403 when staff try to book as a customer', async () => {
      const staff = await tokenFor(t, { dealershipId: IDS.dealership });
      const res = await book(staff).expect(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('database-level guarantees (bypassing the application)', () => {
    const insert = (over: Record<string, string>) => {
      const v = {
        dealership: IDS.dealership,
        customer: IDS.customerAnna,
        vehicle: IDS.vehicleAnna,
        service: IDS.serviceOil,
        tech: IDS.techAlice,
        bay: IDS.bay1,
        start: TUESDAY('09:00'),
        end: TUESDAY('10:00'),
        ...over,
      };
      return t.pool.query(
        `INSERT INTO appointments (dealership_id, customer_id, vehicle_id, service_id, technician_id, service_bay_id, start_at, end_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [v.dealership, v.customer, v.vehicle, v.service, v.tech, v.bay, v.start, v.end],
      );
    };

    it('rejects overlapping technician, bay and vehicle rows via exclusion constraints', async () => {
      await insert({});
      await expect(insert({ bay: IDS.bay2, vehicle: IDS.vehicleShared, start: TUESDAY('09:30'), end: TUESDAY('10:30') })).rejects.toMatchObject({
        code: '23P01',
        constraint: 'appointments_no_technician_overlap',
      });
      await expect(insert({ tech: IDS.techBob, vehicle: IDS.vehicleShared })).rejects.toMatchObject({
        constraint: 'appointments_no_service_bay_overlap',
      });
      await expect(insert({ tech: IDS.techBob, bay: IDS.bay2 })).rejects.toMatchObject({
        constraint: 'appointments_no_vehicle_overlap',
      });
    });

    it('rejects a technician, bay or service from a different dealership via composite foreign keys', async () => {
      await expect(insert({ tech: IDS.techOtherDealership })).rejects.toMatchObject({ code: '23503' });
      await expect(insert({ bay: IDS.bayOtherDealership })).rejects.toMatchObject({ code: '23503' });
      await expect(insert({ service: IDS.serviceOtherDealership })).rejects.toMatchObject({ code: '23503' });
    });

    it('does not block resources for terminal statuses', async () => {
      await insert({});
      await t.pool.query(`UPDATE appointments SET status = 'Cancelled'`);
      await expect(insert({})).resolves.toBeDefined();
    });
  });
});
