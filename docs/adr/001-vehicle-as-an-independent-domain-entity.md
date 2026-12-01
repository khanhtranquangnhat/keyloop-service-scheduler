# DEC-001: Vehicle as an Independent Domain Entity

**Status:** Accepted

## Context

A Customer may book a service appointment for a Vehicle without necessarily being its legal owner.

A Vehicle may also be associated with multiple Customers, such as an owner, family member, driver, or authorized user.

If Vehicle information is modeled directly under Customer, the same physical Vehicle may be duplicated across multiple Customer records.

This would fragment its service history and create data consistency problems.

## Decision

Vehicle is modeled as an independent domain entity with a many-to-many relationship to Customer.

The Customer–Vehicle relationship represents an association, not necessarily legal ownership.

An Appointment references both:
- The Customer who arranges the booking.
- The Vehicle receiving the service.

Vehicle service history belongs to the Vehicle.

## Consequences

- A physical Vehicle can be associated with multiple Customers without duplicating its identity.
- Service history remains consistent regardless of which Customer books an Appointment.
- Customer–Vehicle association must be validated when creating an Appointment.
- Vehicle identification and deduplication become important, especially when VIN is unavailable.
- Future relationship types, such as Owner, Driver, or Authorized User, can be introduced without changing the fundamental relationship.
