import { AppointmentLifecycleService } from '../src/appointments/appointment-lifecycle.service';
import { bookingBody, IDS, seedScenario, tokenFor, TUESDAY } from './support/fixtures';
import { createTestApp, DEFAULT_NOW, TestApp } from './support/test-app';

describe('appointment lifecycle (FR-008, FR-009, BR-013)', () => {
  let t: TestApp;
  let anna: string;
  let ben: string;
  let staff: string;
  let otherStaff: string;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  beforeEach(async () => {
    t.clock.set(DEFAULT_NOW);
    await seedScenario(t.pool);
    await t.redis.flushall();
    anna = await tokenFor(t, { customerId: IDS.customerAnna });
    ben = await tokenFor(t, { customerId: IDS.customerBen });
    staff = await tokenFor(t, { dealershipId: IDS.dealership });
    otherStaff = await tokenFor(t, { dealershipId: IDS.otherDealership });
  });

  async function bookAt09(): Promise<string> {
    const res = await t.http().post('/appointments').set('Authorization', anna).send(bookingBody()).expect(201);
    return res.body.id;
  }

  const action = (id: string, verb: 'check-in' | 'complete' | 'cancel', token: string) =>
    t.http().post(`/appointments/${id}/${verb}`).set('Authorization', token);

  describe('check-in window (BR-013a)', () => {
    it('allows staff to check in from 60 minutes before start', async () => {
      const id = await bookAt09();
      t.clock.set(TUESDAY('08:00'));
      const res = await action(id, 'check-in', staff).expect(200);
      expect(res.body.status).toBe('Checked-in');
      expect(res.body.checkedInAt).toBe('2026-12-01T08:00:00.000Z');
    });

    it('rejects check-in earlier than 60 minutes before start', async () => {
      const id = await bookAt09();
      t.clock.set('2026-12-01T07:59:00Z');
      expect((await action(id, 'check-in', staff).expect(422)).body.error.code).toBe('CHECK_IN_TOO_EARLY');
    });

    it('allows check-in at start + 29 minutes', async () => {
      const id = await bookAt09();
      t.clock.set(TUESDAY('09:29'));
      await action(id, 'check-in', staff).expect(200);
    });

    it('rejects check-in at start + 30 minutes even before the no-show job runs', async () => {
      const id = await bookAt09();
      t.clock.set(TUESDAY('09:35'));
      expect((await action(id, 'check-in', staff).expect(422)).body.error.code).toBe('CHECK_IN_WINDOW_CLOSED');
      const { rows } = await t.pool.query('SELECT status FROM appointments WHERE id = $1', [id]);
      expect(rows[0].status).toBe('Scheduled');
    });
  });

  describe('transitions and actors (BR-013b)', () => {
    it('lets staff complete a checked-in appointment', async () => {
      const id = await bookAt09();
      t.clock.set(TUESDAY('09:00'));
      await action(id, 'check-in', staff).expect(200);
      t.clock.set(TUESDAY('10:05'));
      const res = await action(id, 'complete', staff).expect(200);
      expect(res.body).toMatchObject({ status: 'Completed', completedAt: '2026-12-01T10:05:00.000Z' });
    });

    it('rejects completing an appointment that was never checked in (no skipping)', async () => {
      const id = await bookAt09();
      expect((await action(id, 'complete', staff).expect(409)).body.error.code).toBe('INVALID_STATUS_TRANSITION');
    });

    it('rejects cancelling a checked-in appointment', async () => {
      const id = await bookAt09();
      t.clock.set(TUESDAY('09:00'));
      await action(id, 'check-in', staff).expect(200);
      expect((await action(id, 'cancel', staff).expect(409)).body.error.code).toBe('INVALID_STATUS_TRANSITION');
    });

    it('treats terminal statuses as final', async () => {
      const id = await bookAt09();
      await action(id, 'cancel', anna).expect(200);
      expect((await action(id, 'cancel', anna).expect(409)).body.error.code).toBe('INVALID_STATUS_TRANSITION');
      t.clock.set(TUESDAY('09:00'));
      expect((await action(id, 'check-in', staff).expect(409)).body.error.code).toBe('INVALID_STATUS_TRANSITION');
    });

    it('lets the booking customer or dealership staff cancel', async () => {
      const a = await bookAt09();
      const res = await action(a, 'cancel', anna).expect(200);
      expect(res.body).toMatchObject({ status: 'Cancelled', cancelledAt: '2026-11-30T08:00:00.000Z' });

      const b = await bookAt09();
      await action(b, 'cancel', staff).expect(200);
    });

    it('forbids other customers, other dealerships staff, and customers checking in', async () => {
      const id = await bookAt09();
      expect((await action(id, 'cancel', ben).expect(403)).body.error.code).toBe('FORBIDDEN');
      expect((await action(id, 'cancel', otherStaff).expect(403)).body.error.code).toBe('FORBIDDEN');
      t.clock.set(TUESDAY('09:00'));
      expect((await action(id, 'check-in', anna).expect(403)).body.error.code).toBe('FORBIDDEN');
      expect((await action(id, 'check-in', otherStaff).expect(403)).body.error.code).toBe('FORBIDDEN');
    });

    it('returns 404 for an unknown appointment', async () => {
      const res = await action('90000000-0000-4000-8000-000000000000', 'cancel', staff).expect(404);
      expect(res.body.error.code).toBe('APPOINTMENT_NOT_FOUND');
    });
  });

  describe('GET /appointments/:id', () => {
    it('returns details incl. assigned bay to the booking customer and dealership staff only', async () => {
      const id = await bookAt09();
      const own = await t.http().get(`/appointments/${id}`).set('Authorization', anna).expect(200);
      expect(own.body.serviceBayId).toEqual(expect.any(String));
      await t.http().get(`/appointments/${id}`).set('Authorization', staff).expect(200);
      await t.http().get(`/appointments/${id}`).set('Authorization', ben).expect(403);
      await t.http().get(`/appointments/${id}`).set('Authorization', otherStaff).expect(403);
    });
  });

  describe('no-show processing (FR-009)', () => {
    const sweep = () => t.app.get(AppointmentLifecycleService).markNoShows();

    it('marks Scheduled appointments No-show only after the 30-minute grace period', async () => {
      const id = await bookAt09();

      t.clock.set(TUESDAY('09:29'));
      expect(await sweep()).toBe(0);

      t.clock.set(TUESDAY('09:30'));
      expect(await sweep()).toBe(1);

      const { rows } = await t.pool.query('SELECT status, no_show_at FROM appointments WHERE id = $1', [id]);
      expect(rows[0].status).toBe('No-show');
      expect(rows[0].no_show_at.toISOString()).toBe('2026-12-01T09:30:00.000Z');
    });

    it('is idempotent and never touches checked-in or cancelled appointments', async () => {
      const checkedIn = await bookAt09();
      t.clock.set(TUESDAY('09:00'));
      await action(checkedIn, 'check-in', staff).expect(200);

      t.clock.set(DEFAULT_NOW);
      const cancelled = (
        await t.http().post('/appointments').set('Authorization', anna).send(bookingBody({ technicianId: IDS.techBob, startAt: TUESDAY('11:00') })).expect(201)
      ).body.id;
      await action(cancelled, 'cancel', anna).expect(200);

      t.clock.set(TUESDAY('15:00'));
      expect(await sweep()).toBe(0);
      expect(await sweep()).toBe(0);
      const { rows } = await t.pool.query('SELECT id, status FROM appointments ORDER BY start_at');
      expect(rows.map((r) => r.status)).toEqual(['Checked-in', 'Cancelled']);
    });

    it('releases the technician once marked No-show (BR-014)', async () => {
      await bookAt09();
      t.clock.set(TUESDAY('09:30'));
      await sweep();
      const { rows } = await t.pool.query(
        `SELECT count(*)::int AS n FROM appointments WHERE technician_id = $1 AND status IN ('Scheduled','Checked-in')`,
        [IDS.techAlice],
      );
      expect(rows[0].n).toBe(0);
    });

    it('a check-in racing the no-show sweep cannot produce both outcomes', async () => {
      const id = await bookAt09();
      t.clock.set(TUESDAY('09:30'));
      const [checkIn] = await Promise.all([action(id, 'check-in', staff), sweep()]);
      expect(checkIn.status).not.toBe(200);
      const { rows } = await t.pool.query('SELECT status FROM appointments WHERE id = $1', [id]);
      expect(rows[0].status).toBe('No-show');
    });
  });
});
