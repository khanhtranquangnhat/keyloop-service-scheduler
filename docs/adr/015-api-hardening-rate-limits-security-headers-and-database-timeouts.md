# DEC-015: API hardening: rate limits, security headers and database timeouts

**Status:** Accepted

## Context

Redis slot locks (DEC-007) and PostgreSQL constraints keep bookings **correct** under contention. They do not protect the service from **load**.

A measured burst of 10,000 simultaneous bookings for one technician and slot produced exactly one appointment. But every request still ran the upfront validation queries, and the burst took minutes to drain through a 20-connection pool. Requests waited without bound, and a single client could generate unlimited traffic.

The service also sent no security headers and exposed `X-Powered-By`.

## Options Considered

| Option | Assessment |
|---|---|
| Rely on an API gateway / WAF only | Right for production, but absent locally and in the assessment, and the service would still queue without bound behind it. |
| Hand-written guard and header middleware | No new dependencies, but security-sensitive code without the review that maintained libraries get. |
| **`@nestjs/throttler`, `helmet`, and `pg` pool timeouts** | The official Nest rate limiter and the de-facto header middleware. Two small, widely used dependencies; the timeouts are built into `pg`. |

## Decision

1. **Rate limiting** with `@nestjs/throttler`, registered as a global guard after the JWT guard:
   - Fixed window `RATE_LIMIT_TTL_MS` (default 60 s), counted **per caller and endpoint**. A caller is the authenticated user (`customer:<id>` / `staff:<id>`), or the IP for anonymous calls, so customers behind one NAT do not share a budget.
   - `RATE_LIMIT_MAX` (default 300) for every endpoint. `POST /appointments` uses the stricter `BOOKING_RATE_LIMIT_MAX` (default 20 per customer).
   - Over the limit: `429 TOO_MANY_REQUESTS` with `Retry-After`, in the standard error envelope.
   - `/health` and `/metrics` are never limited. `RATE_LIMIT_ENABLED=false` disables limiting, for example to observe the lock layers in `make race`.
2. **Security headers** with `helmet` defaults. Swagger UI loads only external scripts, so the default CSP works.
3. **Database timeouts** on the pool:
   - `statement_timeout` = `DB_STATEMENT_TIMEOUT_MS` (5 s);
   - `connectionTimeoutMillis` = `DB_CONNECTION_TIMEOUT_MS` (3 s);
   - `idle_in_transaction_session_timeout` = 2 × the statement timeout.

   Timeouts, lock timeouts, an exhausted pool and "too many connections" map to `503 SERVICE_UNAVAILABLE` with `Retry-After`, logged at warn level. The transaction was rolled back, so a retry is safe.

## Consequences

- Abusive or runaway clients are cut off before any lock or query, and overload degrades into fast, retryable 503s instead of growing latency.
- Throttler counters are kept in process memory. With N instances the effective limit is up to N × the configured value. A shared store (Redis) is the upgrade path when scaling out. The precise per-customer limit is not a business rule, so this does not affect correctness.
- The per-endpoint window means a client can spend the budget of each endpoint separately. That is acceptable as abuse protection, but it is not a quota system.
- Two new runtime dependencies: `@nestjs/throttler`, `helmet`.
- Tested in `test/hardening.int-spec.ts`:
  - 429 with `Retry-After`, and the limit is per customer rather than per IP;
  - exempt endpoints are never limited;
  - security headers are set;
  - the statement timeout is applied to pooled connections;
  - a booking blocked on a database lock returns 503 and leaves no row.
