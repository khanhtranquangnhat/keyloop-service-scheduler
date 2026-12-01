# DEC-004: Automatic Service Bay Assignment

**Status:** Accepted

## Context

A Dealership may have multiple Service Bays.

In the MVP, all Service Bays are considered interchangeable and capable of performing every Service.

Allowing Customers to select a Service Bay would expose an operational detail without providing meaningful customer value.

## Decision

The system automatically assigns one available Service Bay when confirming an Appointment.

Customers select a qualified Technician but do not select a Service Bay.

All Service Bays belonging to the same Dealership are treated as interchangeable in the MVP.

## Consequences

- Customers interact with a simpler booking flow.
- Service Bay assignment remains an internal scheduling responsibility.
- The system must verify Service Bay availability before confirming an Appointment.
- Future specialized Bays may require capability-based matching and changes to the assignment rules.
