# AGENTS.md

## 1. Purpose

This file defines the working rules and engineering standards for AI agents contributing to this project.

The goal is to produce a maintainable, reliable solution that satisfies the approved requirements without introducing unnecessary complexity.

All changes must be consistent with the project's documentation and existing architectural decisions.

## 2. Documentation Authority

Before implementing a feature or modifying existing behavior, read the relevant project documentation.

Use the following rules when documentation or implementation appears inconsistent:

1. Approved project documentation takes precedence over assumptions inferred from the current code.
2. `requirements.md` is the source of truth for business requirements and expected behavior.
3. `system-design.md` is the source of truth for the approved architecture, domain model, and technical design.
4. `docs/adr/` records explicit technical decisions (one file per decision, DEC-NNN) and their rationale. A newer approved technical decision supersedes an older technical decision; accepted ADRs are not rewritten, they are superseded.
   - `docs/README.md` maps each kind of task to the documents to read. Read it first.
   - New features start with a spec in `docs/specs/` (from `_template.md`) before any code.
   - `docs/api/openapi.json` is generated from code (`npm run openapi`); never edit it by hand.
5. If a technical decision changes business behavior or a business rule, update `requirements.md` as well.
6. Open questions are not considered resolved until the resolution is explicitly documented and approved.

Do not silently change requirements, architecture, or established decisions during implementation.

If documentation is incomplete, ambiguous, or contradictory:

- Identify the issue.
- Explain its impact.
- Propose a solution.
- Wait for clarification when the issue affects business behavior or a significant architectural decision.

Do not invent requirements to fill gaps.

## 3. Working Principles

### 3.1 Keep It Simple

- Prefer the simplest design that satisfies the approved requirements.
- Avoid speculative features and premature abstractions.
- Do not introduce additional layers, interfaces, design patterns, or dependencies without a concrete reason.
- Avoid overengineering for hypothetical future requirements.
- Prefer readable, explicit code over clever or overly generic implementations.

### 3.2 Respect Existing Architecture

- Follow the architecture and module boundaries defined in `system-design.md`.
- Keep business logic out of controllers, transport handlers, and infrastructure-specific code.
- Keep responsibilities clear and avoid unnecessary coupling.
- Do not introduce microservices, distributed infrastructure, or additional architectural patterns unless explicitly approved.

### 3.3 Make Focused Changes

- Implement only what is necessary for the current task.
- Avoid unrelated refactoring or formatting changes.
- Do not modify public interfaces or existing behavior without understanding the impact.
- Reuse existing utilities and patterns when they are appropriate.

### 3.4 Be Explicit About Trade-offs

When multiple implementation approaches are reasonable:

- Explain the relevant trade-offs.
- Prefer the approach with the least complexity that meets the requirements.
- Document significant architectural decisions as a new ADR in `docs/adr/` (from `_template.md`) and add it to `docs/adr/README.md`.
- Do not create an ADR for every minor implementation choice.

## 4. Test-Driven Development

Follow the Red-Green-Refactor cycle:

1. **Red:** Write a test that describes the expected behavior and confirm that it fails for the intended reason.
2. **Green:** Implement the minimum code necessary to make the test pass.
3. **Refactor:** Improve the implementation while keeping all tests passing.

Testing requirements:

- Write tests for business rules and important edge cases.
- Cover successful flows, validation failures, and expected error scenarios.
- Test boundary conditions, especially date/time calculations and resource availability.
- Prefer testing observable behavior over implementation details.
- Do not weaken or remove tests merely to make an implementation pass.
- Do not use mocks as a substitute for testing critical database constraints or concurrency guarantees.

### 4.1 Concurrency Testing

Resource allocation and booking are concurrency-sensitive operations.

Tests for critical booking flows must verify behavior using the actual persistence mechanism defined in `system-design.md`.

At minimum, verify that:

- Multiple concurrent requests attempting to reserve overlapping intervals for the same exclusive resource cannot all succeed.
- At most one conflicting booking is accepted.
- Rejected requests return the expected conflict or business error.
- Database integrity remains valid after concurrent execution.

Unit tests and mocked repositories alone are insufficient to prove database-level concurrency correctness.

## 5. Non-Negotiable Domain Guardrails

The following rules protect important domain invariants. Their detailed implementation must follow the approved requirements and system design.

### 5.1 Time and Scheduling

- Follow the approved timezone strategy. Do not mix local dealership time and UTC implicitly.
- Follow the approved interval convention consistently across availability checks, booking validation, and persistence.
- Ensure that an appointment fits entirely within the applicable operating and working schedules.
- Do not assume that an availability result guarantees a resource will still be available when a booking is submitted.
- Revalidate resource availability when confirming a booking.

### 5.2 Appointment Data Integrity

- An appointment must retain the relevant resource associations and scheduling information required by the approved domain model.
- Historical appointment duration and end time must remain stable when service configuration changes.
- Do not dynamically recalculate historical appointment values from mutable configuration.
- Enforce critical booking and resource-allocation invariants at the persistence level, not only through application-level checks.

### 5.3 Resource Allocation

- A resource must not be assigned to conflicting appointments when the domain defines that resource as exclusive during the booking interval.
- Availability checks and booking confirmation must use consistent scheduling rules.
- Never rely solely on an application-level check followed by an insert when concurrent requests can violate the same invariant.
- The database-level protection mechanism must follow the approved technical design.

Do not independently introduce a different scheduling rule or persistence strategy without updating the relevant documentation and obtaining approval.

## 6. Coding Standards

- Use the language, framework, and conventions established by the project.
- Prefer clear naming that communicates business intent.
- Keep functions and classes focused on a single responsibility.
- Validate external input at application boundaries.
- Handle errors explicitly and consistently.
- Avoid swallowing exceptions or returning misleading success responses.
- Avoid unnecessary comments. Explain non-obvious business rules and technical constraints where useful.
- Keep configuration outside business logic.
- Do not hardcode secrets, credentials, or environment-specific values.
- Follow the project's established logging and observability conventions.
- Keep dependencies minimal and justify new dependencies before introducing them.

## 7. Change Management

Before making changes:

1. Understand the relevant requirements and existing implementation.
2. Identify affected modules, interfaces, and tests.
3. Check whether the change conflicts with an existing architectural decision.
4. Identify potential impacts on data integrity, concurrency, and backward compatibility.

When a change affects documented behavior or design:

- Update the relevant documentation.
- Update or add technical decisions when the change introduces a significant architectural choice.
- Keep requirements, system design, decisions, implementation, and tests consistent.

Do not silently:

- Change business rules.
- Change API contracts.
- Introduce new domain concepts.
- Change persistence guarantees.
- Add infrastructure or dependencies.
- Expand the scope of the task.

If a task reveals a necessary but undocumented decision, surface it before proceeding.

## 8. Definition of Done

A task is complete only when:

- The implementation satisfies the approved requirements.
- The implementation follows the approved system design and technical decisions.
- Relevant tests have been added or updated.
- All applicable tests pass.
- Critical data integrity and concurrency guarantees have been verified at the appropriate level.
- Error handling and validation are covered.
- No unrelated changes or unnecessary dependencies have been introduced.
- Relevant documentation has been updated.
- The final summary clearly states:
  - What changed.
  - Important implementation details.
  - Tests executed and their results.
  - Known limitations or unresolved issues.

Never claim that a test passed, a feature works, or a requirement is satisfied unless it has actually been verified.