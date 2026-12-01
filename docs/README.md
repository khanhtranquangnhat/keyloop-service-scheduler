# Documentation Map

| Document | Purpose | Changes when |
|---|---|---|
| [requirements.md](requirements.md) | **Source of truth for business behaviour**: actors, FR-xxx, BR-xxx, assumptions, open questions | Business rules change |
| [system-design.md](system-design.md) | Architecture, components, data flow, technology, observability, GenAI usage (the assessment's System Design Document) | Architecture changes |
| [adr/](adr/README.md) | One file per architecture decision (DEC-xxx), immutable once accepted | A significant technical choice is made |
| [specs/](specs/_template.md) | One spec per **new** feature, written before coding | A new feature starts |
| [future-considerations.md](future-considerations.md) | Ideas outside MVP scope (FC-xxx) | Ideas are discovered or promoted to a spec |
| [api/openapi.json](api/openapi.json) | API contract **generated from code** (`npm run openapi`), checked by a test | Any endpoint or DTO changes |

## Single Source of Truth Rules

1. A business rule is written once, in `requirements.md`, with an ID. Everything else references the ID.
2. A technical decision is written once, as an ADR. The design summarises it and links to it.
3. The API contract comes from code. Docs show examples only.
4. A rule not reflected in a test is not considered implemented.

## What to Read for a Task (humans and AI agents)

| Task | Read |
|---|---|
| Any task | [`../AGENTS.md`](../AGENTS.md), this file |
| Change booking, availability or lifecycle rules | `requirements.md` §4–5, system-design §6–7, DEC-005/007/009/010/013 |
| Touch persistence or constraints | system-design §3, DEC-012/013, `db/migrations/` |
| Change concurrency or locking | system-design §7, DEC-007/013, `test/concurrency.int-spec.ts` |
| Change auth or access | BR-013b, BR-015, DEC-011 |
| Build a new feature | the related FC-xxx entry, then write `specs/<feature>.md` from the template |
| Add an architectural choice | `adr/_template.md` |
