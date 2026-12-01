# Keyloop Unified Service Scheduler - System Design

**Version:** 1.0  
**Status:** Approved for MVP implementation  
**Scenario:** A - The Unified Service Scheduler  
**Related documents:** [`requirements.md`](requirements.md) (v0.8), [`adr/`](adr/README.md) (DEC-001…DEC-017), [`api/openapi.json`](api/openapi.json) (generated API contract)

This document supersedes earlier design drafts (v0.3 and v0.4 microservices drafts, and a monolith sketch).

---

## 1. Overview

The Unified Service Scheduler replaces manual booking for vehicle service appointments across multiple dealerships.

A Customer chooses a Dealership, a Service, one of their Vehicles, and a start time. Choosing a Technician is optional. The system then:

1. Checks that the Appointment fits the Dealership's operating hours and the Technician's working hours.
2. Checks, for the whole service duration, that both a qualified Technician and at least one Service Bay are free.
3. Assigns the Technician, if none was chosen (least-loaded eligible Technician, BR-010a), and a Service Bay.
4. Persists a confirmed Appointment linking Customer, Vehicle, Dealership, Service, Technician, and Service Bay.

The central engineering problem is **resource-constrained booking under concurrency**: no Technician, Service Bay, or Vehicle may ever be double-booked, even under bursts of simultaneous requests.

### 1.1 Design Goals

| Goal | How it is met |
|---|---|
| Correctness under concurrency | PostgreSQL exclusion constraints are the final guarantee (§7). |
| Burst protection | Redis slot locks reject most losing requests before they reach PostgreSQL (§7.2). |
| Simplicity | A modular monolith with one database and one transaction boundary (DEC-006). |
| Testability | Pure scheduling functions, an injectable clock, and integration tests against real PostgreSQL and Redis via Testcontainers. |
| Observability | Structured logs with correlation IDs, Prometheus metrics, optional OpenTelemetry tracing (§10). |
| Future readiness | Module boundaries are extraction seams. The lock layer can later become a deposit-payment hold (FC-007). |

### 1.2 Assumptions Made for Ambiguous Requirements

The challenge brief allows reasonable assumptions when requirements are ambiguous. The assumptions below are recorded in `requirements.md` v0.8.

| Topic | Assumption |
|---|---|
| Scheduling unit | 30 minutes for start times, durations, and opening/working hours (BR-006, DEC-009). |
| Service Bays | All bays in a Dealership are interchangeable. The system picks one (DEC-004). |
| Technician choice | Optional (DEC-017). This is modelled on booking a hospital visit: you pick the department and, if you like, the doctor, and the hospital assigns the room. Without a choice, the system assigns the eligible Technician with the fewest booked minutes that day, ties at random (BR-010a). |
| Same Vehicle | A Vehicle cannot have overlapping active Appointments anywhere (BR-012a). |
| Check-in window | From `start − 60 min` until `start + 30 min` (exclusive). Late check-in is rejected (BR-013a). |
| Actors | Customer or Staff identity comes from a signed JWT. Staff are scoped to one Dealership (BR-015). |
| Working hours | One continuous window per weekday. Breaks, holidays, and leave are out of scope (OQ-003). |
| Overnight | Appointments never cross local midnight (BR-009). |
| Reference data | Dealerships, services, technicians, and bays are provisioned by seed or migration. Administrative CRUD APIs are out of scope. |

---

## 2. Architecture

### 2.1 Style: Modular Monolith

One NestJS application, one PostgreSQL database, one Redis instance.

Why not microservices (DEC-006, summarised):

- The core invariant is transactional: Technician, Bay, Vehicle, Service, and Dealership must all be checked together at the instant of insert. A single database transaction with constraints does this. Across services it would need sagas or distributed locks.
- A shared database across "microservices" would keep the coupling but add network hops, partial failures, and three deployables. Cross-service foreign keys would also become impossible, which would weaken BR-002 to application-only checks.
- A stateless monolith scales horizontally. At dealership booking volumes the bottleneck is PostgreSQL contention on hot slots, which Redis pre-filtering addresses directly.

Module boundaries are kept strict so that a later extraction (most likely of the Appointment module) is a refactoring, not a rewrite.

### 2.2 Architecture Diagram

