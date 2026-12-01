# Keyloop - Future Considerations

Potential business capabilities identified during analysis. They are **not** MVP requirements or approved decisions.
Each one should become a feature spec (see [`specs/_template.md`](specs/_template.md)) once its business rules are concrete.

The following capabilities are identified as potential future business requirements. They are intentionally excluded from the MVP.

## FC-001: Nearest Dealership Discovery

**Category:** Dealership Discovery / Location-Based Search

### Business Scenario

A Customer may want to find the nearest Dealership instead of manually selecting one from a list.

For example, a Customer could search for Dealerships near their current location or a specified address.

### Potential Capabilities

- Find Dealerships based on Customer location.
- Calculate distance between Customer and Dealership.
- Sort Dealerships by proximity.
- Filter nearby Dealerships by available Services.
- Consider appointment availability when recommending a Dealership.

### Domain Implications

Dealership location becomes important beyond storing a postal address.

Location-based search may require geographic coordinates and distance calculations.

### Open Questions

- Should the system use the Customer's current GPS location or a manually entered address?
- Should proximity be calculated by straight-line distance or actual travel distance?
- Should the nearest Dealership always rank first, or should availability and Service offerings also influence ranking?
- Should Customers be able to search across all Dealerships or only within a specific region?

---

## FC-002: Vehicle Warranty Management

**Category:** Vehicle Lifecycle / Warranty

### Business Scenario

A Vehicle may have an active manufacturer or extended warranty.

The system may need to track warranty coverage and determine whether a Service is covered by that warranty.

This capability reinforces the decision to model Vehicle independently from Customer.

### Potential Capabilities

- Maintain warranty information associated with a Vehicle.
- Track warranty provider, warranty type, start date, and expiration date.
- Determine whether a Service is covered by an active warranty.
- Track warranty-related repairs and service history.
- Support warranty claims and claim status tracking.

### Domain Implications

Warranty information should be associated with the Vehicle rather than directly with a Customer.

A Vehicle's warranty does not necessarily change when its Customer association changes.

Vehicle identification becomes particularly important. VIN may be the primary identifier, while other manufacturer-specific identifiers may be required for Vehicles without a VIN.

### Open Questions

- Is VIN sufficient to identify a Vehicle across Dealerships and warranty providers?
- Do some manufacturers use additional unique identifiers, such as chassis or machine serial numbers?
- Can a Vehicle have multiple warranties at the same time?
- Should warranty coverage be validated automatically when booking a Service?
- Is warranty management owned by Keyloop or integrated with an external manufacturer warranty system?

---

## FC-003: Service Bundles, Discounts, and Campaigns

**Category:** Pricing / Promotions

### Business Scenario

Dealerships may offer discounts or promotional packages to increase Service sales.

For example:
- A discounted package combining oil change and filter replacement.
- Seasonal maintenance campaigns.
- Discounts for specific Vehicle makes or models.
- Promotions available only during a specific period.
- Special pricing for selected Customer groups.

### Potential Capabilities

- Combine multiple Services into a promotional package.
- Apply campaign-based discounts.
- Define promotion eligibility by Vehicle attributes.
- Define campaign validity periods.
- Apply discounts based on selected Services or Customer segments.
- Display promotional pricing during booking.

### Domain Implications

The current MVP treats one Service as the bookable unit.

Supporting Service bundles may require a booking to contain multiple Services, each potentially having different durations, Skills, and resource requirements.

Pricing and scheduling would become related but separate concerns.

### Open Questions

- Is a bundle treated as one bookable Service or multiple Services grouped into one Appointment?
- Can individual Services in a bundle have different durations and Technician requirements?
- Can multiple promotions be applied to the same booking?
- Are discounts calculated at booking time or payment time?
- Can a campaign target specific Vehicles, Customers, Dealerships, or combinations of these?

---

## FC-004: Appointment Cancellation and Schedule Optimization

**Category:** Scheduling Optimization / Customer Engagement

### Business Scenario

When a Customer cancels an Appointment, the newly available time slot may be offered to another Customer.

A Dealership may have Customers waiting for earlier appointments or preferred time slots.

Instead of leaving the slot unused, the system could help Staff fill the vacancy and improve workshop utilization.

### Potential Capabilities

- Maintain a waiting list of Customers interested in earlier appointments.
- Identify Customers whose requested Service and Technician match the released time slot.
- Notify eligible Customers when a slot becomes available.
- Allow Staff to contact Customers and arrange a replacement booking.
- Prioritize Customers based on waiting time, preference, or business rules.

### Domain Implications

This introduces a concept beyond basic Appointment booking: Customer demand for unavailable time slots.

A waiting list or appointment request may need to exist independently from a confirmed Appointment.

Schedule optimization should also consider Technician qualification, Service duration, and Service Bay availability.

### Open Questions

