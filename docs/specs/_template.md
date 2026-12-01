# SPEC: Feature Name

**Status:** Draft | Approved | Implemented  
**Related:** FC-xxx, DEC-xxx  
**Requirements touched:** BR-xxx, FR-xxx (link, do not copy their text)

Write a spec **before** implementing a new feature. Keep it to what an engineer (or AI agent) needs to implement and test the feature. Rules that already exist live in `requirements.md`, so reference them by ID.

## 1. Goal

One or two sentences: the user or business outcome.

## 2. Scope

- In scope: …
- Out of scope: …

## 3. New or Changed Business Rules

| ID | Rule | Change to requirements.md |
|---|---|---|
| BR-0xx | … | Add / amend |

## 4. API Contract

Endpoint, request, response, and error codes. After implementation, `docs/api/openapi.json` (generated) is authoritative.

## 5. Data and Persistence

Tables, columns, and constraints. State which invariant is enforced by the database and how.

## 6. Concurrency and Time

Races, locks, idempotency, and timezone/boundary behaviour. Skip a section only if it truly does not apply.

## 7. Test Plan (write these first)

| Level | Case | Expected |
|---|---|---|
| Unit | … | … |
| Integration | … | … |
| Concurrency | … | … |

## 8. Open Questions

| ID | Question | Blocking? |
|---|---|---|
