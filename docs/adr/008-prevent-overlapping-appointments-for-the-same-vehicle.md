# DEC-008: Prevent Overlapping Appointments for the Same Vehicle

**Status:** Accepted

## Decision

Add a third PostgreSQL exclusion constraint on `(vehicle_id, [start_at, end_at))` with the same blocking-status filter as the Technician and Service Bay constraints (BR-012a).

## Consequences

- Two Customers associated with the same Vehicle cannot book it twice for overlapping times, even at different Dealerships.
- The rule is enforced at the persistence level and needs no application-level coordination.