```mermaid
flowchart TB
    Client["Client<br/>(cURL / Swagger UI / future web app)"]

    subgraph App["Keyloop Scheduler - NestJS Modular Monolith (stateless, N instances)"]
        direction TB
        HTTP["HTTP layer<br/>Controllers · DTO validation · JWT guard · error filter"]

        subgraph Modules["Business modules"]
            AUTH["Auth<br/>dev token issuer, JWT guard"]
            DEAL["Dealerships<br/>dealership, hours, services,<br/>skills, technicians, bays"]
            CUST["Customers<br/>customer, vehicle,<br/>customer–vehicle association"]
            APPT["Appointments<br/>availability · booking · lifecycle ·<br/>no-show job · service history"]
        end

        INFRA["Shared infrastructure<br/>DB pool · Slot lock service · Clock · Metrics · Logger"]

        HTTP --> AUTH
        HTTP --> DEAL
        HTTP --> CUST
        HTTP --> APPT
        APPT --> DEAL
        APPT --> CUST
        Modules --> INFRA
    end

    PG[("PostgreSQL 16<br/>source of truth<br/>exclusion constraints")]
    REDIS[("Redis 7<br/>slot locks (pre-filter)")]
    OBS["Observability<br/>JSON logs → stdout → Loki/Grafana (optional)<br/>/metrics → Prometheus<br/>OTLP traces → Jaeger (optional)"]

    Client -->|"REST + Bearer JWT"| HTTP
    INFRA -->|"SQL (pg)"| PG
    INFRA -->|"SET NX PX / Lua"| REDIS
    App -.-> OBS
```

### 2.3 Component Responsibilities

| Component | Responsibility |
|---|---|
| **HTTP layer** | Routing, DTO validation (`class-validator`), authentication guard, role checks, mapping domain errors to HTTP responses. It contains no business rules. |
| **Auth module** | Verifies HS256 JWTs. Exposes `POST /auth/dev-token` only when `AUTH_DEV_TOKENS_ENABLED=true` (DEC-011). |
| **Dealerships module** | Read access to Dealerships, operating hours, Services, Skills, Technicians, working hours, and Service Bays. |
| **Customers module** | Customer's Vehicles, Vehicle registration and association, association checks. |
| **Appointments module** | The only writer of Appointments. Availability search, booking orchestration (validation → locks → insert), status transitions, the No-show job, and Vehicle service history. |
| **Scheduling domain** (`appointments/domain`) | Pure functions with no I/O: interval maths, 30-minute grid, lead time, schedule-window fit, overlap, status transition table, availability computation. Most unit tests target this layer. |
| **Slot lock service** | Atomic multi-key Redis locks with owner tokens and fail-open behaviour (DEC-007). |
| **Clock** | Injectable time source, so tests can freeze `now`. All time comparisons use it, never the database's `now()`. |
| **PostgreSQL** | Source of truth. Enforces Dealership consistency (composite FKs), eligibility-at-booking (conditional insert re-checking association, active technician with the skill, active service and bay, DEC-016), and non-overlap (exclusion constraints). |
| **Redis** | Short-lived slot locks only. It never holds business data. |

### 2.4 Technology Choices

| Technology | Justification |
|---|---|
| **TypeScript + NestJS 11** | Modules map directly to business boundaries. Built-in DI makes the clock, repositories, and lock service replaceable in tests. Mature ecosystem for validation, scheduling, and OpenAPI. |
| **PostgreSQL 16** | `tstzrange` plus GiST exclusion constraints (with `btree_gist`) give a declarative, race-free "no overlap" guarantee. `TIMESTAMPTZ` stores unambiguous instants. Composite foreign keys enforce same-Dealership resources. |
| **`pg` driver with SQL migrations** | The important rules are PostgreSQL-specific. Explicit SQL keeps them visible and lets constraint names map to domain errors (DEC-012). |
| **Redis 7 + `ioredis`** | Atomic `SET NX PX` and Lua scripts make cheap, short-lived, multi-key locks. It absorbs bursts on hot slots (DEC-007). |
| **Luxon** | Correct IANA timezone and DST handling for Dealership-local rules. |
| **`@nestjs/schedule`** | In-process cron for the 15-minute No-show job. The job is idempotent, so running several instances is safe. |
| **`@nestjs/jwt`** | Minimal signed-token authentication for the mocked identity provider. |
| **`nestjs-pino`** | Fast structured JSON logs with request correlation IDs. |
| **`prom-client`** | Standard Prometheus metrics endpoint. |
| **OpenTelemetry SDK (optional)** | Vendor-neutral tracing of HTTP, PostgreSQL, and Redis spans. Enabled with `OTEL_ENABLED=true`. |
| **`@nestjs/swagger`** | Generates the API contract (OpenAPI) that stands in for the mocked frontend. |
| **Jest + Supertest + Testcontainers** | Unit tests for the domain, plus HTTP-level integration and concurrency tests against real PostgreSQL and Redis containers. Mocks cannot prove database constraints. |
| **Docker + Docker Compose** | One command starts the API, PostgreSQL, Redis, and optionally Jaeger. |

