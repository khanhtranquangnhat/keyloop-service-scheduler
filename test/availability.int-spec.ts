import { bookingBody, IDS, seedScenario, tokenFor, TUESDAY } from './support/fixtures';
import { createTestApp, TestApp } from './support/test-app';

describe('GET /dealerships/:id/availability (FR-006)', () => {
  let t: TestApp;
  let anna: string;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  beforeEach(async () => {
    await seedScenario(t.pool);
    await t.redis.flushall();
    anna = await tokenFor(t, { customerId: IDS.customerAnna });
  });

  const search = (query: Record<string, string>) =>
    t.http().get(`/dealerships/${IDS.dealership}/availability`).query(query).set('Authorization', anna);

  it('lists 30-minute slots that fit operating hours, working hours and service duration', async () => {
    const res = await search({ serviceId: IDS.serviceOil, date: '2026-12-01' }).expect(200);
    expect(res.body).toMatchObject({ dealershipId: IDS.dealership, timezone: 'Europe/London', durationMinutes: 60 });
    const starts = res.body.slots.map((s: { localStart: string }) => s.localStart);
    // technicians work 08:00-17:00, so the last 60-minute start is 16:00
    expect(starts[0]).toBe('08:00');
    expect(starts[starts.length - 1]).toBe('16:00');
    expect(starts).toHaveLength(17);
    expect(res.body.slots[0]).toMatchObject({
      startAt: '2026-12-01T08:00:00.000Z',
      endAt: '2026-12-01T09:00:00.000Z',
      availableBayCount: 2,
    });
  });

  it('only offers technicians qualified for the service', async () => {
    const res = await search({ serviceId: IDS.serviceBrakes, date: '2026-12-01' }).expect(200);
    const ids = res.body.slots[0].technicians.map((x: { id: string }) => x.id).sort();
    expect(ids).toEqual([IDS.techCarol, IDS.techDave].sort());
  });

  it('excludes the booked technician for overlapping slots and keeps back-to-back slots', async () => {
    await t.http().post('/appointments').set('Authorization', anna).send(bookingBody()).expect(201);
    const res = await search({ serviceId: IDS.serviceOil, date: '2026-12-01', technicianId: IDS.techAlice }).expect(200);
    const starts = res.body.slots.map((s: { localStart: string }) => s.localStart);
    expect(starts).not.toContain('08:30');
    expect(starts).not.toContain('09:00');
    expect(starts).not.toContain('09:30');
    expect(starts).toContain('08:00');
    expect(starts).toContain('10:00');
  });

  it('reduces bay count and drops slots when every bay is taken', async () => {
    const ben = await tokenFor(t, { customerId: IDS.customerBen });
    await t.http().post('/appointments').set('Authorization', anna).send(bookingBody()).expect(201);
    await t.http().post('/appointments').set('Authorization', ben).send(bookingBody({ technicianId: IDS.techBob, vehicleId: IDS.vehicleShared })).expect(201);
    const res = await search({ serviceId: IDS.serviceOil, date: '2026-12-01' }).expect(200);
    const starts = res.body.slots.map((s: { localStart: string }) => s.localStart);
    expect(starts).not.toContain('09:00');
    const eight = res.body.slots.find((s: { localStart: string }) => s.localStart === '08:00');
    expect(eight.availableBayCount).toBe(2);
  });

  it('respects the one-hour lead time on the same day', async () => {
    t.clock.set(TUESDAY('10:10'));
    const res = await search({ serviceId: IDS.serviceOil, date: '2026-12-01' }).expect(200);
    expect(res.body.slots[0].localStart).toBe('11:30');
    t.clock.set('2026-11-30T08:00:00Z');
  });

  it('returns no slots on a closed day', async () => {
    const res = await search({ serviceId: IDS.serviceOil, date: '2026-12-06' }).expect(200);
    expect(res.body.slots).toEqual([]);
  });

  it('rejects a service not offered by the dealership', async () => {
    const res = await search({ serviceId: IDS.serviceOtherDealership, date: '2026-12-01' }).expect(422);
    expect(res.body.error.code).toBe('SERVICE_NOT_OFFERED');
  });

  it('validates query parameters', async () => {
    await search({ serviceId: IDS.serviceOil, date: '01/12/2026' }).expect(400);
    await search({ date: '2026-12-01' }).expect(400);
  });
});

describe('dealership catalogue', () => {
  let t: TestApp;
  let anna: string;

  beforeAll(async () => {
    t = await createTestApp();
    await seedScenario(t.pool);
    anna = await tokenFor(t, { customerId: IDS.customerAnna });
  });
  afterAll(() => t.close());

  it('lists dealerships, services and qualified technicians', async () => {
    const d = await t.http().get('/dealerships').set('Authorization', anna).expect(200);
    expect(d.body.map((x: { id: string }) => x.id)).toContain(IDS.dealership);

    const s = await t.http().get(`/dealerships/${IDS.dealership}/services`).set('Authorization', anna).expect(200);
    expect(s.body.map((x: { id: string }) => x.id).sort()).toEqual([IDS.serviceOil, IDS.serviceBrakes].sort());

    const tech = await t
      .http()
      .get(`/dealerships/${IDS.dealership}/technicians`)
      .query({ serviceId: IDS.serviceBrakes })
      .set('Authorization', anna)
      .expect(200);
    expect(tech.body.map((x: { id: string }) => x.id).sort()).toEqual([IDS.techCarol, IDS.techDave].sort());
  });
});
