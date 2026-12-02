# Fleet and Vehicle Management context

This document describes the current FVM responsibilities and the records that drive them. FVM manages Airship Express vehicles and their readiness. Dispatch and route planning remain responsible for creating shipments, routes, and assignments; FVM reads those links to show fleet availability and current activity.

## Pages

- `/fvm` — Fleet overview. Combines vehicle, trip, and maintenance data for fleet status, utilization, assignment counts, registration/insurance date attention, active transport summaries, upcoming maintenance, trends, filters, and a quick vehicle summary. It refreshes periodically and listens for assignment and tracking events.
- `/fvm/inventory` — Vehicle records, specifications, compliance dates, assignment state, registration documents, and vehicle detail. Fleet managers can register or edit vehicles according to FVM permissions.
- `/fvm/maintenance` — Maintenance calendar and register, service schedules, work records, follow-ups, and related costs. Writes are permission-gated and update vehicle availability when maintenance starts or finishes.
- `/fvm/analytics` — Fleet and vehicle performance summaries built from trips, vehicle records, fuel/cost records, and maintenance history.

Navigation labels and destinations live in `components/global/ftmNavConfig.ts`; access is also enforced by page guards, API authentication, and server-side permissions.

## Page responsibilities and handoffs

| Page | Owns | Links to / reads from |
| --- | --- | --- |
| Fleet overview | Fleet-wide readiness, active-trip and assignment counts, service/compliance-date attention, utilization and trends | Vehicle, trip, and maintenance APIs; links to Inventory, VRDS Missions, VRDS Bookings, Maintenance, and Analytics |
| Vehicle inventory and detail | Vehicle registration/specifications, status actions, document files and expiry metadata, per-vehicle maintenance history, linked assignment and current transport context | Vehicle and maintenance APIs; vehicle-document API; VRDS Missions for execution and VRDS Bookings for assignment |
| Maintenance | Service calendar, work records, status transitions, follow-up schedules, costs and audit trail | Maintenance and vehicle APIs |
| Fleet analytics | Historical fleet, trip, maintenance and cost/fuel summaries | Dashboard and maintenance APIs; estimated metrics must remain labeled as estimates |
| VRDS Missions | Operational trip execution, tracking, route and stop progress | Trips, bookings, parcels, drivers, vehicle GPS APIs |
| VRDS Bookings | Dispatch assignment of existing trips to available drivers and vehicles | Bookings, trips, driver and vehicle APIs |

The fleet overview's vehicle drawer is intentionally a quick summary. Inventory remains the full vehicle record view; FVM does not duplicate VRDS assignment or trip execution workflows.

## Data ownership and flow

| Information | Source of truth | FVM use |
| --- | --- | --- |
| Vehicle identity, plate, type, make/model/year, capacity, fuel type, mileage, compliance dates, status | `vehicles` through `/api/vehicles` | Inventory, readiness, capacity, compliance |
| Driver and vehicle assignment | `trips`, `booking_assignments`, and `driver_assignments` | Assigned driver, conflict/unverified state, active trip link |
| Trip status, route, progress, ETA, arrival | `trips`, `trip_stops`, linked `bookings`, and `route_plans` | Current transport panel and on-trip status |
| Parcel manifest and shipment summaries | Booking/route parcel references plus FTM Parcels `parcels` records | Vehicle detail shows each linked parcel's tracking ID, recipient, contact, addresses, type, weight, status, notes, and last update |
| Company supply manifest | `route_plans.route_details`, linked booking fields, and `trip_supply_items` | Displays the legacy manifest text plus structured item lines, quantities, units, and timestamped status history |
| Maintenance work, next due date/mileage, costs | `maintenance_history` and related maintenance records | Availability, service history, follow-up, cost and analytics |
| Vehicle files and expiry metadata | `vehicle_documents` and private vehicle-document storage | Registration, insurance, permits, inspections |

The vehicle API scopes vehicle records to active Airship Express couriers. Trip and booking links are only used for the current vehicle record and are resolved from the existing operational IDs.

## Operational status rules

The shared helper in `fvm/fleetData.ts` derives the display status in this order:

1. A linked operational trip makes the vehicle **On Trip**.
2. An in-progress maintenance record or maintenance/out-of-service vehicle status makes it **Under Maintenance**.
3. Inactive/offline/unavailable/retired source status makes it **Inactive**.
4. If trip/maintenance relationships could not be verified, the result is **Unverified**.
5. Explicit available/ready/idle/standby/free source status makes it **Available**; other unknown values remain **Unverified**.

Assignment state is separate from operational status. A vehicle may have an assignment link without a current trip. Conflicting or unavailable relationship data is shown as unverified rather than treated as available.

## Current transport detail

The vehicle detail panel reads the active trip's linked booking and route plan. It can show transport type, trip status/progress, pickup and destination, planned stops, expected/actual arrival, recorded cargo weight versus registered vehicle capacity, references, and a complete linked parcel manifest. Company supply trips show the legacy free-text manifest plus structured line items and their status history when the supply-item migration is installed.

Parcel detail is aggregated to count and parcel type; parcel identifiers are deliberately omitted from this fleet summary. If parcel records cannot be read, the UI does not invent a breakdown. If a booking or route link is missing, the corresponding fields show as unrecorded.

## Known data limits and follow-up needs

- Legacy company-supply manifests remain free text. New company supply items are stored in `trip_supply_items` with item, description, quantity, unit, notes, status, and timestamped status events. The current schema still has no volume, receiving department, or structured per-stop assignment for each item.
- Parcel shipment summaries depend on parcel IDs being stored on the booking, trip, or route plan and on the Parcels service being available. Missing references can produce an incomplete count; the UI should not treat that as a verified full manifest.
- Trip stop completion is only available when `trip_stops` rows are recorded. A route plan may provide planned stops without actual completion state.
- Vehicle assignment data can exist in more than one relation. The API exposes conflicts/unverified flags; avoid using an arbitrary assignment row as the canonical current driver.
- Some analytics helpers estimate missing distance or duration using a nominal 22 km/h. Such values are estimates and should be labeled separately from recorded trip metrics.
- Vehicle capacity is a single registered `capacity_kg` value. There is no volume capacity, cargo compatibility, or axle/load distribution data in the current vehicle schema.
- The UI provides maintenance history and next due values when present, but maintenance schedule quality depends on source records and mileage being kept current.

## Maintenance boundaries

FVM owns vehicle specifications, condition/readiness display, maintenance history, and compliance documents. VRDS owns parcel and supply route construction, booking dispatch, and trip execution. Driver Management owns driver profiles and performance. Vehicle assignment remains in booking/dispatch workflows. These modules should link through stable vehicle, driver, booking, route-plan, and trip IDs instead of copying operational state into FVM-only records.