---

## 3. Domain Model

```mermaid
erDiagram
    dealerships ||--o{ dealership_operating_hours : "opens"
    dealerships ||--o{ services : "offers"
    dealerships ||--o{ technicians : "employs"
    dealerships ||--o{ service_bays : "has"
    skills ||--o{ services : "required by"
    technicians ||--o{ technician_skills : "has"
    skills ||--o{ technician_skills : "held by"
    technicians ||--o{ technician_working_hours : "works"
    customers ||--o{ customer_vehicles : ""
    vehicles ||--o{ customer_vehicles : ""
    customers ||--o{ appointments : "books"
    vehicles ||--o{ appointments : "receives"
    dealerships ||--o{ appointments : "hosts"
    services ||--o{ appointments : "performed"
    technicians ||--o{ appointments : "assigned"
    service_bays ||--o{ appointments : "occupies"
```

### 3.1 Tables

All timestamps are `TIMESTAMPTZ` (stored as UTC instants). Times of day (`TIME`) are Dealership-local.

| Table | Key columns | Notes |
|---|---|---|
| `dealerships` | `id`, `name`, `address`, `phone`, `email`, `timezone` | `timezone` is an IANA identifier, e.g. `Europe/London`. |
| `dealership_operating_hours` | PK `(dealership_id, day_of_week)`, `open_time`, `close_time` | ISO weekday 1 = Monday … 7 = Sunday. A missing row means closed. Values fall on 30-minute boundaries, and `close_time > open_time`. |
| `skills` | `id`, `code` (unique), `name` | |
| `services` | `id`, `dealership_id`, `skill_id`, `name`, `description`, `duration_minutes`, `is_active` | `CHECK (duration_minutes > 0 AND duration_minutes % 30 = 0)`, `UNIQUE (id, dealership_id)`. |
| `technicians` | `id`, `dealership_id`, `full_name`, `is_active` | `UNIQUE (id, dealership_id)`. |
| `technician_skills` | PK `(technician_id, skill_id)` | |
| `technician_working_hours` | PK `(technician_id, day_of_week)`, `start_time`, `end_time` | Same rules as operating hours. |
| `service_bays` | `id`, `dealership_id`, `code`, `is_active` | `UNIQUE (dealership_id, code)`, `UNIQUE (id, dealership_id)`. |
| `customers` | `id`, `customer_type` (`individual` / `organization`), `name`, `email` (unique), `phone` | |
| `vehicles` | `id`, `vin` (nullable), `make`, `model`, `model_year`, `variant`, `engine` | Partial unique index on `vin WHERE vin IS NOT NULL`. |
| `customer_vehicles` | PK `(customer_id, vehicle_id)`, `created_at` | Many-to-many association (DEC-001). |
| `appointments` | `id`, `dealership_id`, `customer_id`, `vehicle_id`, `service_id`, `technician_id`, `service_bay_id`, `start_at`, `end_at`, `status`, `checked_in_at`, `completed_at`, `cancelled_at`, `no_show_at`, `created_at`, `updated_at` | See §3.2. |

### 3.2 Appointment Integrity Constraints

