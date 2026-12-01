# Architecture Decision Records

One file per decision. An accepted ADR is **not edited** to change its meaning. A new ADR is added instead, and the old one gets `**Status:** Superseded by DEC-NNN` (or `Amended by`). Use [`_template.md`](_template.md) for new records.

| ID | Decision | Status |
|---|---|---|
| [DEC-001](001-vehicle-as-an-independent-domain-entity.md) | Vehicle as an independent domain entity (many-to-many with Customer) | Accepted |
| [DEC-002](002-service-as-the-primary-bookable-unit.md) | Service as the primary bookable unit | Accepted |
| [DEC-003](003-skill-based-technician-qualification.md) | Skill-based technician qualification | Accepted, amended by DEC-017 |
| [DEC-004](004-automatic-service-bay-assignment.md) | Automatic service bay assignment | Accepted |
| [DEC-005](005-time-based-scheduling-with-half-open-intervals.md) | Half-open `[start, end)` scheduling intervals | Accepted, amended by DEC-009 |
| [DEC-006](006-modular-monolith-instead-of-microservices.md) | Modular monolith instead of microservices | Accepted |
| [DEC-007](007-redis-slot-locks-as-a-pre-filter-postgresql-as-the-guarantee.md) | Redis slot locks as a pre-filter, PostgreSQL as the guarantee | Accepted |
| [DEC-008](008-prevent-overlapping-appointments-for-the-same-vehicle.md) | No overlapping appointments for the same vehicle | Accepted |
| [DEC-009](009-30-minute-scheduling-unit.md) | 30-minute scheduling unit | Accepted |
| [DEC-010](010-deterministic-late-check-in-rejection.md) | Deterministic late check-in rejection | Accepted |
| [DEC-011](011-mocked-token-based-authentication.md) | Mocked token-based authentication | Accepted |
| [DEC-012](012-sql-first-persistence-with-pg.md) | SQL-first persistence with `pg` | Accepted |
| [DEC-013](013-ordered-advisory-locks-around-the-booking-insert.md) | Ordered advisory locks around the booking insert | Accepted |
| [DEC-014](014-local-log-aggregation-with-loki-and-grafana.md) | Local log aggregation with Loki and Grafana | Accepted |
| [DEC-015](015-api-hardening-rate-limits-security-headers-and-database-timeouts.md) | API hardening: rate limits, security headers and database timeouts | Accepted |
| [DEC-016](016-eligibility-re-checked-inside-the-booking-insert.md) | Eligibility re-checked inside the booking INSERT | Accepted |
| [DEC-017](017-optional-technician-selection-with-automatic-assignment.md) | Optional technician selection with automatic assignment | Accepted |
