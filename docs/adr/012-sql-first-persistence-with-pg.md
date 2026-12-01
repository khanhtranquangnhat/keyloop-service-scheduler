# DEC-012: SQL-First Persistence with `pg`

**Status:** Accepted

## Context

The critical rules depend on PostgreSQL-specific features: `tstzrange`, GiST exclusion constraints, partial predicates, composite foreign keys, and conditional `INSERT ... SELECT`.

## Decision

Use the `pg` driver with explicit, parameterised SQL and plain versioned `.sql` migrations instead of an ORM.

## Consequences

- Constraints are visible and reviewable in the migrations.
- Constraint-violation errors (`23P01`, `23503`) map directly to domain errors by constraint name.
- There is slightly more boilerplate for simple reads.
