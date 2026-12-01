import { bookingBody, IDS, seedScenario, tokenFor, TUESDAY } from './support/fixtures';
import { createTestApp, TestApp } from './support/test-app';

describe('vehicles and service history (FR-005, FR-010)', () => {
  let t: TestApp;
  let anna: string;
  let ben: string;
  let corp: string;
  let staff: string;
  let otherStaff: string;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  beforeEach(async () => {
    await seedScenario(t.pool);
    await t.redis.flushall();
    anna = await tokenFor(t, { customerId: IDS.customerAnna });
    ben = await tokenFor(t, { customerId: IDS.customerBen });
    corp = await tokenFor(t, { customerId: IDS.customerCorp });
    staff = await tokenFor(t, { dealershipId: IDS.dealership });
    otherStaff = await tokenFor(t, { dealershipId: IDS.otherDealership });
  });

  describe('/me/vehicles', () => {
    it('lists only vehicles associated with the caller', async () => {
      const res = await t.http().get('/me/vehicles').set('Authorization', anna).expect(200);
      expect(res.body.map((v: { id: string }) => v.id).sort()).toEqual([IDS.vehicleShared, IDS.vehicleAnna].sort());
    });

    it('registers a new vehicle and associates it with the caller', async () => {
      const res = await t
        .http()
        .post('/me/vehicles')
        .set('Authorization', corp)
        .send({ vin: '1FTBR1C80MKA00001', make: 'Ford', model: 'Ranger', modelYear: 2023 })
        .expect(201);
      expect(res.body).toMatchObject({ vin: '1FTBR1C80MKA00001', make: 'Ford' });
      const list = await t.http().get('/me/vehicles').set('Authorization', corp).expect(200);
      expect(list.body.map((v: { id: string }) => v.id)).toContain(res.body.id);
    });

    it('links an existing vehicle by VIN instead of duplicating it (DEC-001)', async () => {
      const res = await t
        .http()
        .post('/me/vehicles')
        .set('Authorization', corp)
        .send({ vin: 'WBA00000000000002', make: 'BMW', model: '320i', modelYear: 2019 })
        .expect(201);
      expect(res.body.id).toBe(IDS.vehicleAnna);
      const { rows } = await t.pool.query(`SELECT count(*)::int AS n FROM vehicles WHERE vin = 'WBA00000000000002'`);
      expect(rows[0].n).toBe(1);
    });

    it('validates vehicle input', async () => {
      await t.http().post('/me/vehicles').set('Authorization', corp).send({ make: 'Ford' }).expect(400);
      await t.http().post('/me/vehicles').set('Authorization', corp).send({ vin: 'TOO-SHORT', make: 'Ford', model: 'X', modelYear: 2020 }).expect(400);
    });
  });

  describe('GET /vehicles/:id/service-history', () => {
    beforeEach(async () => {
      await t.http().post('/appointments').set('Authorization', anna).send(bookingBody({ vehicleId: IDS.vehicleShared })).expect(201);
      await t
        .http()
        .post('/appointments')
        .set('Authorization', ben)
        .send(bookingBody({ vehicleId: IDS.vehicleShared, technicianId: IDS.techBob, startAt: TUESDAY('13:00') }))
        .expect(201);
    });

    it('belongs to the vehicle: every associated customer sees bookings made by anyone', async () => {
      for (const token of [anna, ben]) {
        const res = await t.http().get(`/vehicles/${IDS.vehicleShared}/service-history`).set('Authorization', token).expect(200);
        expect(res.body).toHaveLength(2);
        expect(res.body.map((a: { customerId: string }) => a.customerId).sort()).toEqual([IDS.customerAnna, IDS.customerBen].sort());
      }
    });

    it('forbids customers not associated with the vehicle', async () => {
      const res = await t.http().get(`/vehicles/${IDS.vehicleShared}/service-history`).set('Authorization', corp).expect(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('limits staff to records of their own dealership', async () => {
      const own = await t.http().get(`/vehicles/${IDS.vehicleShared}/service-history`).set('Authorization', staff).expect(200);
      expect(own.body).toHaveLength(2);
      const other = await t.http().get(`/vehicles/${IDS.vehicleShared}/service-history`).set('Authorization', otherStaff).expect(200);
      expect(other.body).toHaveLength(0);
    });

    it('keeps history after the customer-vehicle association is removed, but hides it from that customer', async () => {
      await t.pool.query('DELETE FROM customer_vehicles WHERE customer_id = $1 AND vehicle_id = $2', [IDS.customerBen, IDS.vehicleShared]);
      await t.http().get(`/vehicles/${IDS.vehicleShared}/service-history`).set('Authorization', ben).expect(403);
      const res = await t.http().get(`/vehicles/${IDS.vehicleShared}/service-history`).set('Authorization', anna).expect(200);
      expect(res.body).toHaveLength(2);
    });
  });
});
