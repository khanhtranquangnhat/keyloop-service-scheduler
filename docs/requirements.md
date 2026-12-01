# Keyloop - Requirements

**Version:** 0.8  
**Status:** Approved for MVP implementation  
**Scope:** MVP

---

## 1. Business Context

Keyloop is a vehicle service appointment scheduling system for multiple dealerships.

Customers can book a service appointment for a vehicle at a dealership. The system checks the dealership's operating hours, the required Technician's skills and availability, and the availability of a Service Bay.

Each Appointment is associated with exactly one Customer, one Vehicle, one Dealership, one Service, one Technician, and one Service Bay.

The system must prevent overlapping appointments for the same Technician or Service Bay.

## 2. Actors

| Actor | Description |
|---|---|
| Customer | Books appointments and views service history for associated Vehicles. |
| Staff | Can access service history across Vehicles within the authorized system scope. |
| System | Checks availability, validates bookings, and automatically updates Appointment statuses when required. |

The authorization details for Staff operations are outside the MVP scope unless explicitly specified.

## 3. Domain Concepts

### 3.1 Dealership

A Dealership represents a vehicle service location.

A Dealership has:
- Name
- Address
- Contact information
- Operating hours
- Local timezone
- Available Services
- Technicians
- Service Bays

Operating hours are defined by day of the week using the Dealership's local timezone.

### 3.2 Customer

A Customer can be:
- An individual.
- An organization.

A Customer can be associated with multiple Vehicles.

A Vehicle can be associated with multiple Customers.

The Customer who books an Appointment does not necessarily have to be the legal owner of the Vehicle.

### 3.3 Vehicle

A Vehicle represents a physical vehicle independently of its associated Customers.

Vehicle information may include:
- VIN
- Make
- Model
- Year
- Variant
- Engine information

VIN is preferred when available.

A Vehicle's service history belongs to the Vehicle, not to the Customer who booked an Appointment.

### 3.4 Service

A Service represents a bookable vehicle service offered by a Dealership.

A Service has:
- Name
- Description
- Duration
- One required Skill

For the MVP:
- Each Appointment contains exactly one Service.
- Each Service requires exactly one Skill.
- Service duration is independent of Vehicle information.
- Vehicle-specific service compatibility and duration are out of scope.

### 3.5 Technician

A Technician belongs to one Dealership.

A Technician has:
- Skills
- Working hours

A Technician is qualified to perform a Service when they possess the Skill required by that Service.

For the MVP:
- Qualification is based on Skills, not seniority.
- No Junior, Mid, Senior, or proficiency levels are required.
- Customers may select a preferred Technician from qualified and available Technicians. If they do not, the system assigns one (BR-010a).

### 3.6 Service Bay

A Service Bay belongs to one Dealership.

For the MVP:
- All Service Bays within a Dealership are interchangeable.
- Every Service Bay can perform every Service.
- The system automatically assigns an available Service Bay.
- Customers do not select a Service Bay.
- The assigned Service Bay may be displayed in Appointment details.

### 3.7 Appointment

An Appointment represents a scheduled Service for a Vehicle at a Dealership.

Each Appointment has exactly:
- One Customer
- One Vehicle
- One Dealership
- One Service
- One Technician
- One Service Bay
- One start time
- One end time
- One status

The end time is determined by the Service duration.

An Appointment is the record used to determine whether its assigned Technician and Service Bay are occupied.

## 4. Functional Requirements

### FR-001: Dealership Information

The system must maintain Dealership information, including its address, contact information, operating hours, and local timezone.

### FR-002: Service Management

The system must maintain Services offered by each Dealership.

Each Service must define its duration and one required Skill.

A Service must belong to the Dealership that offers it.

### FR-003: Technician Management

The system must maintain Technicians and their associated Skills and working hours.

Each Technician belongs to one Dealership.

### FR-004: Service Bay Management

The system must maintain Service Bays belonging to each Dealership.

### FR-005: Vehicle Management

The system must maintain Vehicle information independently of Customers.

A Vehicle can be associated with multiple Customers, and a Customer can be associated with multiple Vehicles.

### FR-006: Appointment Availability

The system must provide available appointment slots based on:

- Dealership operating hours.
- Service duration.
- Technician qualification.
- Technician working hours.
- Technician's existing Appointments.
- Available Service Bays.
- Service Bay's existing Appointments.
- Minimum booking lead time.

Only qualified Technicians belonging to the selected Dealership can be offered for a Service.

Only Services offered by the selected Dealership can be booked.

An Appointment must fit entirely within the Dealership's operating hours.

Availability results are indicative. They do not guarantee that a slot will remain available until booking confirmation.

### FR-007: Appointment Booking

The system must allow a Customer to book an Appointment by selecting:

- Dealership
- Vehicle associated with that Customer
- Service offered by that Dealership
- Optionally, a preferred qualified Technician belonging to that Dealership. If none is selected, the system assigns one (BR-010a).
- Available start time

The system automatically assigns an available Service Bay belonging to the selected Dealership.

Before confirming an Appointment, the system must validate:

