import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import { fetchApprovedSupplyChainRequests } from "../../../lib/server/supplyChainApiClient";

export const dynamic = "force-dynamic";

/**
 * Server-side proxy for Stage 1 GET /api/warehousing/fleet/approved-requests.
 * Strictly read-only: displays Supply Chain approved requisitions ready for
 * Supply Chain delivery dispatch; keeps `x-api-key` out of browser code.
 */
export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (!hasPermission(auth.context.user.role, "vrds", "view")) {
    return NextResponse.json({ error: "Permission denied: vrds.view" }, { status: 403 });
  }

  const url = new URL(request.url);
  const query = (url.searchParams.get("q") || "").trim().slice(0, 120);
  const idFilter = (url.searchParams.get("id") || "").trim().slice(0, 120);

  const result = await fetchApprovedSupplyChainRequests(query, idFilter);
  const status = result.ok ? 200 : result.apiConfigured ? 502 : 503;

  return NextResponse.json(
    {
      ok: result.ok,
      source: result.source,
      apiConfigured: result.apiConfigured,
      count: result.requests.length,
      requests: result.requests,
      warnings: result.warnings,
      error: result.error,
      synced_at: new Date().toISOString(),
    },
    { status }
  );
}
