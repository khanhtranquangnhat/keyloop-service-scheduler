# DEC-005: Time-Based Scheduling with Half-Open Intervals

**Status:** Accepted

## Context

Appointment scheduling must account for:
- Dealership operating hours.
- Service duration.
- Technician working hours.
- Existing Technician appointments.
- Existing Service Bay appointments.
- Minimum booking lead time.

Inclusive interval boundaries could incorrectly treat back-to-back appointments as overlapping.

## Decision

The MVP uses the following scheduling rules:

- The scheduling unit is 30 minutes (amended by DEC-009).
- Appointment start times follow a 30-minute interval in Dealership-local time.
- Minimum booking lead time is one hour.
- Appointment duration is determined by the selected Service.
- Appointment intervals use the half-open convention `[start, end)`.
- An Appointment must fit entirely within Dealership operating hours and Technician working hours.
- Appointments may be scheduled back-to-back.

For example:
- Appointment A: 09:00–10:00.
- Appointment B: 10:00–11:30.

These appointments do not overlap.

## Consequences

- Back-to-back scheduling is supported without artificial gaps.
- Availability calculations use consistent interval semantics.
- Scheduling validation must consider the entire Appointment duration, not only its start time.
- Dealership-local operating hours and timezone must be considered when evaluating availability.
