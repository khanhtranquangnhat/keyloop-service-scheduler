# SPEC: Automatic Technician Assignment

**Status:** Implemented
**Related:** DEC-003 (amended by DEC-017), DEC-004, DEC-007, DEC-013, DEC-016
**Requirements touched:** FR-007, BR-010, §3.5 Technician. New: BR-010a, error `NO_TECHNICIAN_AVAILABLE`

## 1. Goal

A Customer can book by giving only dealership, vehicle, service and desired time, which is how the assessment states Core Requirement 1. The system then assigns a qualified, available Technician, the same way it already assigns a Service Bay.

A Customer who wants a specific Technician can still choose one. The model is booking a hospital appointment: you choose the department and optionally the doctor, and the hospital assigns the room.

## 2. Scope

- In scope:
  - `technicianId` becomes **optional** in `POST /appointments`.
  - When it is omitted, the system assigns a Technician by the policy in BR-010a.
  - New 409 error `NO_TECHNICIAN_AVAILABLE`.
  - Concurrency protection for the new path.
  - Updated docs, OpenAPI and Postman flow.
- Out of scope:
  - Changing the assigned Technician later (reassignment or rescheduling).
  - Customer-specific preferences such as "my last technician".
  - Skill levels.
  - Changes to availability search. It already accepts an optional `technicianId` and lists the qualified free Technicians per slot.

## 3. New or Changed Business Rules

| ID | Rule | Change to requirements.md |
|---|---|---|
| FR-007 | The Customer selects dealership, vehicle, service and start time. Selecting a preferred Technician is **optional**. | Amend: the Technician bullet becomes optional |
| §3.5 | Customers *may* select a preferred Technician; otherwise one is assigned. | Amend |
| BR-010a | **Automatic Technician assignment.** If no Technician is selected, the system assigns one that satisfies BR-010: belongs to the Dealership, is active, holds the Service's Skill, the whole interval fits their working hours, and they are free for the whole interval. Among the eligible Technicians it picks the one with the **fewest booked minutes on that local date** (active appointments: Scheduled, Checked-in). Ties are broken **at random**. If the chosen Technician is taken concurrently, the next one in that order is tried. | Add |
| BR-010b | If no eligible Technician remains, the booking is rejected with `NO_TECHNICIAN_AVAILABLE` (409). A selected Technician who is busy keeps returning `TECHNICIAN_UNAVAILABLE` (409). | Add |

All other booking rules apply unchanged to both paths: BR-006 grid, BR-007 lead time, BR-008/009 hours, BR-011 bay, BR-012/012a overlap.

## 4. API Contract

`POST /appointments`. The body is the same as today, except that `technicianId` is now optional:

```json
{ "dealershipId": "…", "vehicleId": "…", "serviceId": "…", "startAt": "2026-12-01T09:00:00Z" }
```

- 201: same response as today. `technicianId` holds the **assigned** Technician.
- 409 errors:
  - `NO_TECHNICIAN_AVAILABLE` (new, automatic path);
  - `TECHNICIAN_UNAVAILABLE` (selected path);
  - `NO_SERVICE_BAY_AVAILABLE`;
  - `VEHICLE_ALREADY_BOOKED`.
- 422 errors are unchanged. `TECHNICIAN_NOT_IN_DEALERSHIP` and `TECHNICIAN_NOT_QUALIFIED` only occur on the selected path.
- Validation: `technicianId`, if present, must be a UUID.

## 5. Data and Persistence

No schema change. The appointment row already stores `technician_id`. Invariants stay enforced by the database:
- technician exclusion constraint (no overlap);
- composite FK (same dealership);
- DEC-016 conditional INSERT (active, qualified).

The assignment policy is application logic. Its correctness does not depend on it, because any wrong or stale choice is rejected by the INSERT and the next candidate is tried.

## 6. Concurrency and Time

- Candidates are read once:
  - qualified;
  - active;
  - working hours that fit the interval in dealership-local time;
  - no blocking appointment in the interval;
  - booked minutes on the local date.
- Candidates are sorted by load. Ties are shuffled, which also spreads concurrent requests across Technicians.
- For each candidate, in order:
  1. Take the technician's Redis slot lock. If it is refused, skip to the next candidate.
  2. Re-check conflicts.
     - Technician busy: release the lock and move to the next candidate.
     - Vehicle busy: return `VEHICLE_ALREADY_BOOKED`.
  3. Try the free bays as today: take the bay lock, then insert under the ordered advisory locks (DEC-013).
     - An exclusion violation on the **technician** moves on to the next candidate.
     - A bay violation moves on to the next bay.
     - A vehicle violation fails the booking.
- If no bay is free for the interval at all, return `NO_SERVICE_BAY_AVAILABLE` immediately; trying other technicians cannot help.
- Without Redis (fail-open or disabled), the same loop is driven by PostgreSQL alone. Correctness never depends on Redis.
- "Local date" for load is the dealership-local date of the start time, the same rule as availability.

## 7. Test Plan (write these first)

| Level | Case | Expected |
|---|---|---|
| Unit | Order candidates by booked minutes ascending | Least-loaded first |
| Unit | Ties broken by the injected random source | Different orders for different random values, and load order is never violated |
| Integration | Book without `technicianId` | 201. The assigned technician is qualified (never the brakes-only one) |
| Integration | Alice and Bob already have bookings earlier that day | Carol, the least loaded, is assigned |
| Integration | The least-loaded technician is busy at that time | The next eligible technician is assigned |
| Integration | A qualified technician whose working hours do not cover the interval | Never assigned |
| Integration | Every qualified technician is busy at that time | 409 `NO_TECHNICIAN_AVAILABLE` |
| Integration | Every bay is busy | 409 `NO_SERVICE_BAY_AVAILABLE` |
| Integration | Vehicle already booked at an overlapping time | 409 `VEHICLE_ALREADY_BOOKED` |
| Integration | `technicianId` given | Behaviour unchanged (all existing booking tests keep passing) |
| Integration | Invalid `technicianId` | 400 `VALIDATION_FAILED` |
| Concurrency (Redis on and off) | 3 oil technicians and 3 bays; 3 simultaneous automatic bookings, different vehicles, same slot | All 3 succeed, with 3 **different** technicians and bays. No overlaps |
| Concurrency (Redis on and off) | 3 technicians, 2 bays, 12 simultaneous automatic bookings | Exactly 2 succeed. The others get 409 (`NO_SERVICE_BAY_AVAILABLE` / `NO_TECHNICIAN_AVAILABLE`). No 5xx, no overlaps |

## 8. Open Questions

| ID | Question | Blocking? |
|---|---|---|
| — | Should load count the whole local day or a rolling window? This spec says the whole local date. | No |
