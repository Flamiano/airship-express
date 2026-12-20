# Supply Chain ↔ FTM Warehousing Fleet Delivery API Contract

This document reflects the official **Warehousing-Fleet-API-Guide** and the division of responsibilities between **Supply Chain** (`app/(supplyChain)`) and **Airship Express FTM** (`app/(ftm)` + `driver-app`).

## Division of Responsibilities

- Supply Chain owns purchase requisitions, item approval, availability, reservations, and stock movements.
- Supply Chain submits Stage 2 (`Delivery Requested`) and owns stock reservation and movement.
- FTM reads the approved Supply Chain dropdown for source request/item IDs and quantities, then imports the existing delivery for transportation review, route planning, and assignment. It does not submit or duplicate Stage 2.
- The department delivery request portal remains available for transport requests that do not originate from a Supply Chain requisition.
- FTM handles pickup and delivery confirmation through Stage 3/4. Only Supply Chain changes warehouse stock.

---

## 1. Server-Only Environment Variables (FTM & Driver App)
Configure strictly in server environment variables (never hardcode or expose via `NEXT_PUBLIC_*`):

| Variable | Purpose |
| --- | --- |
| `SC_FLEET_API_KEY` | Sent in `x-api-key` header on calls to Supply Chain `/api/warehousing/fleet/*`. |
| `SC_FLEET_API_BASE_URL` | Base origin of Supply Chain (e.g., `https://sc.airship-express.com`). |
| `SC_ITEMS_API_URL` | Optional override for Stage 1 `GET /api/warehousing/fleet/approved-requests`. |
| `SC_ITEM_STATUS_API_URL` | Optional override for Stage 3/4/Cancel `POST /api/warehousing/fleet/status`. |
| `SC_FTM_INTEGRATION_SECRET` | Shared secret verified by `GET/POST /api/integration/supply-chain/transportation-requests`. |

---

## 2. API Stages Used by FTM

### Stage 1 — View Approved Supply Chain Requests (`GET /api/warehousing/fleet/approved-requests`)
- **Headers:** `x-api-key: <SC_FLEET_API_KEY>`
- **Optional Query Params:** `?id=<request_id_or_number>&q=<search>`
- **FTM Proxy:** `GET /api/transportation-requests/approved-requests` (requires `vrds.view`).
- Displays `request_number`, `department`, `branch`, `delivery_location`, original `items[].item_id`, item descriptions, and `items[].available_to_issue` in the `/ftm/request-portal` Supply Request selector.

### Stage 2 - Supply Chain submits Delivery Requested

Supply Chain submits the delivery request against the approved requisition and selected items. FTM never calls the Stage 2 write endpoint. The FTM request portal displays approved, currently available Supply Chain items as a selector and retains the source request and item IDs with the transportation request. When Supply Chain's integration reports `Delivery Requested`, FTM imports the original delivery for review and assignment. Pending requests and unavailable items are not exposed by the documented approved-requests endpoint.

### Stage 3 — Driver Picks Up Items (`POST /api/warehousing/fleet/status`)
- **Triggered by:** Driver App pickup completion (`POST /api/trips/:id/stops/:seq/complete`, `POST /api/trips/:id/pickup-confirmation`) or FTM pickup confirmation (`PATCH /api/transportation-requests/[id]` with `action: "pickup_items"`, `POST /api/trips/[id]/pickup-confirmation`).
- **Headers:** `x-api-key: <SC_FLEET_API_KEY>`, `Content-Type: application/json`
- **Body:**
```json
{
  "request_id": "<sc_purchase_request_id>",
  "request_number": "PR-2026-0042",
  "fleet_delivery_id": "<fleet_delivery_id>",
  "status": "On the Way",
  "performed_by": "Actor Name",
  "driver_name": "Assigned Driver Name",
  "notes": "Driver confirmed pickup",
  "items": [{ "item_id": "<sc_item_id>", "item_code": "SKU-001" }]
}
```
- Also supports `"status": "Picked Up"`. Deducts warehouse stock once per item in Supply Chain.

### Stage 4 — Delivery Completed (`POST /api/warehousing/fleet/status`)
- **Triggered by:** Driver App delivery confirmation with Proof of Delivery (`POST /api/trips/:id/stops/:seq/complete`, `POST /api/trips/:id/complete`) or FTM delivery confirmation (`PATCH /api/transportation-requests/[id]` with `action: "deliver_items"`, requiring POD/recipient confirmation).
- **Body:** same shape with `"status": "Completed"`.
- Marks matched Supply Chain items `"Released"` (`is_released: true`) with zero additional stock change.

### Pre-Stage-3 Cancellation (`status: "Cancelled"`)
- Permitted **only before Stage 3** (while items are still `"Delivery Requested"` / not yet picked up).
- Triggered if a Fleet Manager rejects an un-picked request or a Driver cancels at the pickup stop before collection.

### Honest Failure & Retry Handling
- Failures never mutate Supply Chain tables directly and never fake success: affected items are marked `sync_failed` with full audit entries in `sync_logs` so authorized Fleet Managers can safely trigger **Retry Sync**.

## Operational steps

1. Authorized staff open **FTM Request Portal > Supply Request** to review the approved Supply Chain requisition and select available item quantities.
2. Enter delivery details, select quantities and submit. Confirm the item synchronization status is **Delivery Requested**. Existing reservations are reused.
3. A fleet manager reviews and approves the incoming request, then schedules and assigns a valid vehicle and driver. Pickup confirmation sends **On the Way** or **Picked Up**, using the same Fleet reference and original item IDs. Supply Chain deducts stock once.
4. Confirm the recipient and proof of delivery, then complete delivery. FTM sends **Completed**; Supply Chain returns line items as **Released**, with no further stock change. Existing trip closure and history behavior is preserved.

Cancel only pending items before pickup. After pickup, use the established delivery exception/return workflow. If a pickup synchronization failed before physical completion, **Retry Sync** acknowledges pickup first, then completion; completion is not sent while pickup remains unacknowledged.

Local authentication was configured with the approved private shared-environment exception: the Supply Chain server reads `SUPPLYCHAIN_FLEET_API_KEY`, and FTM sends its server-only `SC_FLEET_API_KEY` in the `x-api-key` header. Read-only live checks now return HTTP 200 both directly and through the authenticated FTM approved-requisitions proxy. No Supply Chain source code changed. No real warehouse request was reserved, dispatched, cancelled or completed during verification.
