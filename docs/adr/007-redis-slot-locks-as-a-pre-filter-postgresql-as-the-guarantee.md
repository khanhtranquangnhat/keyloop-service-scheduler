# DEC-007: Redis Slot Locks as a Pre-filter, PostgreSQL as the Guarantee

**Status:** Accepted

## Context

Popular slots can attract bursts of concurrent booking attempts (for example, thousands of requests when a campaign opens). If every attempt reaches PostgreSQL, the losers still cost a transaction and an exclusion-constraint check.

A future deposit-payment step (FC-007) will also need a short-lived hold on a slot while payment is pending.

## Decision

Before the booking transaction, the Appointment module acquires Redis locks for every 30-minute slot that the Appointment occupies, for the Technician and then for one candidate Service Bay.

- Key format: `lock:technician:{technicianId}:{slotStartEpochMinutes}` and `lock:bay:{serviceBayId}:{slotStartEpochMinutes}`. Keys use the absolute slot start instant, not a shift-relative index, so they stay valid when schedules change and work for any timezone offset.
- All keys for one resource are acquired atomically by one Lua script: either every key is set with `NX PX ttl`, or none is. This removes partial acquisition and lock-ordering deadlocks.
- Each lock value is a per-request token. Release uses a Lua compare-and-delete, so a request never deletes another request's lock.
- TTL is a safety net for crashed processes, not the normal release path.
- A failed Technician lock is rejected with `409` without touching PostgreSQL.
- If a Service Bay lock fails, the next candidate bay is tried.

PostgreSQL exclusion constraints remain the correctness guarantee. Redis is never the only protection.

**Redis failure policy: fail-open.** If Redis is unreachable, the booking proceeds directly to PostgreSQL, a warning is logged, and a metric is incremented. Correctness is unaffected. Only the early-rejection optimisation is lost.

Vehicle overlap (BR-012a) is enforced only by PostgreSQL, because a Vehicle can be booked at Dealerships whose local slot grids may not align.

## Consequences

- Burst traffic on the same Technician and slot is mostly rejected in Redis.
- An expired lock or a Redis outage cannot create a double booking.
- The lock layer adds an infrastructure dependency and code paths that must be tested (contention, release, fail-open).
- The same lock mechanism can later become the pending-payment hold (FC-007).
