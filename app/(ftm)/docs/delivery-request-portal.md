# FTM Department Delivery Request Portal

Department login: `/ftm/request-login`
Requester dashboard and delivery form: `/ftm/request-portal`
Fleet management: `/vrds/incoming-requests`

Implemented entirely inside `app/(ftm)`. The portal uses the existing FTM Supabase Auth accounts, department registry, bookings, private attachment storage, request envelopes, audit events, and fleet dispatch services. It creates no second Supply Chain submission workflow and no duplicate request table.

Administrators provision accounts through FTM User Management with role `department_requester`, an active department, and active employment/account status. Portal authorization uses persisted profiles and server-controlled metadata, never editable user metadata. Staff retain their existing fleet sign-in flow. Department accounts cannot enter staff APIs.

Requests support four request types, multiple cargo items and destinations, priorities, pickup and recipient contacts, delivery dates/times, handling instructions, vehicle preferences, and private attachments. Request references and request dates are generated on the server. Required/conditional fields, dates, quantities, file types/sizes, external references and department-scoped idempotency are checked server-side. Retrying a successful submission returns the existing request; changing its payload under the same key is rejected.

Supply Chain users track their existing imported records and references. Fleet staff select eligible approved Supply Chain items in the Supply Request selector; Supply Chain submits Delivery Requested and FTM imports that original delivery for review, scheduling, assignment and routing. Warehousing and other authorized departments can submit transport requests directly. FTM managers review, request clarification, approve/reject with reasons, and use the existing scheduling/assignment/routing workflow. Approval does not assign resources or create a trip. Fleet review and assignment now live in the Fleet Operations tab at `/ftm/request-portal`; the legacy `/vrds/incoming-requests` path redirects there.

Portal sessions use HTTP-only cookies with automatic renewal. Dashboards and detail timelines poll every 15 seconds while visible. Attachments use a private bucket, authorized short-lived signed URLs, and limits of 10 files, 10 MB each, 25 MB total. Mobile request cards expose status and tracking actions without horizontal scrolling. Detail dialogs support keyboard dismissal and focus containment.

## Database isolation installed and verified

The department registry has been seeded and `20261215_department_portal_isolation.sql` has been applied through the FTM project's Supabase SQL Editor. The live test now passes both API-level and direct Supabase database isolation.

The migration adds restrictive access rules for the two incoming request booking types, protects requester account authority, and preserves existing policies and unrelated booking types. It prevents requester department changes and role escalation. Service-role-backed portal APIs continue enforcing department ownership; approved fleet staff retain operational access. No credentials are embedded in client code.

The new portal data endpoints also check for the migration RPC and return HTTP 503 on an unconfigured environment, preventing department intake before the database policies are installed.

Set `FTM_DATABASE_URL` in `app/(ftm)/.env` to the actual FTM PostgreSQL connection URI, including the database password. An HTTPS Supabase API URL is insufficient. Use the FTM project's Session pooler URI where direct IPv6 connectivity is unavailable. Then run from the repository root:

```powershell
node "app/(ftm)/scripts/apply-delivery-portal-migrations.mjs"
```

Alternatively, run both migration files in the FTM project's Supabase SQL Editor, in order:

1. `supabase/migrations/20261214_delivery_request_portal.sql`
2. `supabase/migrations/20261215_department_portal_isolation.sql`

The migrations are repeatable. The application test runner reads administrator test credentials as JSON from stdin; it never writes passwords, cookies, tokens or API keys to its report. It creates and cleans up its own temporary accounts and requests. Reports and responsive screenshots are under `docs/portal-qa/`. The runner exits nonzero if database isolation or any other workflow check fails. The migration helper uses the published Supabase database CA certificate with TLS verification enabled.

## Verification

- 32 targeted regression tests passed across portal authorization, idempotency, department isolation, Supply Chain ownership, trip lifecycle, and map filtering.
- Targeted TypeScript check passed using `scripts/tsconfig.portal-check.json`.
- ESLint passed for the portal pages, API routes, authentication and shared intake service.
- Live evidence: `docs/portal-qa/results.json`.
- Live checks passed with separate Operations and Administration accounts: browser sign-in, visible form submission, idempotent retry, private attachment upload and signed download, Incoming Delivery Requests visibility, clarification and response, approval without assignment, rejection, automatic requester updates, session renewal, and sign-out.
- Security checks passed for cross-department API reads/writes, direct booking reads, direct attachment downloads, requester department changes, and forged editable role metadata.
- All temporary test accounts, requests, notifications and attachments were cleaned up.
- Desktop and mobile screenshots are saved with the live report. No real vehicle or driver was dispatched during verification.

## Supply Chain portal design alignment

The FTM login, department workspace, delivery form, and tracking dialog use portal-scoped CSS matching Supply Chain's blue-gray surfaces, raised cards, inset fields, pink pill actions, and floating navigation. FTM keeps its own branding and request workflow. Desktop forms include a live summary of cargo, destinations, weight, schedule, and priority. Mobile navigation and dark mode remain available.

Design verification uses `scripts/qa-portal-design.mjs`, with department test credentials supplied as JSON on stdin. It signs in and checks refresh, status filters, form-summary updates, mobile navigation, dark mode, runtime errors, and horizontal overflow without submitting requests. Screenshots and the results are saved under `docs/portal-design/`.

## Supply Chain catalog selection

The delivery form loads the Supply Chain inventory catalog through the authenticated `GET /api/delivery-portal/catalog` endpoint. The server reads every page of the existing Supply Chain `inventory_items` table and returns active supplies with IDs, codes, names, categories, units, descriptions, stock balances, and stock status. Supplier and purchasing fields are excluded. A catalog outage is reported explicitly with a refresh action.

Departments search supplies by name, code, or category, choose a supply for each line, set quantities, and add or remove up to 50 different lines per request. Category and unit come from Supply Chain. The selected supply remains visible while searching other supplies, and already-selected supplies are disabled in other dropdowns. Business parcels and interdepartmental transfers also support custom cargo.

Submission carries each `catalog_item_id`. The server resolves official names, categories, units, item codes, and inventory references from Supply Chain, rejecting stale IDs, duplicate catalog lines, and invalid quantities. Existing free-form API payloads remain supported. A successful idempotent retry returns its saved request even if Supply Chain is subsequently unavailable. Catalog stock is informational during transportation intake; the request enters FTM review without reserving or deducting stock.

`tests/delivery-request-portal.test.mjs` covers catalog pagination, inactive-item exclusion, data minimization, authentication, outages, canonical item details, duplicate/unknown IDs, quantities, and retries. `scripts/qa-portal-catalog.mjs` reads department demo credentials from stdin, exercises the real dropdowns and multiple-item submission, verifies that Supply Chain stock is unchanged, and cleans up its temporary request and notifications. Live reports and screenshots are saved under `docs/portal-catalog/`.