```sql
-- Same-dealership resources (BR-002) enforced by composite foreign keys
FOREIGN KEY (service_id,     dealership_id) REFERENCES services     (id, dealership_id),
FOREIGN KEY (technician_id,  dealership_id) REFERENCES technicians  (id, dealership_id),
FOREIGN KEY (service_bay_id, dealership_id) REFERENCES service_bays (id, dealership_id),

CHECK (end_at > start_at),
CHECK (status IN ('Scheduled', 'Checked-in', 'Completed', 'Cancelled', 'No-show')),

-- No overlap for active appointments (BR-012, BR-012a), half-open [start, end)
CONSTRAINT appointments_no_technician_overlap EXCLUDE USING gist
  (technician_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&)
  WHERE (status IN ('Scheduled', 'Checked-in')),
CONSTRAINT appointments_no_service_bay_overlap EXCLUDE USING gist
  (service_bay_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&)
  WHERE (status IN ('Scheduled', 'Checked-in')),
CONSTRAINT appointments_no_vehicle_overlap EXCLUDE USING gist
  (vehicle_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&)
  WHERE (status IN ('Scheduled', 'Checked-in'))
```

**Association at booking time (BR-003)** is enforced atomically by the insert itself:

```sql
INSERT INTO appointments (...)
SELECT ...
WHERE EXISTS (SELECT 1 FROM customer_vehicles WHERE customer_id = $1 AND vehicle_id = $2)
RETURNING *;
```

Zero returned rows means the association did not exist at the instant of booking. A foreign key to `customer_vehicles` is deliberately not used: an association may be removed later, and history must survive it.

**Historical stability (AGENTS §5.2):** `end_at` is computed once at booking and persisted. It is never recomputed from `services.duration_minutes`.

**Indexes:** `(dealership_id, start_at)` for availability, `(vehicle_id, start_at DESC)` for history, and a partial index `(start_at) WHERE status = 'Scheduled'` for the No-show scan. The exclusion constraints also create GiST indexes.

---

## 4. Time and Timezone Strategy

- Instants are persisted as `TIMESTAMPTZ`. The API accepts ISO-8601 timestamps with an offset and returns UTC (`Z`), plus the Dealership timezone for display.
- Operating and working hours are local wall-clock `TIME` values per ISO weekday, interpreted in the Dealership's IANA timezone.
- The 30-minute grid is checked in **local** time (`local.minute % 30 == 0`, zero seconds). This is correct even for zones with `:30` or `:45` UTC offsets.
- `end_at = start_at + duration` in absolute minutes.
- An Appointment fits a schedule window when its local start and local end are on the same local date and `open ≤ localStart` and `localEnd ≤ close`.
- **DST:** candidate local times that do not exist (spring-forward gap) are skipped by availability. An Appointment that spans a DST change is validated by its wall-clock start and end, which is a documented MVP limitation.
- **Lead time:** `start_at ≥ now + 60 minutes`, using the injected clock.

---

## 5. API

Base URL: `http://localhost:3000`. OpenAPI UI: `/docs`. The authoritative contract is [`api/openapi.json`](api/openapi.json), generated from the code. A test fails if it is stale. The table below is an overview. All endpoints except `/health`, `/metrics`, `/docs`, and `/auth/dev-token` require `Authorization: Bearer <jwt>`.

