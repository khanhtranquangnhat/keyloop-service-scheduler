# DEC-013: Ordered Advisory Locks Around the Booking Insert

**Status:** Accepted (found during concurrency testing)

## Context

The concurrency test "mixed cross-resource load" failed intermittently with HTTP 500. PostgreSQL logs showed `deadlock detected` (`40P01`).

GiST exclusion constraints check conflicts after the new index entry is inserted. Two concurrent inserts that conflict on *different* constraints can each wait for the other's uncommitted row. For example, A conflicts with B on the Service Bay while B conflicts with A on the Technician. PostgreSQL then aborts one of them after `deadlock_timeout` (1 s). Retrying did not reliably help under load, and each deadlock cost a second of latency.

## Decision

The booking insert runs in a short transaction that first takes `pg_advisory_xact_lock` on `technician:{id}`, `bay:{id}`, and `vehicle:{id}`, in globally sorted key order, and then performs the `INSERT`.

- Inserts that share any resource are serialised. Ordered acquisition makes lock cycles impossible.
- The locks are released automatically at commit or rollback.
- The exclusion constraints remain the correctness guarantee. The advisory locks only remove the deadlock failure mode.
- The mechanism lives in PostgreSQL, so it also works when Redis is disabled or unavailable.

## Consequences

- The concurrency suite (with and without Redis) passes repeatedly with no `40P01` and roughly 1 s per 5 rounds of 24 parallel requests, instead of 13 s with failures.
- Bookings for the same Technician, bay, or Vehicle are serialised for the duration of one insert (milliseconds). This is acceptable for dealership booking volumes.
- Advisory-lock keys are 64-bit hashes. A collision only causes unnecessary serialisation, never incorrect results.
