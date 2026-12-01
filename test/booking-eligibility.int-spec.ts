import { AppointmentsRepository, NewAppointment } from '../src/appointments/appointments.repository';
import { DealershipsService } from '../src/dealerships/dealerships.service';
import { bookingBody, IDS, seedScenario, tokenFor, TUESDAY } from './support/fixtures';
import { createTestApp, DEFAULT_NOW, TestApp } from './support/test-app';

/**
 * DEC-016: the booking INSERT re-checks eligibility itself, so a stale application read
 * (e.g. a cached technician that was deactivated a moment ago) can never create an invalid appointment.
 */
describe('Eligibility re-checked inside the booking INSERT (DEC-016)', () => {
  let t: TestApp;
  let repo: AppointmentsRepository;

  beforeAll(async () => {
    t = await createTestApp();
    repo = t.app.get(AppointmentsRepository);
  });
  afterAll(() => t.close());
  beforeEach(() => seedScenario(t.pool));

  const appointment = (over: Partial<NewAppointment> = {}): NewAppointment => ({
    dealershipId: IDS.dealership,
    customerId: IDS.customerAnna,
    vehicleId: IDS.vehicleAnna,
    serviceId: IDS.serviceOil,
    technicianId: IDS.techAlice,
    serviceBayId: IDS.bay1,
    interval: { start: new Date(TUESDAY('09:00')), end: new Date(TUESDAY('10:00')) },
    now: new Date(DEFAULT_NOW),
    ...over,
  });
  const count = async () => (await t.pool.query('SELECT count(*)::int AS n FROM appointments')).rows[0].n;

  describe('repository', () => {
    it('inserts when customer, vehicle, technician, service and bay are all eligible', async () => {
      const result = await repo.insertIfEligible(appointment());
      expect(result).toEqual({ id: expect.any(String) });
      expect(await count()).toBe(1);
    });

    it.each([
      ['the vehicle is not associated with the customer', {}, { vehicleId: IDS.vehicleCorp }, 'VEHICLE_NOT_ASSOCIATED'],
      ['the technician is inactive', { sql: `UPDATE technicians SET is_active = false WHERE id = '${IDS.techAlice}'` }, {}, 'TECHNICIAN_INACTIVE'],
      ['the technician lacks the skill', {}, { technicianId: IDS.techDave }, 'TECHNICIAN_NOT_QUALIFIED'],
      ['the service is inactive', { sql: `UPDATE services SET is_active = false WHERE id = '${IDS.serviceOil}'` }, {}, 'SERVICE_INACTIVE'],
      ['the service bay is inactive', { sql: `UPDATE service_bays SET is_active = false WHERE id = '${IDS.bay1}'` }, {}, 'SERVICE_BAY_INACTIVE'],
    ])('rejects without inserting when %s', async (_label, setup: { sql?: string }, over, reason) => {
      if (setup.sql) await t.pool.query(setup.sql);
      const result = await repo.insertIfEligible(appointment(over as Partial<NewAppointment>));
      expect(result).toEqual({ rejected: reason });
      expect(await count()).toBe(0);
    });
  });

  describe('booking API with a stale read', () => {
    it('rejects a technician deactivated after the application validated it', async () => {
      const dealerships = t.app.get(DealershipsService);
      const original = dealerships.getActiveTechnician.bind(dealerships);
      const spy = jest.spyOn(dealerships, 'getActiveTechnician').mockImplementation(async (...args) => {
        const technician = await original(...args);
        // Deactivated right after the application read it (or a cache served an old copy).
        await t.pool.query('UPDATE technicians SET is_active = false WHERE id = $1', [IDS.techAlice]);
        return technician;
      });
      try {
        const anna = await tokenFor(t, { customerId: IDS.customerAnna });
        const res = await t.http().post('/appointments').set('Authorization', anna).send(bookingBody());
        expect(res.status).toBe(422);
        expect(res.body.error.code).toBe('TECHNICIAN_NOT_IN_DEALERSHIP');
        expect(await count()).toBe(0);
      } finally {
        spy.mockRestore();
      }
    });

    it('moves on to the next bay when the first was deactivated after the free-bay search', async () => {
      const repoSpy = jest.spyOn(repo, 'findFreeBayIds').mockImplementation(async () => {
        await t.pool.query('UPDATE service_bays SET is_active = false WHERE id = $1', [IDS.bay1]);
        return [IDS.bay1, IDS.bay2];
      });
      try {
        const anna = await tokenFor(t, { customerId: IDS.customerAnna });
        const res = await t.http().post('/appointments').set('Authorization', anna).send(bookingBody());
        expect(res.status).toBe(201);
        expect(res.body.serviceBayId).toBe(IDS.bay2);
      } finally {
        repoSpy.mockRestore();
      }
    });
  });
});
