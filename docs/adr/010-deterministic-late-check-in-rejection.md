# DEC-010: Deterministic Late Check-in Rejection

**Status:** Accepted

## Decision

Check-in is accepted only while `now < start_at + 30 minutes` (and not earlier than `start_at - 60 minutes`), regardless of whether the No-show process has already run (BR-013a).

Both check-in and the No-show process use a single conditional `UPDATE ... WHERE status = 'Scheduled' AND <time condition>`, so a concurrent check-in and No-show cannot both succeed.

## Consequences

- The result does not depend on the 15-minute polling delay of the No-show process.
- The No-show process is idempotent and safe to run on several application instances simultaneously.