- The selected Vehicle is associated with the Customer.
- The selected Service belongs to the selected Dealership.
- The selected or assigned Technician belongs to the selected Dealership and is qualified for the Service.
- The assigned Service Bay belongs to the selected Dealership.
- The selected or assigned Technician and the assigned Service Bay are available for the entire Appointment interval.
- The Appointment fits within the Dealership's operating hours.
- The minimum booking lead time is satisfied.

The system must revalidate Technician and Service Bay availability before confirming an Appointment.

The booking must be rejected if any required condition is not satisfied.

### FR-008: Appointment Management

The system must allow Appointment status updates through an endpoint.

The system must validate status transitions according to the defined Appointment lifecycle.

The actor authorized to perform each status update is not fully defined in the MVP.

### FR-009: Appointment No-show

The system must automatically mark an Appointment as `No-show` when the Customer has not checked in within 30 minutes after its scheduled start time.

The system checks for overdue Appointments every 15 minutes.

Therefore, the actual status update may occur up to 15 minutes after the 30-minute grace period expires.

### FR-010: Vehicle Service History

The system must maintain service history through Appointment records associated with each Vehicle.

Access rules:

- A Customer can view service history only for Vehicles associated with that Customer.
- Staff can view service history across Vehicles within their authorized system scope.

Access must be validated by the system and must not rely solely on identifiers supplied by the client.

## 5. Business Rules

### BR-001: Appointment Structure

Each Appointment must be associated with exactly one Customer, Vehicle, Dealership, Service, Technician, and Service Bay.

### BR-002: Dealership Consistency

The Service, Technician, and Service Bay associated with an Appointment must all belong to the same Dealership as the Appointment.

A Customer and Vehicle are not required to belong to a Dealership.

### BR-003: Customer–Vehicle Association

A Customer can only create an Appointment for a Vehicle associated with that Customer.

The association must exist at the time of booking.

The Customer booking an Appointment does not necessarily have to be the legal owner of the Vehicle.

### BR-004: Service Qualification

A Technician is qualified for a Service only when the Technician possesses the Skill required by that Service.

### BR-005: Service Duration

Appointment duration is determined by the selected Service.

Service duration does not vary by Vehicle in the MVP.

### BR-006: 30-Minute Scheduling Unit

The scheduling unit for the MVP is 30 minutes.

- Appointment start times must fall on a 30-minute boundary in the Dealership's local time (for example 09:00, 09:30).
- Service duration must be a positive multiple of 30 minutes.
- Dealership operating hours and Technician working hours must start and end on a 30-minute boundary.

Consequently, every Appointment occupies a whole number of 30-minute slots.

### BR-007: Minimum Booking Lead Time

The minimum booking lead time is one hour before the Appointment start time.

This rule applies consistently across all Dealerships in the MVP.

### BR-008: Appointment Time Interval

An Appointment occupies the interval `[start time, end time)`.

The end time is calculated using the Service duration.

Appointments may be scheduled back-to-back when one Appointment ends exactly when another begins.

For example, Appointment A `[09:00, 10:00)` and Appointment B `[10:00, 11:30)` do not overlap.

### BR-009: Operating Hours

An Appointment must start and end within the Dealership's operating hours.

Operating hours are defined by day of the week in the Dealership's local timezone.

Appointments crossing midnight are not supported in the MVP.

### BR-010: Technician Availability

A Technician must belong to the Appointment's Dealership, be qualified for the selected Service, and be available for the entire Appointment interval.

### BR-010a: Automatic Technician Assignment

When the Customer does not select a Technician, the system assigns one that satisfies BR-010:
- belongs to the Dealership and is active;
- holds the Skill required by the Service;
- has working hours that cover the whole interval;
- is free for the whole interval.

Among the eligible Technicians, the system picks the one with the fewest booked minutes on that Dealership-local date. Booked minutes count active Appointments (Scheduled, Checked-in). Ties are broken at random. If the chosen Technician is taken concurrently, the next one in that order is tried.

### BR-010b: No Technician Available

If no eligible Technician remains, a booking without a selected Technician is rejected with `NO_TECHNICIAN_AVAILABLE`. A booking with a selected Technician who is not available is rejected with `TECHNICIAN_UNAVAILABLE`.

### BR-011: Service Bay Availability

A Service Bay must belong to the Appointment's Dealership and be available for the entire Appointment interval.

The system automatically assigns one available Service Bay.

### BR-012: Prevent Overlapping Appointments

Two Appointments must not overlap when they share the same Technician.

Two Appointments must not overlap when they share the same Service Bay.

For availability and booking validation, an Appointment occupies its assigned Technician and Service Bay when its status is:

- `Scheduled`
- `Checked-in`

Appointments with the following statuses do not prevent new bookings:

- `Completed`
- `Cancelled`
- `No-show`

### BR-012a: Prevent Overlapping Appointments for the Same Vehicle

Two Appointments must not overlap when they share the same Vehicle, regardless of Dealership, Technician, Service Bay, or booking Customer.

A physical Vehicle cannot be serviced in two places at the same time.

The same blocking statuses as BR-012 apply.

### BR-013: Appointment Status Lifecycle

The MVP supports the following statuses:

