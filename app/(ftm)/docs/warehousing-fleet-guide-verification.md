# Warehousing Fleet API verification

The supplied contract is implemented through FTM's server-only Supply Chain client. The API credential is kept in the ignored FTM environment file and is never sent to the browser.

| Stage | FTM behavior | Supply Chain stock behavior |
| --- | --- | --- |
| 1 - Approved requisitions | Supply Request selector on the FTM Request Portal. Exact PR and item IDs, departments, branches and delivery locations are preserved. Unavailable or unknown stock is not presented as issuable stock. | Read only |
| 2 - Delivery Requested | Supply Chain submits the delivery request. FTM imports the resulting original delivery into Fleet Operations on the Request Portal for review and assignment; it does not call Stage 2. | Reserve selected quantities; no deduction |
| 3 - On the Way / Picked Up | Pickup confirmation sends the original fleet reference, PR identifier and selected item IDs to `/api/warehousing/fleet/status`. Explicit acknowledgements and already-deducted flags are retained. | Supply Chain deducts once |
| 4 - Completed | Completion sends the same identifiers and records the returned line-item Released status. A response claiming a new stock deduction is treated as a synchronization failure. | No additional deduction |

FTM does not write directly to Supply Chain stock tables. Empty acknowledgements, HTTP failures and missing per-item results are synchronization failures. Failed pickup synchronization is recovered before retrying completion. Cancellation is restricted to pending items before pickup; picked-up items use the existing return workflow.

Local API authentication is configured using the supplied key. With the approved exception for the private shared `.env.local`, the local Supply Chain handler now receives `SUPPLYCHAIN_FLEET_API_KEY`; FTM sends its server-only `SC_FLEET_API_KEY` in the `x-api-key` header. No Supply Chain source code was changed.

Read-only live verification passed:
- Supply Chain approved-requests endpoint: HTTP 200, success, one approved requisition.
- Authenticated FTM approved-requests proxy: HTTP 200, live API configured, one approved requisition, no warnings.
- Current local FTM `SC_FLEET_API_BASE_URL`: `https://localhost:3000`.

Staff workflow: **FTM Request Portal > Supply Request** to select Supply Chain items. Supply Chain submits Delivery Requested; FTM imports that delivery into the **Fleet Operations** tab on the same portal for review, route planning and assignment. The legacy Incoming Delivery Requests URL redirects to the portal.


Contract regression tests exercise exact ID preservation, positive stock availability, dispatch retries, Released completion, partial failures, invalid acknowledgements, completion stock invariants and ordered recovery. No real warehouse request was reserved, dispatched, cancelled or completed during these checks.

Targeted regression suite: 32 tests passed. Targeted TypeScript and ESLint checks passed. External warehouse write stages are covered by contract fixtures; live warehouse writes were intentionally not executed.
