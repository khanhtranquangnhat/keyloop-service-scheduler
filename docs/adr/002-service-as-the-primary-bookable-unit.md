# DEC-002: Service as the Primary Bookable Unit

**Status:** Accepted

## Context

Vehicle service operations can become complicated when considering vehicle make, model, variant, engine type, and service-specific requirements.

A Service may eventually have different durations or compatibility requirements depending on the Vehicle.

However, introducing vehicle-specific service rules in the MVP would increase domain complexity before the actual business requirements are established.

## Decision

Service is the primary bookable unit.

For the MVP:
- An Appointment contains exactly one Service.
- Each Service has one fixed duration.
- Each Service requires exactly one Skill.
- Service duration does not depend on Vehicle information.

A separate ServiceType abstraction is not introduced because it does not currently represent a distinct business concept or rule.

## Consequences

- Appointment duration is straightforward to calculate.
- Availability evaluation does not require vehicle-specific service compatibility logic.
- The domain remains small and easier to validate.
- Future support for multiple Services per Appointment, multiple required Skills, or vehicle-specific service rules may require extending the domain model.