- Should Customers explicitly join a waiting list?
- Should the system automatically notify eligible Customers or only suggest candidates to Staff?
- Who gets priority when multiple Customers want the same slot?
- Should a replacement booking require Customer confirmation?
- Should Staff be able to override the suggested priority?

---

## FC-005: Customer and Agent Booking Models

**Category:** Customer Management / Business Relationships / Pricing

### Business Scenario

Not every person arranging an Appointment is necessarily the Vehicle owner or the person receiving the service.

A booking may be arranged by:
- The Vehicle owner.
- A family member.
- A driver.
- A company representative.
- An external agent or intermediary.

Some agents may have commercial agreements with Dealerships, including special pricing or referral arrangements.

### Potential Capabilities

- Distinguish individual Customers from business Customers and Agents.
- Record who arranged the Appointment and who receives the service.
- Define special pricing for Agents or partner organizations.
- Track referrals and booking sources.
- Support Agent performance reporting.
- Introduce Customer or Agent ratings where appropriate.

### Domain Implications

The existing Customer–Vehicle many-to-many relationship provides a foundation for separating Vehicle identity from the person arranging a booking.

However, an Agent may not necessarily be a Customer with ordinary Vehicle access.

The system may need to distinguish:
- Booking party.
- Vehicle owner.
- Service recipient.
- Agent or referral partner.

Pricing rules and commission calculations should be separate from basic Appointment scheduling.

### Open Questions

- Is an Agent a type of Customer or a separate business entity?
- Can an Agent book appointments for Vehicles without being associated with them?
- Who is responsible for payment?
- Are Agent discounts applied to the Service price or handled as commissions?
- Should Agent ratings measure booking quality, Customer satisfaction, or business performance?

---

## FC-006: Service Duration Overrun and Schedule Impact

**Category:** Workshop Operations / Dynamic Scheduling

### Business Scenario

The actual Service duration may exceed the estimated duration.

For example, an Appointment is scheduled from 09:00 to 10:00, but the Technician discovers an additional issue and needs another 45 minutes.

This may affect subsequent Appointments assigned to the same Technician or Service Bay.

### Potential Capabilities

- Record actual Service start and completion times.
- Allow Staff or Technicians to report expected delays.
- Estimate the revised completion time.
- Identify subsequent Appointments affected by the delay.
- Notify affected Customers.
- Suggest alternative Technicians or Service Bays when available.
- Allow Staff to adjust the workshop schedule.

### Domain Implications

The current MVP assumes Service duration is known when booking and remains fixed for scheduling purposes.

Real workshop operations may require a distinction between:
- Estimated Service duration.
- Actual Service duration.
- Revised expected completion time.

A duration overrun may create conflicts with subsequent Appointments even though those Appointments were valid when originally booked.

Resolving these conflicts is an operational scheduling problem, not simply a change to the original Appointment duration.

### Open Questions

- Should Technicians be able to report additional work or delays?
- Can an Appointment's estimated duration be extended after work has started?
- Should the system automatically move subsequent Appointments?
- Should affected Customers be notified automatically or contacted by Staff?
- Can another Technician or Service Bay take over the remaining work?
- Should the Dealership reserve buffer time between Appointments to reduce the impact of overruns?

---

## FC-007: Deposit Payment Before Confirmation

**Category:** Payments / Booking Consistency

### Business Scenario

A Dealership may require a deposit before an Appointment is confirmed.

Payment is slow and may fail, so the slot must be held without being lost to another Customer, and without being held forever.

### Potential Approach

- Introduce a `Pending-payment` status that is included in the exclusion-constraint blocking set, with a `hold_expires_at` timestamp.
- Use the existing Redis slot lock (DEC-007) with a longer TTL as the fast-path hold while the payment provider responds.
- A background process releases expired holds (status `Expired`), like the No-show process.
- Payment confirmation transitions `Pending-payment → Scheduled` with a conditional update, so a late payment after expiry is refunded rather than double-booking the slot.

### Open Questions

- Deposit amount and refund rules.
- Hold duration.
- Whether a payment arriving after expiry should rebook the slot if it is still free.

---

## Scope Boundary

The future considerations above do not change the current MVP requirements.

| ID | Capability | MVP |
|---|---|---|
| FC-001 | Nearest Dealership Discovery | Out of Scope |
| FC-002 | Vehicle Warranty Management | Out of Scope |
| FC-003 | Service Bundles and Campaigns | Out of Scope |
| FC-004 | Appointment Waiting List and Schedule Optimization | Out of Scope |
| FC-005 | Customer and Agent Booking Models | Out of Scope |
| FC-006 | Service Duration Overrun Management | Out of Scope |
| FC-007 | Deposit Payment Before Confirmation | Out of Scope |

These topics should be revisited when their business requirements become concrete.

The purpose of recording them is to make future domain complexity visible without prematurely introducing it into the MVP.

