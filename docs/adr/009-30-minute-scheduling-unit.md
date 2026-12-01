# DEC-009: 30-Minute Scheduling Unit

**Status:** Accepted (amends DEC-005)

## Decision

Service durations, Appointment start times, operating hours, and working hours are all expressed in whole 30-minute units in Dealership-local time.

Service duration has a database check `duration_minutes > 0 AND duration_minutes % 30 = 0`.

## Consequences

- An Appointment always occupies a whole number of slots, which keeps availability generation and Redis lock keys simple.
- Services that need non-multiple durations (for example, 45 minutes) must be rounded up by the Dealership. This is a business limitation accepted for the MVP.
