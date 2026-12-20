# FTM Centralized Branch & Location API Guide (Supply Chain Integration)

This guide documents the secure, server-backed **Branch and Location Management** API endpoints exposed by **FTM (Fleet & Transportation Management)** so the **Supply Chain Request Portal** can populate dynamic, dependent **Branch → Location** dropdowns without duplicating records or hardcoding values.

---

## Base URLs

| Environment | Base URL |
|---|---|
| Local Development | `https://ftm.localhost:3000` |
| Production | `https://ftm.airship-express.com` |

---

## Authentication

Supply Chain backend / server routes must authenticate using the shared server-side integration key (never expose this secret in browser code):

- Header option A: `x-api-key: <SC_FLEET_API_KEY>`
- Header option B: `x-airship-integration-secret: <SC_FTM_INTEGRATION_SECRET>`
- Header option C: `Authorization: Bearer <SC_FTM_INTEGRATION_SECRET>`

FTM staff and Delivery Request Portal users may call the same read endpoints using their active session cookies.  
Create/update/deactivate operations (`POST`, `PATCH`, `DELETE`) require an authenticated FTM **admin** or **fleet_manager** session.

---

## Endpoints

### 1. List Active Branches
`GET /api/branches`

Query parameters:
- `status` (optional): `active` (default), `inactive`, or `all`
- `q` (optional): Search term matching branch code, name, address, city, or barangay
- `city` (optional): Filter by city/municipality
- `includeLocations` (optional): `true` to embed each branch's locations

**Sample Response (`200 OK`):**
```json
{
  "branches": [
    {
      "id": "10000000-0000-4000-8000-000000000001",
      "branch_code": "MNL-HQ",
      "branch_name": "Manila HQ (Binondo Hub)",
      "branch_address": "Quintin Paredes St., Binondo, Manila, Metro Manila",
      "city_municipality": "Manila",
      "barangay": "Barangay 291 (Binondo)",
      "latitude": 14.6019,
      "longitude": 120.9749,
      "status": "active",
      "location_count": 4,
      "active_location_count": 4,
      "created_at": "2026-12-20T00:00:00.000Z",
      "updated_at": "2026-12-20T00:00:00.000Z"
    }
  ],
  "total": 1,
  "migrationPending": false
}
```

### 2. List Locations for a Specific Branch (Dependent Dropdown)
`GET /api/branches/:id/locations`

Query parameters:
- `status` (optional): `active` (default), `inactive`, or `all`
- `q` (optional): Search term matching location name, building, floor, room/department, or specific address

**Sample Response (`200 OK`):**
```json
{
  "branch": {
    "id": "10000000-0000-4000-8000-000000000001",
    "branch_code": "MNL-HQ",
    "branch_name": "Manila HQ (Binondo Hub)",
    "city_municipality": "Manila",
    "barangay": "Barangay 291 (Binondo)",
    "latitude": 14.6019,
    "longitude": 120.9749,
    "status": "active"
  },
  "locations": [
    {
      "id": "20000000-0000-4000-8000-000000000002",
      "branch_id": "10000000-0000-4000-8000-000000000001",
      "location_name": "Bldg A - Admin & HR Office",
      "building_name": "Building A",
      "floor_number": "3rd Floor",
      "room_or_department": "Administration / HRMS",
      "specific_address": "Suite 301, Building A, Binondo, Manila",
      "latitude": 14.60205,
      "longitude": 120.97505,
      "status": "active",
      "created_at": "2026-12-20T00:00:00.000Z",
      "updated_at": "2026-12-20T00:00:00.000Z"
    }
  ],
  "total": 1,
  "migrationPending": false
}
```

### 3. List / Filter All Locations
`GET /api/locations`

Query parameters:
- `branchId` / `branch_id` (optional): Filter by branch UUID
- `branchCode` / `branch_code` (optional): Filter by branch code (e.g. `MNL-HQ`)
- `city` (optional): Filter by city/municipality
- `barangay` (optional): Filter by barangay
- `status` (optional): `active` (default), `inactive`, or `all`
- `q` (optional): Search term across location and branch fields

**Sample Response (`200 OK`):**
```json
{
  "locations": [
    {
      "id": "20000000-0000-4000-8000-000000000001",
      "branch_id": "10000000-0000-4000-8000-000000000001",
      "location_name": "Bldg A - Main Receiving Dock",
      "building_name": "Building A",
      "floor_number": "Ground Floor",
      "room_or_department": "Central Receiving & Dispatch",
      "specific_address": "Loading Bay 1-3, Quintin Paredes St., Binondo, Manila",
      "latitude": 14.6019,
      "longitude": 120.9749,
      "status": "active",
      "branch": {
        "id": "10000000-0000-4000-8000-000000000001",
        "branch_code": "MNL-HQ",
        "branch_name": "Manila HQ (Binondo Hub)",
        "city_municipality": "Manila",
        "barangay": "Barangay 291 (Binondo)",
        "status": "active"
      }
    }
  ],
  "total": 1,
  "migrationPending": false
}
```

### 4. Management Endpoints (FTM Admin / Fleet Manager Only)
- `POST /api/branches` — Create branch (`409` on duplicate `branch_code` or `branch_name`)
- `PATCH /api/branches/:id` — Update branch fields or reactivate (`status: "active"`)
- `DELETE /api/branches/:id` — Soft-deactivate branch (`status: "inactive"`, preserves delivery history)
- `POST /api/branches/:id/locations` — Create location under branch (`409` on duplicate name within branch)
- `POST /api/locations` — Create location (body must include `branch_id`)
- `PATCH /api/locations/:id` — Update location fields or reactivate
- `DELETE /api/locations/:id` — Soft-deactivate location (`status: "inactive"`, preserves delivery history)

---

## Error Responses

| Status | Meaning |
|---|---|
| `400` | Missing or invalid input (e.g., empty branch code, out-of-range coordinates) |
| `401` | Missing or invalid authentication credential |
| `403` | Authenticated user lacks `admin` or `fleet_manager` permission for write actions |
| `404` | Branch or location ID not found |
| `409` | Duplicate branch code/name or duplicate location name within the same branch |

---

## Supply Chain Server-Side Proxy Example (Next.js App Router)

```ts
// Example server-side fetch inside Supply Chain (never expose SC_FLEET_API_KEY in client code)
export async function fetchFtmBranches() {
  const res = await fetch(`${process.env.FTM_API_BASE_URL}/api/branches?status=active`, {
    headers: { "x-api-key": process.env.SC_FLEET_API_KEY || "" },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`FTM branches error: ${res.status}`);
  return res.json();
}

export async function fetchFtmBranchLocations(branchId: string) {
  const res = await fetch(
    `${process.env.FTM_API_BASE_URL}/api/branches/${encodeURIComponent(branchId)}/locations?status=active`,
    {
      headers: { "x-api-key": process.env.SC_FLEET_API_KEY || "" },
      cache: "no-store",
    }
  );
  if (!res.ok) throw new Error(`FTM locations error: ${res.status}`);
  return res.json();
}
```
