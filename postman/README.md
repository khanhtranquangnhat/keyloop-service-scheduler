# Postman test flow

The collection [keyloop-scheduler.postman_collection.json](keyloop-scheduler.postman_collection.json) walks through the whole booking lifecycle. Every request has assertions, and the requests pass ids to each other through collection variables.

## Setup

1. Start the stack: `make start` (API only), or `make start-obs` (API + Grafana logs on http://localhost:3001).
2. In Postman: **Import** → choose `postman/keyloop-scheduler.postman_collection.json`.
3. Run it: right-click the collection → **Run collection** → **Run**. The runner executes the requests in order. You can also click through them one by one, top to bottom.

No environment file is needed. `baseUrl` and the demo ids are collection variables (Collection → Variables).

## Data used

The flow uses the **Singapore** dealership (`Asia/Singapore`), which is open Mon–Sat 08:00–18:00 and has one technician (Sam) and one bay. Having one of each makes conflicts easy to see.

| Actor | Token request | Notes |
|---|---|---|
| Anna (customer) | 1.2 | Owns the BMW. Shares the Golf with Ben. |
| Ben (customer) | 1.3 | Shares the Golf. Not allowed to use the BMW. |
| Staff Singapore | 1.4 | Can check in and complete Singapore appointments. |
| Staff London | 1.5 | Used to show that staff are scoped to one dealership. |

## The flow

| Step | What happens | Expected |
|---|---|---|
| **1. Setup** | Health check, then four signed tokens from `/auth/dev-token` | 200 |
| **2. Browse** | Dealerships, services, qualified technicians, my vehicles | 200 |
| **3.1 Availability** | Finds the next local date with two free, non-overlapping slots. If today is closed (Sunday) or full, it tries the next day automatically (up to 14 days). | 200, saves `slotStart` and `slot2Start` |
| **4.1 Book** | Anna books the BMW with Sam at slot 1. The bay is assigned by the server. | 201 `Scheduled`, `serviceBayId` set, `endAt = start + 60 min` |
| 4.2 | Same technician, same time (Golf) | 409 `TECHNICIAN_UNAVAILABLE` |
| 4.2b | Same time, **no technician chosen**: the only qualified technician is busy | 409 `NO_TECHNICIAN_AVAILABLE` |
| 4.3 | Availability again | Slot 1 no longer listed |
| 4.4 | Start 15 minutes off the grid | 422 `START_TIME_NOT_ON_GRID` |
| 4.5 | Start less than 1 hour from now | 422 `LEAD_TIME_NOT_MET` |
| 4.6 | Ben books Anna's BMW | 422 `VEHICLE_NOT_ASSOCIATED` |
| 4.7 / 4.8 / 4.9 | Staff token, no token, invalid body | 403 / 401 / 400 |
| **5.1–5.3** | Read the appointment as Anna (ok), as Ben, and check in as London staff | 200 / 403 / 403 |
| **5.4 Check-in** | Singapore staff checks in | 200 `Checked-in` **or** 422 `CHECK_IN_TOO_EARLY` (see below) |
| 5.5 Complete | Staff completes | 200 `Completed` if checked in, otherwise 409 `INVALID_STATUS_TRANSITION` |
| **5.6–5.9** | Book slot 2 (Golf) **without choosing a technician** (system assigns Sam), cancel it, cancel again, check in the cancelled one | 201 with assigned `technicianId` / 200 `Cancelled` / 409 / 409 |
| 5.10 | Ben books the freed slot 2 | 201: cancelled appointments do not block resources |
| 5.11 / 5.12 | BMW service history as Anna, then as Ben | 200 with the appointment / 403 |
| **6. Vehicles** | Ben registers a random VIN, then Anna registers the same VIN | 201, and the same vehicle id both times (no duplicate) |
| **7. Observability** | Request with your own `x-correlation-id`, then `/metrics` | Header echoed back; `booking_attempts_total` present |

## Check-in uses the real clock

Check-in is allowed from 60 minutes before the start until 30 minutes after it (BR-013a). Step 3.1 picks the earliest free slot, which is at least 1 hour away (BR-007). So when the collection runs, check-in is usually still **up to 30 minutes too early**, and 5.4 returns `CHECK_IN_TOO_EARLY`. That response is correct behaviour, and the test accepts it.

To see the full Scheduled → Checked-in → Completed path, wait until the time printed in the Postman console ("Check-in opens at …"), then send **5.4** and **5.5** again. If slot 1 is on a later day, check-in opens on that day.

## Following a request in the logs

With `make start-obs`, step 7.1 prints its correlation ID to the Postman console (View → Console). Open http://localhost:3001 (the "Keyloop API logs" dashboard) and paste the ID into **Text / correlation ID**. Error responses also return `correlationId` in the body, so a failed booking can be traced the same way.

## Re-running

Each run starts from 1.1, which clears the saved ids. New bookings go into the next free slots, so the collection can be run again and again. To wipe all data and start fresh: `make reset`.
