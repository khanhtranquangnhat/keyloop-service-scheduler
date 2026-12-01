# Keyloop Unified Service Scheduler (Scenario A)

A backend service that replaces manual booking of vehicle service appointments across multiple dealerships. A customer requests a service for a vehicle at a dealership and time. The system checks, for the **entire service duration**, that a **qualified technician** and a **service bay** are free, then persists a confirmed appointment that links customer, vehicle, technician, and bay.

**Implemented layer:** backend (NestJS + PostgreSQL + Redis). The client is mocked by an OpenAPI/Swagger UI, cURL examples, and the HTTP integration test harness.

| Document | Content |
|---|---|
| [docs/system-design.md](docs/system-design.md) | Architecture diagram, components, data flow, technology choices, observability, concurrency design, GenAI usage in design |
| [docs/requirements.md](docs/requirements.md) | Business rules (BR-xxx), functional requirements, assumptions, open questions |
| [docs/adr/](docs/adr/README.md) | Architecture decisions, one file each (DEC-001…DEC-017) |
| [docs/future-considerations.md](docs/future-considerations.md) | Out-of-scope ideas (FC-001…FC-007) |
| [docs/api/openapi.json](docs/api/openapi.json) | API contract generated from code (`npm run openapi`) |
| [docs/README.md](docs/README.md) | Documentation map: what to read for which task |
| [AGENTS.md](AGENTS.md) | Rules given to AI coding agents |

---

## Quick Start (Docker)

Requirements: Docker Desktop. With `make` installed, there are shortcuts (`make help` lists them all):

```bash
make start       # build + start API, PostgreSQL, Redis; wait for /health; load demo data
make start-obs   # same, plus logs (Loki + Grafana on :3001) and traces (Jaeger on :16686)
make stop        # stop containers, keep database data
make reset       # wipe database and log volumes, start fresh
make test        # unit + integration/concurrency tests
make clear       # after review: remove containers, volumes, images, test leftovers, node_modules, dist
```

**See the race protection live** ([scripts/race-demo.sh](scripts/race-demo.sh)):

- `make race` fires 50 simultaneous bookings from two customers for the same technician and slot. Exactly one gets 201. `make race N=15` sends 15 per customer instead of 25.
- `make race-bay` has three customers book three different technicians in London at the same slot. There are only two bays, so exactly two get 201 and one gets `NO_SERVICE_BAY_AVAILABLE`.
- The output shows the error codes and how many locks Redis refused, per resource (`slot_lock_contention_total`). Run `make redis-monitor` in a second terminal to watch the Lua lock script.
- Run again after `SLOT_LOCKS_ENABLED=false make start` to see PostgreSQL alone enforce the same result.
- The per-customer booking rate limit (20/min, DEC-015) stops part of the burst with 429 before any lock is taken. Start with `RATE_LIMIT_ENABLED=false` to watch only the lock layers.

**Try the API with Postman:** import [postman/keyloop-scheduler.postman_collection.json](postman/keyloop-scheduler.postman_collection.json) and run the collection. The step-by-step test flow is in [postman/README.md](postman/README.md).

Without `make`:

```bash
docker compose up -d --build
docker compose exec api node dist/infrastructure/database/db.cli.js seed   # demo data
```

- API: http://localhost:3000
- Swagger UI / OpenAPI: http://localhost:3000/docs (JSON at `/docs/openapi.json`)
- Metrics: http://localhost:3000/metrics, health at `/health`
- Optional logs and tracing (DEC-014): `OTEL_ENABLED=true docker compose --profile observability up -d`. Grafana at http://localhost:3001 has the "Keyloop API logs" dashboard (filter by level, search by correlation ID). Jaeger is at http://localhost:16686.

Migrations run automatically on start (`RUN_MIGRATIONS=true`).

## Local Development (without Docker for the API)

Requirements: Node.js ≥ 20, plus PostgreSQL 16 and Redis 7 (e.g. `docker compose up -d postgres redis`).

```bash
npm ci
cp .env.example .env          # then export the variables, or set them in your shell
npm run build
npm run seed                  # applies migrations and loads demo data
npm start                     # or: npm run start:dev (ts-node)
```

## Running the Tests

```bash
npm run test:unit   # 61 unit tests - pure scheduling domain and error classification, no infrastructure
npm run test:int    # 112 integration + concurrency tests - real PostgreSQL & Redis via Testcontainers (Docker required)
npm test            # both
npm run openapi     # regenerate docs/api/openapi.json (a test fails if it is stale)
powershell -File scripts/mutation-check.ps1   # break 5 critical rules one by one; every one must be CAUGHT
```