| Method & Path | Actor | Purpose |
|---|---|---|
| `POST /auth/dev-token` | anyone (dev only) | Issue a JWT for a `customer` (`subjectId` = customer id) or `staff` (`dealershipId`). |
| `GET /dealerships` | any | List Dealerships. |
| `GET /dealerships/:dealershipId/services` | any | Active Services offered by the Dealership. |
| `GET /dealerships/:dealershipId/technicians?serviceId=` | any | Active Technicians, optionally only those qualified for a Service. |
| `GET /dealerships/:dealershipId/availability?serviceId=&date=YYYY-MM-DD[&technicianId=]` | any | Indicative slots on a local date (FR-006). |
| `GET /me/vehicles` | customer | Vehicles associated with the caller. |
| `POST /me/vehicles` | customer | Register a Vehicle (or link an existing one by VIN) and associate it with the caller. |
| `POST /appointments` | customer | Book (FR-007). |
| `GET /appointments/:appointmentId` | booking customer, or staff of that Dealership | Appointment details including the assigned bay. |
| `POST /appointments/:appointmentId/check-in` | staff | `Scheduled → Checked-in`. |
| `POST /appointments/:appointmentId/complete` | staff | `Checked-in → Completed`. |
| `POST /appointments/:appointmentId/cancel` | booking customer, or staff | `Scheduled → Cancelled`. |
| `GET /vehicles/:vehicleId/service-history` | associated customer, or staff (own Dealership's records) | FR-010. |
| `GET /health`, `GET /metrics` | public | Liveness, Prometheus metrics. |

### 5.1 Booking Request and Response

```http
POST /appointments
Authorization: Bearer <customer token>

{
  "dealershipId": "…",
  "vehicleId": "…",
  "serviceId": "…",
  "technicianId": "…",
  "startAt": "2026-12-01T09:00:00+00:00"
}
```

`customerId` is taken from the token. `endAt` and `serviceBayId` are computed by the server. `technicianId` is optional. When it is omitted, the server assigns one (BR-010a) and returns it in the response.

```http
201 Created
{
  "id": "…", "status": "Scheduled",
  "dealershipId": "…", "customerId": "…", "vehicleId": "…",
  "serviceId": "…", "technicianId": "…", "serviceBayId": "…",
  "startAt": "2026-12-01T09:00:00.000Z", "endAt": "2026-12-01T10:00:00.000Z",
  "timezone": "Europe/London"
}
```

### 5.2 Availability Response

```json
{
  "dealershipId": "…", "serviceId": "…", "date": "2026-12-01",
  "timezone": "Europe/London", "durationMinutes": 60,
  "slots": [
    {
      "startAt": "2026-12-01T09:00:00.000Z",
      "endAt": "2026-12-01T10:00:00.000Z",
      "localStart": "09:00",
      "technicians": [{ "id": "…", "fullName": "Alex Smith" }],
      "availableBayCount": 2
    }
  ]
}
```

A slot is listed only if at least one qualified Technician and at least one Service Bay are free for the whole interval and the lead time is satisfied. The result is indicative (FR-006). The Vehicle's own overlaps are checked at booking time.

### 5.3 Error Model

```json
{ "error": { "code": "TECHNICIAN_UNAVAILABLE", "message": "…", "details": {} }, "correlationId": "…" }
```

| HTTP | Codes |
|---|---|
| 400 | `VALIDATION_FAILED` |
| 401 | `UNAUTHENTICATED` |
| 403 | `FORBIDDEN` |
| 404 | `DEALERSHIP_NOT_FOUND`, `APPOINTMENT_NOT_FOUND`, `VEHICLE_NOT_FOUND` |
| 409 | `TECHNICIAN_UNAVAILABLE`, `NO_TECHNICIAN_AVAILABLE`, `NO_SERVICE_BAY_AVAILABLE`, `VEHICLE_ALREADY_BOOKED`, `INVALID_STATUS_TRANSITION` |
| 422 | `VEHICLE_NOT_ASSOCIATED`, `SERVICE_NOT_OFFERED`, `TECHNICIAN_NOT_IN_DEALERSHIP`, `TECHNICIAN_NOT_QUALIFIED`, `START_TIME_NOT_ON_GRID`, `LEAD_TIME_NOT_MET`, `OUTSIDE_OPERATING_HOURS`, `OUTSIDE_WORKING_HOURS`, `CHECK_IN_WINDOW_CLOSED`, `CHECK_IN_TOO_EARLY` |
| 429 | `TOO_MANY_REQUESTS`, with `Retry-After` (rate limit, DEC-015) |
| 500 | `INTERNAL_ERROR` (no database internals exposed) |
| 503 | `SERVICE_UNAVAILABLE`, with `Retry-After`: database timed out or overloaded; the request had no effect and is safe to retry (DEC-015) |

---

## 6. Data Flow

### 6.1 Availability Search

1. Load the Dealership (404 if missing) and the active Service of that Dealership (422 otherwise).
2. Resolve the local date's ISO weekday and operating window. If it is closed, return no slots.
3. Load active qualified Technicians and their working window for that weekday (optionally only the requested Technician).
4. Load active bays, and all blocking Appointments of the Dealership that overlap the local day (one query).
5. A pure function generates candidate starts every 30 minutes from `open` while `start + duration ≤ close`. It drops non-existent local times and starts before `now + 60 min`, then keeps the slots with at least one free Technician and one free bay.

### 6.2 Booking

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer
    participant API as AppointmentsController
    participant B as BookingService
    participant D as Scheduling domain (pure)
    participant L as SlotLockService
    participant R as Redis
    participant DB as PostgreSQL

    C->>API: POST /appointments (JWT)
    API->>API: Validate DTO, customerId := token.sub
    API->>B: book(command)
    B->>DB: Load dealership, service, selected technician if any (+skills, hours), check association
    B->>D: Validate grid, lead time, operating hours (and selected technician's hours, qualification)
    D-->>B: OK or 422
    opt no technician selected (BR-010a)
        B->>DB: Qualified active technicians whose hours fit, free in the interval, booked minutes that day
        B->>D: Order: least booked minutes first, ties shuffled
    end
    loop each candidate technician (just one when selected)
        B->>L: acquire(technician slots)
        L->>R: Lua: SET NX PX for all keys or none
        alt locked by another request
            R-->>L: 0
            L-->>B: not acquired → next candidate (DB write avoided)
        else acquired (or Redis down → fail-open)
            B->>DB: Re-check technician / vehicle conflicts, find free bays
            loop each candidate bay
                B->>L: acquire(bay slots)
                alt bay lock acquired
                    B->>DB: INSERT … SELECT … WHERE all eligibility checks hold (DEC-016)
                    alt inserted
                        DB-->>B: appointment
                    else 23P01 on bay constraint
                        DB-->>B: conflict → try next bay
                    else 23P01 on technician constraint
                        DB-->>B: conflict → next candidate technician
                    else 23P01 on vehicle constraint
                        DB-->>B: 409 VEHICLE_ALREADY_BOOKED
                    end
                    B->>L: release(bay) (compare-and-delete)
                end
            end
            B->>L: release(technician) (compare-and-delete)
        end
    end
    B-->>API: 201 Appointment / 409 TECHNICIAN_UNAVAILABLE (selected) / NO_TECHNICIAN_AVAILABLE (automatic) / NO_SERVICE_BAY_AVAILABLE
    API-->>C: Response
```

Key properties:

- **Revalidation:** every rule is checked again at booking time. The availability result is never trusted.
- **Atomic final check:** the single `INSERT` is evaluated against all three exclusion constraints, the composite FKs, and the association predicate in one statement. Exactly one conflicting insert wins and the others receive `23P01`.
- **No deadlocks:** before the `INSERT`, the transaction takes `pg_advisory_xact_lock` on technician, bay, and vehicle keys in sorted order. Without this, inserts conflicting on different constraints deadlocked under load (`40P01`, found by the concurrency tests, DEC-013).
- **Bay retry:** a bay conflict is not a booking failure while other bays remain.
- **Technician retry (automatic assignment only):** a technician taken concurrently moves the request on to the next candidate. Candidates are shuffled among equally loaded technicians, so simultaneous requests spread out instead of all racing for the same person. When no bay is free at all, the request fails at once with `NO_SERVICE_BAY_AVAILABLE`, because another technician cannot help.

### 6.3 Status Lifecycle and No-show

```mermaid
stateDiagram-v2
    [*] --> Scheduled
    Scheduled --> Checked_in: staff, within check-in window
    Scheduled --> Cancelled: customer / staff
    Scheduled --> No_show: system, start + 30 min elapsed
    Checked_in --> Completed: staff
    Completed --> [*]
    Cancelled --> [*]
    No_show --> [*]
```

Every transition is a single conditional update, so a lost race returns `409` instead of corrupting the state:

```sql
UPDATE appointments SET status = 'Checked-in', checked_in_at = $now, updated_at = $now
WHERE id = $id AND status = 'Scheduled'
  AND $now >= start_at - interval '60 minutes'
  AND $now <  start_at + interval '30 minutes'
RETURNING *;
```

The **No-show job** runs every 15 minutes (cron `*/15 * * * *`, configurable):

```sql
UPDATE appointments SET status = 'No-show', no_show_at = $now, updated_at = $now
WHERE status = 'Scheduled' AND start_at + interval '30 minutes' <= $now;
```

It is idempotent and safe on multiple instances. The resulting status no longer blocks resources (BR-014), because the exclusion constraints only cover `Scheduled` and `Checked-in`.

---

## 7. Concurrency Control

### 7.1 Layers

| Layer | Purpose | Guarantees correctness? |
|---|---|---|
| Application validation | Fast, descriptive 422 errors | No (time-of-check/time-of-use gap). |
| Redis slot locks | Reject concurrent losers early and protect PostgreSQL from bursts | No (TTL expiry, outage, fail-open). |
| PostgreSQL advisory locks (sorted: technician, bay, vehicle) around the insert | Serialise inserts that share a resource, preventing exclusion-constraint deadlocks (DEC-013) | No (but removes `40P01` failures). |
| PostgreSQL exclusion constraints + conditional insert/update | Final arbiter | **Yes.** |

### 7.2 Redis Slot Locks (DEC-007)

- Keys: `lock:{technician:<id>}:<epochMinutes>` and `lock:{bay:<id>}:<epochMinutes>`, one per 30-minute slot occupied. A 90-minute appointment takes 3 keys per resource. The `{…}` hash tag keeps all keys of one resource in the same Redis Cluster slot, so the multi-key Lua script also works on a cluster.
- Acquisition: a Lua script sets all keys with `NX PX <ttl>` or none, with a random owner token.
- Release: a Lua compare-and-delete per key, matching the token.
- TTL: `SLOT_LOCK_TTL_MS` (default 10 s). It only matters if a process crashes mid-booking. Correctness never depends on it.
- **Fail-open:** on Redis errors the service logs a warning, increments `slot_lock_errors_total`, and continues to PostgreSQL.

### 7.3 Concurrency Test Matrix (real PostgreSQL + Redis)

| Scenario | Expected |
|---|---|
| N parallel bookings, same Technician and slot, many bays | Exactly 1 × 201, N−1 × 409 `TECHNICIAN_UNAVAILABLE`. Exactly 1 active row. |
| Same as above with Redis locks disabled (pure DB path) | Same outcome. Proves that PostgreSQL alone is sufficient. |
| K parallel bookings, different Technicians, only B < K bays | Exactly B × 201, the rest 409 `NO_SERVICE_BAY_AVAILABLE`. No bay overlap. |
| Two Customers book the same Vehicle in parallel with different Technicians | Exactly 1 × 201, 1 × 409 `VEHICLE_ALREADY_BOOKED`. |
| 5 rounds × 24 parallel bookings mixing shared Vehicles, Technicians, and bays | Only 201 or 409 (never 500 or deadlock). Zero overlaps afterwards. |
| Post-condition | A SQL self-join finds zero overlapping active pairs per Technician, bay, and Vehicle. |

---

## 8. Security

- JWT (HS256) verification on every protected route. Roles are `customer` and `staff`. `JWT_SECRET` comes from the environment.
- The Customer identity always comes from the token, never from body or path (BR-015).
- Staff are restricted to Appointments and history of their own Dealership.
- DTO validation with whitelisting rejects unknown fields.
- Parameterised SQL only.
- Error responses never include SQL, constraint names, or stack traces. Logs never include Customer email or phone.
- `POST /auth/dev-token` is disabled unless explicitly enabled.
- **Rate limiting** (DEC-015): a fixed window per caller and endpoint. Callers are counted per user when authenticated, otherwise per IP. Defaults are 300 requests/min, and 20 booking attempts/min per customer. Over the limit returns 429 with `Retry-After`. `/health` and `/metrics` are exempt.
- **Security headers** via `helmet` (`X-Content-Type-Options`, `X-Frame-Options`, CSP, HSTS…). `X-Powered-By` is removed.
- **Database timeouts** (DEC-015): `statement_timeout`, a pool connection timeout and `idle_in_transaction_session_timeout`. Under overload, requests fail fast with 503 instead of queueing without bound.
- Production hardening still required (outside this assessment): a real identity provider (DEC-011), TLS at the edge, `/metrics` and `/docs` reachable only from internal networks, a CORS allow-list once a browser client exists, and a shared rate-limit store when running several instances.

---

## 9. Scalability, Performance and Reliability

- **Stateless API:** run N replicas behind a load balancer. Locks live in Redis, state lives in PostgreSQL, and the No-show job is idempotent.
- **Hot-slot bursts:** Redis rejects losers in about 1 ms without a database round trip.
- **Availability query:** one indexed range query per Dealership-day, then in-memory computation.
- **Reliability:** Redis failure degrades performance, not correctness. PostgreSQL failure fails requests explicitly (`500`, logged with correlation ID). No partial writes are possible because each booking is one statement.
- **Future:** read replicas for availability, caching of reference data (Services, hours) with short TTLs, partitioning `appointments` by `start_at` once history grows, and extracting the Appointment module behind the same API if independent scaling is needed.

---

## 10. Observability

| Signal | Implementation |
|---|---|
| **Logs** | `nestjs-pino` JSON logs to stdout. Every request gets a correlation ID (`x-correlation-id` header, generated if absent), returned in the response header and error body. Booking outcomes, lock contention, Redis fail-open events, and No-show job runs are logged with IDs only (no PII). Locally, the Compose profile `observability` ships all container logs to **Loki** via Grafana Alloy, with a provisioned **Grafana** dashboard (filter by level, search by correlation ID) on port 3001 (DEC-014). |
| **Metrics** (`GET /metrics`) | `booking_attempts_total{outcome}`, `booking_duration_seconds` histogram, `slot_lock_contention_total{resource}`, `slot_lock_errors_total`, `appointment_status_transitions_total{to}`, `no_show_marked_total`, plus Node.js default metrics. |
| **Traces** | Optional OpenTelemetry Node SDK with auto-instrumentation for HTTP, `pg`, and `ioredis`, exported via OTLP (Jaeger in Docker Compose profile `observability`). Enabled with `OTEL_ENABLED=true`. |

Together these answer the critical operational questions: why a booking failed (error code plus correlation ID), how contended slots are (lock contention versus DB conflicts), and whether the No-show job is running.

---

## 11. Testing Strategy (TDD)

| Level | Scope | Tooling |
|---|---|---|
| Unit | Scheduling domain: grid, lead time, window fit, DST/offset zones, overlap, slot keys, status transitions, availability generation. | Jest, frozen clock |
| Integration | HTTP → service → PostgreSQL/Redis: happy path, every validation failure, back-to-back booking, cancel/no-show releasing resources, check-in window, authorization, history access. | Jest, Supertest, Testcontainers (`postgres:16-alpine`, `redis:7-alpine`) |
| Concurrency | §7.3 matrix, with and without Redis. | Same, `Promise.all` of parallel HTTP requests |

Work follows Red → Green → Refactor: a failing test for each rule comes first.

---

## 12. GenAI Usage in the Design Phase

GenAI (Claude Code, plus earlier brainstorming assistants) was used as a design partner, with the human engineer owning every decision:

1. **Requirement decomposition:** turning the three Scenario A requirements into explicit business rules (BR-001…BR-015), an Appointment lifecycle, and a list of open questions instead of silent assumptions.
2. **Exploring future scenarios:** warranty by Vehicle, bundles, waiting lists, agents, overruns, and deposits were brainstormed and recorded as future considerations (FC-001…FC-007) so they shaped the model (for example, Vehicle as an independent entity) without entering the MVP scope.
3. **Adversarial review of drafts:** an AI review of the earlier microservices draft found concrete problems, which were then resolved by human decision:
   - A shared database across microservices loses cross-service foreign keys → **modular monolith** (DEC-006).
   - Redis lock keys indexed relative to a shift start break when schedules change → **absolute-instant keys and atomic multi-key acquisition** (DEC-007).
   - Auto-assigned bays need a retry loop distinguishing bay conflicts from Technician conflicts → designed in §6.2.
   - The requirements allowed the same Vehicle to be booked twice at once → **BR-012a and an exclusion constraint** (DEC-008).
   - The race between late check-in and the No-show job → **deterministic rejection** (DEC-010).
   - A separate service-history table would need synchronisation → **history derived from Appointments**.
4. **Verification over trust:** the AI-written concurrency suite exposed a defect in the AI-written booking path. Under mixed load, inserts deadlocked on the exclusion constraints (`40P01`). The fix (ordered advisory locks, DEC-013) was accepted only after the suite passed repeatedly with and without Redis.
5. **Guardrails for implementation:** `AGENTS.md` constrains AI agents (documentation authority, TDD, no mocks for database guarantees, never claiming unexecuted test results).

Suggestions were rejected when they added infrastructure without an MVP need (API gateway, message broker, three deployables) or when they risked correctness (Redis as the only lock).

---

## 13. Known Limitations

- No administrative CRUD for Dealerships, Services, Technicians, or Bays. Reference data is seeded.
- One working window per Technician per weekday. No breaks, holidays, leave, or unavailability periods.
- Availability does not account for the Vehicle's own existing appointments. Booking does.
- Appointments spanning a DST transition are validated on wall-clock times.
- Authentication is mocked. There is no real identity provider, refresh, or revocation.
- Rescheduling, notifications, payments, and deposits are out of scope (FC-007 describes the deposit design path).
