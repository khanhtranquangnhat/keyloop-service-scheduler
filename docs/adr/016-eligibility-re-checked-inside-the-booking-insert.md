# DEC-016: Eligibility re-checked inside the booking INSERT

**Status:** Accepted

## Context

Booking validates eligibility in the application first:
- the vehicle is associated with the customer (BR-003);
- the technician is active and holds the service's skill (BR-004, BR-005);
- the service is active;
- a free bay is active.

Composite foreign keys guarantee that the service, technician and bay belong to the dealership. They do **not** check `is_active` or the skill. So if a technician, service or bay is deactivated between the application's read and the INSERT, or if a future cache of reference data serves a stale copy, an ineligible appointment could be stored. Only the customer-vehicle association was re-checked inside the INSERT.

AGENTS.md §5.2 requires critical booking invariants to be enforced at the persistence level, not only by an application check followed by an insert.

## Options Considered

| Option | Assessment |
|---|---|
| Keep application checks only | Simple. A small window allows ineligible bookings, and the window grows if reference data is ever cached. |
| Database triggers on `appointments` | Also protects raw SQL inserts, but hides business rules in triggers and makes errors harder to map. |
| **Re-check everything in the single INSERT statement** | Extends the existing conditional insert (BR-003). One round trip, explicit SQL, and a precise rejection reason. |

## Decision

`AppointmentsRepository.insertIfEligible` runs one statement, after the ordered advisory locks (DEC-013):

- CTEs read the service, technician, technician skill and bay rows `FOR SHARE`, filtered by dealership and `is_active`.
- A `checks` row computes five booleans: associated, service active, technician active, qualified, bay active.
- The INSERT runs only when all five are true. The statement returns the new id, or the checks so the caller knows which one failed.

`FOR SHARE` makes a concurrent deactivation (`UPDATE … SET is_active = false`) wait for the insert transaction, or the insert wait for the update. Neither can slip in between.

Rejections map to the same API errors as the upfront checks:
- `VEHICLE_NOT_ASSOCIATED`;
- `SERVICE_NOT_OFFERED`;
- `TECHNICIAN_NOT_IN_DEALERSHIP` (inactive technician);
- `TECHNICIAN_NOT_QUALIFIED`.

An inactive bay is treated like a bay taken concurrently: the next free bay is tried.

## Consequences

- A stale application read can delay a rejection but can never create an ineligible appointment. This is the prerequisite for caching reference data later.
- The upfront application checks stay, because they give fast, specific errors without taking locks.
- `FOR SHARE` row locks are compatible with each other, so concurrent bookings do not block each other on them. Only an UPDATE of the same reference row waits.
- Tested against real PostgreSQL in `test/booking-eligibility.int-spec.ts`: each failed check is rejected without inserting, and the API is exercised with a technician deactivated after the application read it.
