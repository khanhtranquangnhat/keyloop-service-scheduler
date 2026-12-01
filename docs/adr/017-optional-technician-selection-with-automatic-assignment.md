# DEC-017: Optional technician selection with automatic assignment

**Status:** Accepted. Amends DEC-003.

## Context

Core Requirement 1 of the assessment lets a user request an appointment for "a specific vehicle, service type, and dealership at a desired time". A technician is not part of that input. Requirement 2 then asks the system to check for "a qualified Technician".

The first design (DEC-003, FR-007 v0.7) made the Customer always choose a technician. That supports customers who want their usual mechanic, but it forces everyone else to pick someone they do not care about. It is also the less natural reading of the brief.

## Options Considered

| Option | Assessment |
|---|---|
| Customer must choose (v0.7) | Simple booking path. Does not match the brief's input list. |
| System always assigns | Matches the brief, but removes a real customer need (the trusted mechanic). |
| **Optional choice, automatic by default** | Like booking a hospital visit: pick the department and optionally the doctor; the hospital assigns the room. Covers both needs. |

## Decision

- `technicianId` is optional in `POST /appointments`. When it is present, behaviour is unchanged.
- When it is absent, the system assigns a technician per BR-010a:
  - eligible technicians: active, holding the service's skill, with working hours covering the interval, and free;
  - order: fewest booked minutes on the dealership-local date, ties shuffled at random;
  - each candidate is tried with the existing protections (DEC-007 Redis slot lock, DEC-013 advisory locks, exclusion constraints, DEC-016 eligibility INSERT). A technician taken concurrently moves the request on to the next candidate.
- New error `409 NO_TECHNICIAN_AVAILABLE` when no candidate remains. `TECHNICIAN_UNAVAILABLE` keeps meaning "the technician you chose is busy".
- If no bay is free for the interval, the booking fails at once with `NO_SERVICE_BAY_AVAILABLE`.

## Consequences

- The default booking needs only what the brief lists. The response tells the Customer who was assigned.
- Work is spread across technicians. Shuffling ties also spreads simultaneous requests, so fewer of them collide.
- Redis slot locks matter **more** on this path. Every automatic request runs the same policy, so without them each collision would cost a full database round trip and a rejected INSERT.
- The assignment policy is application logic. Correctness still rests on the database: a stale or wrong choice is rejected by the constraints and the next candidate is tried.
- Tested in `test/auto-assignment.int-spec.ts`, with Redis on and off: policy, exclusions, error codes, 3 simultaneous requests getting 3 distinct technicians and bays, and a 12-request burst limited by bays with no 5xx and no overlaps.