**Mutation check** (last run, all caught):

| Deliberate bug | Result |
|---|---|
| Drop the vehicle exclusion constraint (BR-012a) | CAUGHT: 3 tests fail |
| Skip the lead-time check (BR-007) | CAUGHT: 1 test fails |
| Allow check-in at exactly start + 30 min (BR-013a) | CAUGHT: 1 test fails |
| Remove the ordered advisory locks (DEC-013) | CAUGHT: concurrency test fails |
| Let staff act on other dealerships (BR-015) | CAUGHT: 2 tests fail |

The integration tests start `postgres:16-alpine` and `redis:7-alpine` containers automatically. Set `TEST_LOG_LEVEL=error` to see application logs during a test run.

| Suite | What it proves |
|---|---|
| `src/appointments/domain/*.spec.ts` | 30-minute grid in local time (incl. UTC+05:45), 1-hour lead time boundary, operating/working window fit, midnight crossing, BST/GMT, DST gap, half-open overlap, availability generation, status machine, check-in window |
| `test/booking.int-spec.ts` | Happy path, bay auto-assignment, back-to-back, every 422/409/404/401/403/400 case, historical end-time stability, and **database-level** guarantees: exclusion constraints and composite FKs rejecting direct SQL inserts |
| `test/concurrency.int-spec.ts` | 20 parallel bookings for one technician give exactly 1 success. Bay exhaustion, same-vehicle race, and 5 rounds of mixed cross-resource load, **each run with and without Redis** |
| `test/lifecycle.int-spec.ts` | Check-in window, completion, terminal statuses, actor permissions, idempotent No-show sweep, check-in vs No-show race |
| `test/availability.int-spec.ts` | Slots respect hours, skills, bookings, bays, lead time, closed days |
| `test/vehicles-history.int-spec.ts` | Vehicle registration/VIN de-duplication, service history owned by the vehicle, access rules |
| `test/slot-lock.int-spec.ts` | Redis locks: atomic all-or-nothing, owner-only release, TTL, fail-open when Redis is down |
| `test/auto-assignment.int-spec.ts` | Booking without a technician (BR-010a): least-loaded eligible technician, skips busy or off-shift ones, `NO_TECHNICIAN_AVAILABLE`, and concurrent bursts (Redis on and off) giving distinct technicians and bays with no overlaps |
| `test/booking-eligibility.int-spec.ts` | The booking INSERT itself rejects an unassociated vehicle, inactive or unqualified technician, inactive service or bay, including a technician deactivated after the application read it (DEC-016) |
| `test/hardening.int-spec.ts` | 429 + `Retry-After` per customer (not per IP), exempt health/metrics, security headers, statement timeout, and 503 instead of 500 when a booking times out on a database lock (DEC-015) |

---

## API Walkthrough (cURL)

Demo ids come from [db/seed.sql](db/seed.sql). The London dealership is open Mon–Sat 08:00–18:00, and technicians work 08:00–17:00. Set `DAY` to a future Monday–Saturday. The times below are UTC, which equals London time in winter (GMT); during British Summer Time, subtract one hour.

