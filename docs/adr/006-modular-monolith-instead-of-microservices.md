# DEC-006: Modular Monolith Instead of Microservices

**Status:** Accepted (supersedes the earlier microservices draft, system design v0.4)

## Context

An earlier draft proposed three microservices (Customer & Vehicle, Dealership Management, Appointment) that share one PostgreSQL cluster, with Appointment Service reading the other services' schemas directly.

The core invariant of the product — no overlapping bookings for a Technician, Service Bay, or Vehicle, with all resources belonging to the same Dealership — is a single-database, single-transaction concern.

## Options Considered

| Option | Assessment |
|---|---|
| Microservices with shared database and cross-schema reads | Pays the full cost of distribution (network calls, timeouts, partial failures, three deployables, gateway, distributed tracing) while keeping database coupling. Cross-service foreign keys are not possible, so Dealership consistency (BR-002) could only be checked in application code. |
| Microservices with a database per service | Booking would need cross-service validation without a shared transaction. Preventing double booking would require sagas or reservations. This is disproportionate for the MVP. |
| **Modular monolith** | One deployable and one transaction boundary. Composite foreign keys and exclusion constraints enforce the invariants in PostgreSQL. Module boundaries keep a later extraction possible. |

## Decision

Build a single NestJS application organised into business modules (`customers`, `dealerships`, `appointments`, plus `auth` and shared infrastructure).

- Modules interact through exported application services, never through each other's tables in business code.
- The `appointments` module is the only writer of Appointment records.
- PostgreSQL is the single source of truth.

## Consequences

- Dealership consistency, Customer–Vehicle association, and overlap prevention are all enforced in one database transaction.
- The application is stateless and can be scaled horizontally behind a load balancer. PostgreSQL becomes the scaling limit, which is acceptable at dealership booking volumes.
- If one module later needs independent scaling, the module boundary is the extraction seam. The Appointment module is the most likely candidate.
- No API gateway is required for the MVP.