- `Scheduled`
- `Checked-in`
- `Completed`
- `Cancelled`
- `No-show`

Allowed transitions:

| Current Status | Next Status | Allowed |
|---|---|---|
| Scheduled | Checked-in | Yes |
| Scheduled | Cancelled | Yes |
| Scheduled | No-show | Yes |
| Scheduled | Completed | No |
| Checked-in | Completed | Yes |
| Checked-in | Cancelled | No |
| Checked-in | No-show | No |
| Completed | Any other status | No |
| Cancelled | Any other status | No |
| No-show | Any other status | No |

Additional rules:
- Status transitions must follow the defined lifecycle.
- A status cannot skip an intermediate step.
- `No-show` is triggered automatically by the system.
- `Completed`, `Cancelled`, and `No-show` are terminal statuses.

### BR-013a: Check-in Window

A `Scheduled` Appointment can be checked in from 60 minutes before its start time until 30 minutes after its start time (exclusive).

A check-in attempted at or after `start time + 30 minutes` is rejected, even if the No-show process has not yet run. The outcome is therefore deterministic and does not depend on when the No-show process executes.

The 60-minute earliest check-in bound is an MVP assumption (see OQ-007).

### BR-013b: Status Update Actors (MVP assumption)

Pending resolution of OQ-006, the MVP applies:

| Transition | Allowed actor |
|---|---|
| Scheduled → Checked-in | Staff of the Appointment's Dealership |
| Checked-in → Completed | Staff of the Appointment's Dealership |
| Scheduled → Cancelled | The booking Customer, or Staff of the Appointment's Dealership |
| Scheduled → No-show | System only |

### BR-014: Resource Availability After Status Changes

An Appointment with status `Completed`, `Cancelled`, or `No-show` no longer prevents its assigned Technician or Service Bay from being booked for overlapping time intervals.

The Appointment record remains available for service history and reporting.

### BR-015: Authenticated Actor Identity

The acting Customer or Staff member is identified from a signed access token, never from identifiers in the request body or path.

For the MVP:
- A Customer token identifies the Customer.
- A Staff token identifies the Staff member and the single Dealership they are authorized for.
- Staff can view service history and update Appointments only for their Dealership (MVP assumption for OQ-005).
- Token issuance is mocked by a development-only endpoint. Real identity management is out of scope.

## 6. MVP Scope

### In Scope

- Multiple Dealerships.
- Customer and Vehicle management.
- Customer–Vehicle many-to-many relationship.
- Service management.
- Skill-based Technician qualification.
- Technician working hours.
- Service Bay management.
- Appointment availability search.
- Appointment booking and availability revalidation.
- Automatic Service Bay assignment.
- Appointment status updates.
- Automatic No-show processing.
- Vehicle service history and access restrictions.

### Out of Scope

- Rescheduling or modifying existing Appointments.
- Multiple Services in one Appointment.
- Multiple required Skills for one Service.
- Technician seniority or proficiency levels.
- Automatic Technician selection and assignment.
- Service Bay capability or compatibility matching.
- Vehicle-specific Service duration or compatibility.
- Overnight Dealership operations.
- Cancellation policies beyond the defined status transition rules.
- Staff management and detailed role/permission management.
- Technician or Service Bay unavailable-period management.
- Agent or intermediary referral, rating, and commission features.

## 7. Open Questions

| ID | Topic | Description |
|---|---|---|
| OQ-001 | Vehicle Identification | How should Vehicles be identified and deduplicated when VIN is unavailable? |
| OQ-002 | Customer–Vehicle Relationship | Should the relationship distinguish owner, driver, authorized user, or other roles? |
| OQ-003 | Technician Working Hours | How should breaks, days off, holidays, and exceptional unavailable periods be represented? |
| OQ-004 | Cancellation Policy | Is there a cancellation deadline or any restriction on cancelling an Appointment? |
| OQ-005 | Staff Access Scope | Does Staff access service history across the entire platform or only within an assigned scope? MVP assumption: one Dealership per Staff (BR-015). |
| OQ-006 | Status Update Authorization | Which actors are allowed to check in, complete, or cancel an Appointment? MVP assumption: BR-013b. |
| OQ-007 | Earliest Check-in | How early before the start time may a Customer check in? MVP assumption: 60 minutes (BR-013a). |
| OQ-008 | Deposit Payment | Will booking require a deposit payment, and how long may a slot be held while payment is pending? See FC-007. |

### Resolved in v0.7

| Topic | Resolution |
|---|---|
| Scheduling unit | 30 minutes for start times, durations, and schedule boundaries (BR-006). |
| Same-Vehicle overlap | Prohibited (BR-012a). |
| Late check-in | Rejected at or after start + 30 minutes (BR-013a). |
| Actor identity | Signed token; mocked issuance (BR-015). |

### Resolved in v0.8

| Topic | Resolution |
|---|---|
| Technician selection | Optional. The default is automatic assignment of the least-loaded eligible Technician (BR-010a, BR-010b, DEC-017). Customers who prefer a Technician can still choose one, like choosing a doctor while the hospital assigns the room. |

---

**End of Requirements v0.8**