```bash
API=http://localhost:3000
DAY=2026-12-15                                  # replace with a future Monday–Saturday
D=10000000-0000-4000-8000-000000000001          # Keyloop Motors London (Europe/London)
OIL=30000000-0000-4000-8000-000000000001        # Oil change, 60 min
ALICE=40000000-0000-4000-8000-000000000001      # qualified for oil
ANNA_CAR=70000000-0000-4000-8000-000000000002   # Anna's BMW

# 1. Get tokens (mocked identity provider, dev only)
ANNA=$(curl -s -X POST $API/auth/dev-token -H 'Content-Type: application/json' \
  -d '{"role":"customer","subjectId":"60000000-0000-4000-8000-000000000001"}' | jq -r .accessToken)
STAFF=$(curl -s -X POST $API/auth/dev-token -H 'Content-Type: application/json' \
  -d "{\"role\":\"staff\",\"subjectId\":\"80000000-0000-4000-8000-000000000001\",\"dealershipId\":\"$D\"}" | jq -r .accessToken)

# 2. Browse
curl -s $API/dealerships -H "Authorization: Bearer $ANNA"
curl -s "$API/dealerships/$D/technicians?serviceId=$OIL" -H "Authorization: Bearer $ANNA"
curl -s $API/me/vehicles -H "Authorization: Bearer $ANNA"

# 3. Availability for a local date
curl -s "$API/dealerships/$D/availability?serviceId=$OIL&date=$DAY" -H "Authorization: Bearer $ANNA"

# 4. Book with a chosen technician (customerId comes from the token; the service bay is assigned by the server)
curl -s -X POST $API/appointments -H "Authorization: Bearer $ANNA" -H 'Content-Type: application/json' \
  -d "{\"dealershipId\":\"$D\",\"vehicleId\":\"$ANNA_CAR\",\"serviceId\":\"$OIL\",\"technicianId\":\"$ALICE\",\"startAt\":\"${DAY}T09:00:00Z\"}"
# -> 201 {"id":"…","status":"Scheduled","serviceBayId":"…","startAt":"<DAY>T09:00:00.000Z","endAt":"<DAY>T10:00:00.000Z",…}

# 5. Same request again -> 409 {"error":{"code":"VEHICLE_ALREADY_BOOKED",…},"correlationId":"…"}
#    (the same vehicle is already booked; another customer's vehicle with Alice at that time gets TECHNICIAN_UNAVAILABLE)

# 4b. Or let the system pick the technician: omit technicianId (BR-010a, least-loaded free technician)
curl -s -X POST $API/appointments -H "Authorization: Bearer $ANNA" -H 'Content-Type: application/json' \
  -d "{\"dealershipId\":\"$D\",\"vehicleId\":\"$ANNA_CAR\",\"serviceId\":\"$OIL\",\"startAt\":\"${DAY}T11:00:00Z\"}"
# -> 201 {…,"technicianId":"<assigned>",…}; when nobody qualified is free -> 409 NO_TECHNICIAN_AVAILABLE

# 6. Lifecycle (staff); APPT=<id from step 4>
curl -s -X POST $API/appointments/$APPT/check-in -H "Authorization: Bearer $STAFF"   # from start-60min to start+30min
curl -s -X POST $API/appointments/$APPT/complete -H "Authorization: Bearer $STAFF"
curl -s $API/vehicles/$ANNA_CAR/service-history -H "Authorization: Bearer $ANNA"
```

Error responses always look like `{"error":{"code","message","details?"},"correlationId"}`. The full code-to-HTTP mapping is in [system-design.md §5.3](docs/system-design.md).

---

## Design Highlights

- **Modular monolith** (DEC-006). One transaction boundary lets PostgreSQL enforce every booking invariant. Module boundaries (`dealerships`, `customers`, `appointments`) remain extraction seams.
- **Correctness in the database:**
  - Three GiST **exclusion constraints** over `tstzrange(start_at, end_at, '[)')` for technician, bay, and vehicle, active only for `Scheduled`/`Checked-in`.
  - **Composite foreign keys** enforce that service, technician, and bay belong to the appointment's dealership.
  - Eligibility (customer–vehicle association, active technician with the skill, active service and bay) is re-checked **inside the INSERT** with `FOR SHARE` row locks (DEC-016).
- **Redis slot locks as a pre-filter** (DEC-007). They are atomic multi-key Lua, keyed by absolute slot instant, with owner-token release and fail-open behaviour. They reject burst losers before PostgreSQL but are never relied on for correctness.
- **Deadlock-free under contention** (DEC-013). Ordered `pg_advisory_xact_lock` on technician, bay, and vehicle around the insert. This was found by the concurrency tests.
- **Time:** instants are stored as `TIMESTAMPTZ`. Business rules (grid, opening/working hours, weekday) are evaluated in the dealership's IANA timezone with Luxon. An injectable `Clock` makes time-dependent rules testable.
- **Deterministic lifecycle:** every status change is a conditional `UPDATE … WHERE status = …`, so check-in and the No-show job cannot both win. The No-show job is idempotent and multi-instance safe.

## Project Structure

```text
src/
  appointments/            booking, availability, lifecycle, no-show job, history
    domain/                pure scheduling rules (unit tested)
  dealerships/             dealership, services, technicians, bays (read model)
  customers/               customers, vehicles, associations
  auth/                    JWT guard, roles, dev token issuer
  infrastructure/          database (pool, migrator, CLI), redis (slot locks), metrics
  common/                  domain errors, error filter, clock
  app.module.ts, app.setup.ts, main.ts, tracing.ts
db/migrations/             versioned SQL (all constraints live here)
db/seed.sql                demo data
test/                      integration + concurrency tests, Testcontainers harness
docs/                      requirements, system design, decisions
observability/             Alloy, Grafana provisioning and dashboard (DEC-014)
postman/                   Postman collection and test flow
```

## Assumptions and Known Limitations

The main assumptions are in [requirements.md](docs/requirements.md) v0.8 and [system-design.md §1.2](docs/system-design.md): a 30-minute scheduling unit, a check-in window of −60/+30 minutes, staff scoped to one dealership, and no overlapping bookings for the same vehicle.

