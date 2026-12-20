# FTM ↔ Freight & Shipment Integration Guide (Shared Supabase Primary)

This document defines the FTM-only integration between **Fleet & Transportation Management (FTM)** and the external **Freight & Shipment** shared Supabase project (`https://rfsljvdhluamauoubbll.supabase.co`). Because the Freight & Shipment web app runs locally on a separate developer's computer (`localhost:3001` is not remotely accessible), **Shared Supabase is the primary communication channel** for the current deployment.

All code, migrations, and API routes live strictly inside `app/(ftm)/`—no Freight & Shipment source files, schemas, or workflows were modified.

---

## 1. Architecture & Workflow Overview

```
Shared Freight & Shipment Supabase (Primary Channel)
  ├── public.shipment_dispatches (dispatch_target='FLEET', dispatch_status IN ('PENDING','RETRY'))
  ├── public.shipments (minimal transportation allowlist only; zero billing/COD columns)
  ├── public.shipment_destinations & public.hubs (minimal address allowlists)
  └── Verified Outbound RPCs: /rpc/receive_external_tracking_update & /rpc/post_tracking_update
           │
           ▼  Automatic polling on Parcel Operations load (30s cooldown) or Manual / Cron Sync
FTM Parcel Operations (/vrds/parcels)
  ├── Validates & strips financial keys from raw_payload (`cod_amount`, `shipping_fee`, etc.)
  ├── Preserves dispatch.id, shipment_id, target_code, external_reference, sent_at, tracking_number
  ├── Idempotent insert into public.parcels (`id = FRT-<shipment_id>`, status = `picked_up`, unassigned)
  ├── Acknowledges shipment_dispatches (`dispatch_status = 'ACKNOWLEDGED'`, `external_reference`, `acknowledged_at`)
  └── Full FTM control: Parcel Operations -> Route Planning -> Assignment -> Active Trips -> POD
```

> **Optional Remote HTTP API**: If Freight is later deployed on a public HTTPS domain, set `FTM_FREIGHT_API_BASE_URL=https://...` and `FTM_FREIGHT_PREFER_HTTP_API=true` (plus `FTM_FREIGHT_API_TOKEN`) to prefer `GET /api/integrations/dispatches?target=FLEET&status=PENDING` with automatic Shared Supabase fallback. Localhost URLs (`localhost:3001` / `127.0.0.1:3001`) are ignored automatically unless `FTM_FREIGHT_ALLOW_LOCAL_HTTP_API=true`.

---

## 2. Server-Only Environment Configuration (`app/(ftm)/.env`)

Never prefix these variables with `NEXT_PUBLIC_` and never expose them in browser code:

| Variable | Purpose |
| --- | --- |
| `FTM_FREIGHT_SUPABASE_URL` | Shared Freight & Shipment Supabase project URL |
| `FTM_FREIGHT_SUPABASE_SERVICE_ROLE_KEY` | Server-only Freight `service_role` key (`sb_secret_...` or legacy JWT with `role=service_role`) |
| `FTM_FREIGHT_WEBHOOK_SECRET` | Shared secret / HMAC-SHA256 key authenticating inbound push webhooks & cron sync calls |
| `FTM_FREIGHT_API_TOKEN` | *(Optional)* Bearer token for remote Freight HTTP API |
| `FTM_FREIGHT_API_BASE_URL` | *(Optional, remote HTTPS only)* Disabled while Freight runs on another developer's `localhost:3001` |
| `FTM_FREIGHT_PREFER_HTTP_API` | *(Optional)* Set `true` only when a reachable remote HTTPS Freight API is configured |
| `FTM_FREIGHT_STATUS_WEBHOOK_URL` | *(Optional)* Dedicated Freight HTTP status-callback URL if added later |

---

## 3. Minimal Column Allowlists (Data Minimization)

FTM only queries transportation-required columns from Freight:
- `public.shipment_dispatches`: `id,shipment_id,dispatch_target,target_code,dispatch_status,payload,external_reference,last_error,sent_at,acknowledged_at,created_at,updated_at`
- `public.shipments`: `id,reference,tracking_number,shipper,consignee,client_name,origin,destination,status,workflow_state,cargo_type,weight_kg,description,dimensions,length_cm,width_cm,height_cm,recipient_phone,expected_delivery_date,service_type,current_hub_id,current_lat,current_lng,archived_at,created_at`
- `public.shipment_destinations`: `shipment_id,address_line_1,address_line_2,barangay,city_municipality,province_or_region,postal_code,normalized_address`
- `public.hubs`: `id,name,code,address,city,province`

`sanitizeFreightRawPayload()` additionally strips confidential financial/internal keys (`cod_amount`, `shipping_fee`, `base_shipping_fee`, `additional_charges`, `total_shipping_fee`, `payment_reference`, `billing_account`, `walk_in_transaction_id`, `seller_id`, `client_id`) before saving `raw_payload`.

---

## 4. Verified Outbound RPC Signatures & Status Mapping

- **`/rpc/receive_external_tracking_update`**: `p_source_system`, `p_external_tracking_number`, `p_status`, `p_external_event_id`, `p_location`, `p_message`, `p_occurred_at`, `p_raw_payload`
- **`/rpc/post_tracking_update`**: `p_shipment_id` (UUID), `p_status` (`public.shipment_status`), `p_message`, `p_location`, `p_lat`, `p_lng`, `p_progress`

| FTM Lifecycle Event | Freight `shipment_status` Enum | Progress | Hooked FTM Route(s) |
| --- | --- | --- | --- |
| `picked_up` / `pickup_confirmed` / `collected` | `Picked Up` | 30% | `trips/[id]/pickup-confirmation`, `route-plans/[id]/collect-parcel`, `parcels/[id]` |
| `in_transit` / `started` | `In Transit` | 55% | `trips/[id]/start`, `ftmTrips.ts`, `parcels/[id]` |
| `out_for_delivery` | `Out for Delivery` | 80% | `ftmTrips.ts`, `parcels/[id]` |
| `delivered` / `completed` | `Delivered` | 100% | `trips/[id]/complete`, `ftmTrips.ts`, `parcels/[id]` |
| `failed_delivery` / `delayed` / `exception` | `Delivery Failed` | 80% | `ftmTrips.ts`, `parcels/[id]` |
| `returned` / `returning` / `returned_to_origin` | `Returned` | 100% | `ftmTrips.ts`, `parcels/[id]` |
| `cancelled` | `Cancelled` | 0% | `bookings/[id]` (`action: "cancel"`), `ftmTrips.ts`, `parcels/[id]` |

---

## 5. Health Check & Audit Endpoints

- `GET /api/freight-integration/sync?autoSync=true` (`vrds.view`): Automatically polls Shared Supabase (30s cooldown), probes live connectivity (`health.status`: `healthy` | `degraded` | `unconfigured`, `latencyMs`, `pendingDispatches`), and returns summary counts, preserved shipment records, and sync logs.
- `POST /api/freight-integration/sync` (`vrds.update` or `verifyFreightWebhookAuth`): Runs an immediate sync + optional `{ "retryFailed": true }`.
- `POST /api/freight-integration/retry` (`vrds.update`): Retries failed/pending_retry inbound acknowledgments or outbound RPC pushes.
- `POST|GET /api/integration/freight/shipments` (`verifyFreightWebhookAuth`): Signed webhook receiver & live health/contract endpoint.
