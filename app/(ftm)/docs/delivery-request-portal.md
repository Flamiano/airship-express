# FTM Delivery Request Portal — Department User & API Guide

A complete guide for Airship Express departments and integrating developers explaining how to access, use, and integrate with the **Fleet & Transportation Management (FTM) Delivery Request Portal**.

---

## 1. Quick Access & URLs

| Resource | Path | Description |
| :--- | :--- | :--- |
| **Department Login Page** | `/ftm/request-login` | Sign in with an authorized department account |
| **Delivery Request Portal** | `/ftm/request-portal` | Submit delivery requests, track statuses, respond to clarifications, and view history |
| **Fleet Review (FTM Staff)** | `/vrds/supply-operations` | Central FTM workspace for reviewing incoming supply delivery requests (legacy `/vrds/incoming-requests` redirects to the portal's Fleet Operations tab) |
| **Branch & Location API Docs** | `app/(ftm)/docs/branch-location-api-guide.md` | Documentation for dependent Branch & Location dropdown endpoints |

**Local base URL:** `https://ftm.localhost:3000` (replace with your deployed FTM domain in production).

---

## 2. Authorized Departments & Access Control

The portal supports Airship Express's seven official departments:

1. **Human Resource Management System (HRMS / HCM)** (`HRMS`)
2. **Financial Management System (Transaction Core)** (`FMS`)
3. **Supply Chain & Inventory Management** (`SCIM`)
4. **Fleet & Transportation Management** (`FTM`)
5. **Freight Operations & Shipment Execution** (`FOSE`)
6. **Service Provider & Network Control** (`SPNC`)
7. **Customer Relationship & Business Control** (`CRBC`)

### Account Provisioning
- FTM Administrators create accounts via **FTM User Management** with:
  - Role: `department_requester` (FTM staff roles `admin`, `fleet_manager`, `dispatcher`, and `finance` also have portal access)
  - Active assigned department (`ftm_departments`)
  - Active employment/account status and verified email address
- Authorization is enforced server-side from persisted database profiles and server-controlled metadata (never editable user metadata).
- **Department isolation:** Non–Supply Chain requesters can only view, track, and manage requests belonging to their own department.
- **Supply Chain personnel:** Can browse **approved** Supply Chain requests across all seven departments and submit delivery requests on behalf of the requesting department.
- Department requester accounts cannot access internal FTM fleet administration APIs.

---

## 3. How the End-to-End Workflow Works

```text
Department
  └─► (For company supplies) Submits supply request in Supply Chain Requesting Portal
        └─► Supply Chain reviews & approves the supply request
              └─► FTM Delivery Request Portal (/ftm/request-portal)
                    ├─ Select Request Type & Department
                    ├─ Select Approved Supply Request (or enter custom parcel cargo)
                    ├─ Select Branch & Location (Metro Manila / NCR only)
                    └─ Submit Delivery Request
                          └─► FTM Supply Operations (/vrds/supply-operations)
                                ├─ Review / Request Clarification / Approve / Reject
                                └─► Route Planning (OR-Tools)
                                      └─► Driver & Vehicle Assignment
                                            └─► Active Trips & Driver App Execution
                                                  └─► Delivered / Returned / Cancelled → VRDS History
```

> **Important:** Departments only submit transportation requests. Vehicle assignment, driver assignment, route planning, trip status updates, and proof of delivery are managed exclusively by FTM.

---

## 4. Department Step-by-Step Guide (Web Portal)

### Step 1: Sign In
1. Go to `/ftm/request-login`.
2. Enter your authorized department email and password.
3. Sessions are stored in HTTP-only cookies and renew automatically. After repeated failed attempts, the account is temporarily locked (`423`).

### Step 2: Create a Delivery Request
Open `/ftm/request-portal` and choose a **Request Type**:
- `company_supplies` — Company supplies transportation (select from approved Supply Chain requests)
- `interdepartmental_transfer` — Transfer between company departments (**requires `receiving_department`**)
- `warehouse_to_branch` — Warehouse-to-branch stock delivery
- `business_parcel` — Business parcel transportation

Complete the required sections:
1. **Request Information:** Priority (`Low`, `Normal`, `High`, `Urgent`), requested delivery date, preferred delivery time, purpose of transportation. Request reference numbers and request dates are generated automatically by the server.
2. **Pickup Information:** Branch & Location (dependent dropdowns), pickup location name, complete address, contact person, contact number, and pickup instructions.
3. **Delivery Destination(s):** Up to **20** destination stops per request. Each stop requires destination name, complete address, recipient name, and recipient contact number.
4. **Cargo / Items:**
   - **From Supply Chain:** Use the **Select Supply Request** dropdown to browse **approved** Supply Chain requests grouped by department. Only remaining eligible quantities (approved quantity minus units already queued in active FTM deliveries) can be selected. Direct browsing of the full Supply Chain inventory is intentionally disabled to protect confidential stock records.
   - **Custom Cargo:** Supported for `business_parcel` and `interdepartmental_transfer` requests where applicable.
5. **Transportation Requirements:** Preferred vehicle type, total weight (kg), package count, loading/unloading assistance flags, and special handling instructions.
6. **Attachments (Optional):** Upload up to **10 files**, max **10 MB per file**, **25 MB total** across four categories:
   - `delivery_documents`
   - `packing_list`
   - `supporting_documents`
   - `additional_photos`

### Step 3: Track, Respond to Clarifications, or Cancel
- The requester dashboard polls every **15 seconds** while visible.
- Click any request to view its complete details, timeline, assigned vehicle/driver status (once dispatched by FTM), and signed attachment download links.
- If FTM marks a request `clarification_requested`, submit your reply directly from the request detail view.
- You may cancel a request **before pickup** with a cancellation reason. Completed or in-transit trips follow FTM's exception and return-to-origin workflow instead.

---

## 5. API Reference

All `/api/delivery-portal/*` endpoints require an active department portal session via **either**:
- HTTP-only cookies (`ftm_portal_access_token` / `ftm_portal_refresh_token`) automatically set on login, **or**
- `Authorization: Bearer <access_token>` header.

State-changing auth requests (`POST`, `PATCH`, `DELETE` on `/api/delivery-portal/auth`) validate the `Origin` header against the host.

### 5.1 Authentication — `/api/delivery-portal/auth`

| Method | Purpose | Body / Notes |
| :--- | :--- | :--- |
| `GET` | Check current session | Returns `{ authenticated: true, user }` or `401` |
| `POST` | Sign in | `{ "email": "dept@airship-express.com", "password": "********" }` — sets HTTP-only cookies and returns `{ authenticated, user, message }` |
| `PATCH` | Refresh session | Uses `ftm_portal_refresh_token` cookie and issues refreshed cookies |
| `DELETE` | Sign out | Clears both portal auth cookies |

### 5.2 Delivery Requests — `/api/delivery-portal/requests`

#### `GET /api/delivery-portal/requests`
Lists delivery requests visible to the signed-in user (scoped strictly to their department for non–Supply Chain requesters).

**Optional query parameters:**
- `status` — filter by `IncomingTransportStatus`
- `priority` — `Low` | `Normal` | `High` | `Urgent`
- `request_type` — `company_supplies` | `interdepartmental_transfer` | `warehouse_to_branch` | `business_parcel`
- `search` — search reference numbers, descriptions, or addresses
- `includeLocations` — defaults to `true`; set `false` to omit registered warehouse/branch locations

**Response (`200`):**
```json
{
  "user": { "id": "...", "email": "...", "department_name": "...", "is_supply_chain_department": false },
  "requests": [],
  "summary": {},
  "registeredLocations": [],
  "departments": [{ "id": "...", "name": "..." }],
  "synced_at": "2026-12-22T00:00:00.000Z"
}
```

#### `POST /api/delivery-portal/requests`
Submits a new delivery request to FTM. Accepts either:
- `application/json`, or
- `multipart/form-data` with a JSON string in the `payload` field plus optional file fields (`delivery_documents`, `packing_list`, `supporting_documents`, `additional_photos`).

**Example JSON payload:**
```json
{
  "idempotency_key": "ops-20261222-001",
  "request_type": "company_supplies",
  "request_priority": "Normal",
  "requested_delivery_date": "2026-12-23",
  "preferred_delivery_time": "10:00",
  "purpose_of_transportation": "Branch replenishment",
  "pickup_location_name": "Airship Supply Chain Warehouse",
  "pickup_complete_address": "Quintin Paredes St., Binondo, Manila, Metro Manila",
  "pickup_contact_person": "Warehouse Coordinator",
  "pickup_contact_number": "09170000001",
  "destination_branch": "Makati Branch",
  "delivery_complete_address": "Ayala Ave., Bel-Air, Makati, Metro Manila",
  "recipient_name": "Branch Receiver",
  "recipient_contact_number": "09170000002",
  "delivery_destinations": [
    {
      "name": "Makati Branch",
      "address": "Ayala Ave., Bel-Air, Makati, Metro Manila",
      "recipient_name": "Branch Receiver",
      "recipient_contact_number": "09170000002",
      "delivery_instructions": "Deliver to receiving bay"
    }
  ],
  "items": [
    {
      "sc_request_id": "<approved-sc-request-uuid>",
      "sc_request_number": "PR-2026-001",
      "sc_item_id": "<approved-sc-item-id>",
      "item_name": "Bond Paper A4",
      "item_category": "Office Supplies",
      "quantity": 5,
      "unit_of_measurement": "reams",
      "total_weight_kg": 10
    }
  ],
  "preferred_vehicle_type": "Van",
  "loading_assistance_required": false,
  "unloading_assistance_required": false,
  "additional_remarks": "Handle dry"
}
```

**Response (`201`):**
```json
{
  "success": true,
  "request": { "id": "...", "request_reference": "DREQ-...", "status": "pending_review" },
  "message": "Delivery request DREQ-... submitted to FTM."
}
```

> **Restricted Fields (`400 Bad Request`):** Never include `assigned_vehicle_id`, `assigned_driver_id`, `route_plan_id`, `status`, `trip_status`, `delivery_proof_url`, or `completion_remarks` in a portal submission. These are managed exclusively by FTM.

### 5.3 Single Request Actions — `/api/delivery-portal/requests/[id]`

Accepts the request UUID or reference number as `[id]`.

| Method | Purpose | Body |
| :--- | :--- | :--- |
| `GET` | Retrieve full request details, items, attachments, and event timeline | — (`403` if request belongs to another department) |
| `PATCH` | Respond to an FTM clarification request | `{ "action": "respond_clarification", "response": "Updated gate contact number." }` |
| `PATCH` | Cancel a request before pickup | `{ "action": "cancel", "reason": "No longer needed." }` |

### 5.4 Approved Supply Chain Requests — `/api/delivery-portal/supply-requests`

- **`GET /api/delivery-portal/supply-requests`**
- Returns approved Supply Chain supply requests grouped by department, including already-committed and remaining selectable quantities (`selectable_qty`, `eligible_for_transport`).
- Non–Supply Chain users only see requests for their own department; Supply Chain users see all active departments.
- **Query parameters:** `q` (search up to 120 chars), `id` (specific request ID/number), `includeReference` (`true`/`false`, defaults to `true`).
- Confidential stock/admin fields (`in_stock`, `admin_notes`, `reviewed_by`) are stripped before returning.

### 5.5 Disabled Catalog Endpoint — `/api/delivery-portal/catalog`

- **`GET /api/delivery-portal/catalog`** intentionally returns **`403 Forbidden`** after authentication.
- Direct browsing of the full Supply Chain inventory catalog is disabled to preserve confidentiality between Supply Chain and FTM. Always use **`GET /api/delivery-portal/supply-requests`** instead.

### 5.6 Branch & Location Lookup APIs (Dependent Dropdowns)

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/branches?status=active` | Retrieve active Metro Manila branches |
| `GET` | `/api/branches/[id]/locations?status=active` | Retrieve active sub-locations for a selected branch |
| `GET` | `/api/locations` | Retrieve active locations with optional filtering (`branchId`, `branchCode`, `city`, `barangay`, `q`) |

Authenticated via portal session, FTM staff session, or server-to-server `x-api-key` header. See `branch-location-api-guide.md` for full schemas.

### 5.7 Server-to-Server Supply Chain Intake (Backend Integration)

For backend-to-backend integration from the Supply Chain system (not browser clients):

- **`GET /api/integration/supply-chain/transportation-requests`** — Filter with `request_reference`, `requester_email`, `department`.
- **`POST /api/integration/supply-chain/transportation-requests`** — Submit a transportation request as JSON (supports optional base64 `attachments` array with `category`, `file_name`, `content_type`, `base64`).
- **Authentication:** Requires server-side integration header (`x-api-key: <SC_FLEET_API_KEY>` or `Authorization: Bearer <SC_FTM_INTEGRATION_SECRET>`). Never expose integration secrets in frontend code.

---

## 6. Request Status Lifecycle

| Status | Meaning |
| :--- | :--- |
| `pending_review` | Submitted to FTM and waiting for Fleet Manager review |
| `clarification_requested` | FTM requested additional details; requester should respond via `PATCH` |
| `approved` | Approved for planning (does not assign a driver/vehicle yet) |
| `rejected` | Rejected by FTM with a recorded reason |
| `scheduled` | Included in a planned delivery schedule / route plan |
| `assigned` | Driver and vehicle assigned by FTM |
| `partially_picked_up` | Some items collected from pickup location |
| `in_transit` | Items picked up and en route to destination(s) |
| `partially_delivered` | Some items delivered; remaining items still active or returning |
| `returning` | Undelivered items after pickup are returning to origin |
| `returned` | Return-to-origin handover confirmed with proof |
| `completed` | All items successfully delivered with confirmation |
| `cancelled` | Cancelled before pickup with reason preserved in audit history |

---

## 7. Key Business Rules & Policies

- **Metro Manila (NCR) Only:** All pickup locations and delivery destinations must fall within the 17 official NCR LGUs (*Caloocan, Las Piñas, Makati, Malabon, Mandaluyong, Manila, Marikina, Muntinlupa, Navotas, Parañaque, Pasay, Pasig, Pateros, Quezon City, San Juan, Taguig, Valenzuela*). Locations or coordinates outside Metro Manila are rejected with HTTP `400`.
- **Idempotency:** Always send a unique `idempotency_key` on `POST /api/delivery-portal/requests`. Retrying the same key with the same payload safely returns the existing request; reusing a key with a modified payload is rejected.
- **Attachment Limits:** Up to 10 files, 10 MB per file, 25 MB total. Files are stored in a private bucket and accessed through short-lived signed URLs.
- **Quantity Protection:** When referencing an approved Supply Chain request, the server verifies fresh approved/available quantities and blocks duplicate over-allocation across active FTM requests.
- **No Unnecessary Data Exposure:** Confidential Supply Chain stock balances, suppliers, procurement costs, and internal admin notes are never exposed to requesting departments or FTM.

---

## 8. Common Error Codes

| HTTP Status | Meaning / How to Resolve |
| :--- | :--- |
| `400` | Missing/invalid fields, out-of-NCR pickup/destination address or coordinates, missing `receiving_department` on transfers, invalid `PATCH` action, or restricted FTM-only fields included in payload |
| `401` | Not signed in or expired session — call `PATCH /api/delivery-portal/auth` to refresh or sign in again at `/ftm/request-login` |
| `403` | Invalid origin header, unverified email, inactive account, unauthorized role, cross-department access attempt, or calling disabled `/api/delivery-portal/catalog` |
| `404` | Delivery request ID/reference not found |
| `409` | Idempotency conflict or duplicate/over-allocated supply quantities |
| `413` | Attachment limits exceeded (max 10 files, 10 MB each, 25 MB total) |
| `423` | Account temporarily locked after repeated failed logins — wait for `retryAfterSeconds` |
| `502` | Live Supply Chain request feed temporarily unavailable — retry after a moment |
| `503` | Portal database migration or Supabase service role not configured in environment |

---

## 9. Deployment & Migration Notes (Administrators)

Required migrations in the FTM Supabase project (run in order via SQL Editor or migration helper):
1. `app/(ftm)/supabase/migrations/20261214_delivery_request_portal.sql`
2. `app/(ftm)/supabase/migrations/20261215_department_portal_isolation.sql`

```powershell
# Or apply using the migration script (requires FTM_DATABASE_URL in app/(ftm)/.env)
node "app/(ftm)/scripts/apply-delivery-portal-migrations.mjs"
```

Never commit `.env*` files, database URIs, passwords, API keys, or service-role keys.