The limitations are:

- Reference data (dealerships, services, technicians, bays, hours) is seeded. Admin CRUD endpoints are out of scope.
- One working window per technician per weekday. No breaks, holidays, or leave.
- Availability does not consider the vehicle's own existing bookings. Booking does.
- Authentication is mocked (`POST /auth/dev-token`, disabled unless `AUTH_DEV_TOKENS_ENABLED=true`).
- Open questions OQ-001…OQ-008 remain for the business to resolve.

---

## AI Collaboration Narrative

### Strategy: documents first, agent second

I treated the AI as a fast, tireless, and sometimes overconfident engineer, and I gave it the same scaffolding I would give a new team member:

1. **Requirements before code.** Through brainstorming sessions with AI assistants, I turned the three Scenario A bullet points into explicit business rules, a lifecycle, and *open questions*. I also explored future scenarios (warranty, bundles, waiting lists, agents, overruns, deposits). I recorded them as future considerations so they shaped the domain model (for example, Vehicle as an independent entity with many-to-many customers) without leaking into MVP scope.
2. **A contract for the agent.** [AGENTS.md](AGENTS.md) defines document authority (requirements > design > code), mandatory TDD, "no mocks as proof of database guarantees", and "never claim a test passed unless it ran".
3. **Human-owned decisions.** The AI proposed options and trade-offs, and I made the calls: monolith over microservices, keeping Redis as a pre-filter, banning same-vehicle overlaps, rejecting late check-ins, and JWT mocking. Each decision is written down with its rationale (DEC-006…DEC-011).

### Verification: how I kept the AI honest

- **Adversarial review of AI drafts.** I asked the agent to critique the earlier microservices design against the requirements. It found real flaws: a shared database without cross-service FKs, fragile shift-relative Redis keys, a missing bay-retry algorithm, a same-vehicle double-booking gap, and a late check-in race. Each one became a requirement or a decision.
- **Test-first, then proof that the tests have teeth.** The domain unit tests were written first and run red before the implementation existed. The integration tests were also written before the modules, but in one batch rather than one rule at a time, so some of them were never observed failing. To close that gap, a mutation check deliberately breaks five critical rules (constraint, lead time, check-in boundary, advisory locks, staff scope). Every mutation is caught. 61 unit tests cover the scheduling domain, including time-zone edge cases (UTC+05:45, BST, a DST gap) that are easy to get subtly wrong.
- **Real infrastructure for real guarantees.** The integration tests run against PostgreSQL and Redis containers. Some tests bypass the application and insert directly with SQL, to prove that the constraints, and not just the code, reject double bookings and cross-dealership resources.
- **The tests caught the AI.** The first implementation passed the simple concurrency tests but intermittently returned **HTTP 500** under mixed load. Logs showed PostgreSQL `deadlock detected`: inserts that conflicted on different exclusion constraints were waiting on each other. The agent's first instinct was to retry, which was not reliable. The root-cause fix was ordered advisory locks (DEC-013). I accepted it only after the suite passed repeatedly, with Redis on and off. I also strengthened the test (5 rounds, an assertion that prints unexpected responses) so this class of bug cannot silently return.
- **End-to-end check.** After the tests, the stack was run with Docker Compose and exercised over HTTP: availability, booking, a 409 on the same slot, a 401 without a token, metrics, and OpenAPI.
- **Load test, then hardening.** I had the agent fire 10,000 simultaneous bookings at one technician and slot. Correctness held (one winner, no 5xx), but draining the burst took minutes. That evidence, not a guess, led to rate limits, database timeouts, and 503 instead of 500 (DEC-015), and to re-checking eligibility inside the INSERT (DEC-016).
- **Pushing back on the AI.** Two examples. The agent proposed caching reference data and accepting a short stale window; I rejected that, because an update must invalidate the cache at once. It also proposed taking the bay lock earlier; I pointed out that the bay is not known until the bay loop runs. The automatic technician assignment (DEC-017) came from my own analogy: at a hospital you may choose the doctor, but the hospital assigns the room.
- **Reading the code myself.** Before submitting, I walked through the code with the agent as a tutor and had it quiz me. That review found a No-show query that could not use its index (`start_at + 30 min <= now`). My first fix had the sign wrong; the integration tests failed at once, and the corrected query was confirmed with `EXPLAIN ANALYZE`.

### Ownership of final quality

- Every non-trivial choice is traceable from requirement to decision to code to test.
- Correctness never depends on the AI's reasoning being right. It depends on database constraints that the tests attack directly.
- Where the AI's output was plausible but unproven (lock retry, "Redis prevents double booking"), I required evidence or rejected it.
