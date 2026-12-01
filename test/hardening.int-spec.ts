import { bookingBody, IDS, seedScenario, tokenFor } from './support/fixtures';
import { createTestApp, TestApp } from './support/test-app';

describe('API hardening (DEC-015)', () => {
  describe('rate limiting', () => {
    let t: TestApp;

    beforeAll(async () => {
      t = await createTestApp({ rateLimitTtlMs: 60_000, rateLimitMax: 6, bookingRateLimitMax: 2 });
      await seedScenario(t.pool);
    });
    afterAll(() => t.close());

    it('limits booking attempts per customer and answers 429 with Retry-After', async () => {
      const anna = await tokenFor(t, { customerId: IDS.customerAnna });
      const ben = await tokenFor(t, { customerId: IDS.customerBen });
      const book = (token: string) => t.http().post('/appointments').set('Authorization', token).send(bookingBody());

      expect((await book(anna)).status).not.toBe(429);
      expect((await book(anna)).status).not.toBe(429);
      const limited = await book(anna);

      expect(limited.status).toBe(429);
      expect(limited.body.error.code).toBe('TOO_MANY_REQUESTS');
      expect(limited.body.error.message).not.toMatch(/Exception/);
      expect(limited.body.correlationId).toEqual(expect.any(String));
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);

      // The limit belongs to Anna, not to everyone sharing her IP.
      expect((await book(ben)).status).not.toBe(429);
    });

    it('limits all requests per caller', async () => {
      const corp = await tokenFor(t, { customerId: IDS.customerCorp });
      const statuses: number[] = [];
      for (let i = 0; i < 7; i++) {
        statuses.push((await t.http().get('/dealerships').set('Authorization', corp)).status);
      }
      expect(statuses.slice(0, 6)).toEqual([200, 200, 200, 200, 200, 200]);
      expect(statuses[6]).toBe(429);
    });

    it('never limits health checks and metrics scraping', async () => {
      for (let i = 0; i < 10; i++) {
        await t.http().get('/health').expect(200);
        await t.http().get('/metrics').expect(200);
      }
    });
  });

  describe('security headers', () => {
    let t: TestApp;

    beforeAll(async () => {
      t = await createTestApp();
    });
    afterAll(() => t.close());

    it('sets standard security headers and hides the framework', async () => {
      const res = await t.http().get('/health').expect(200);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBeDefined();
      expect(res.headers['x-powered-by']).toBeUndefined();
    });

    it('keeps the Swagger UI working', async () => {
      await t.http().get('/docs/').expect(200);
    });
  });

  describe('database timeouts', () => {
    let t: TestApp;

    beforeAll(async () => {
      t = await createTestApp({ dbStatementTimeoutMs: 1500, slotLocksEnabled: false });
      await seedScenario(t.pool);
    });
    afterAll(() => t.close());

    it('applies the statement timeout to every pooled connection', async () => {
      const { rows } = await t.pool.query('SHOW statement_timeout');
      expect(rows[0].statement_timeout).toBe('1500ms');
    });

    it('cancels a query that runs longer than the timeout', async () => {
      await expect(t.pool.query('SELECT pg_sleep(3)')).rejects.toMatchObject({ code: '57014' });
    });

    it('answers 503 with Retry-After, not 500, when a booking times out waiting for the database', async () => {
      const anna = await tokenFor(t, { customerId: IDS.customerAnna });
      const blocker = await t.pool.connect();
      try {
        await blocker.query('BEGIN');
        await blocker.query('SET LOCAL statement_timeout = 0');
        await blocker.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`technician:${IDS.techAlice}`]);

        const res = await t.http().post('/appointments').set('Authorization', anna).send(bookingBody());

        expect(res.status).toBe(503);
        expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
        expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
      } finally {
        await blocker.query('ROLLBACK');
        blocker.release();
      }
      const { rows } = await t.pool.query('SELECT count(*)::int AS n FROM appointments');
      expect(rows[0].n).toBe(0);
    });
  });
});
