import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import { fetchSupplyChainItemsCatalog } from "../../../lib/server/supplyChainApiClient";

export const dynamic = "force-dynamic";

/**
 * Server-side proxy for the Supply Chain items API. The browser never talks to Supply Chain
 * directly and never sees integration credentials.
 */
export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (!hasPermission(auth.context.user.role, "vrds", "view")) {
    return NextResponse.json({ error: "Permission denied: vrds.view" }, { status: 403 });
  }

  const url = new URL(request.url);
  const query = (url.searchParams.get("q") || "").trim().slice(0, 120);

  const result = await fetchSupplyChainItemsCatalog(query);
  const status = result.ok ? 200 : result.apiConfigured ? 502 : 503;

  return NextResponse.json(
    {
      ok: result.ok,
      source: result.source,
      apiConfigured: result.apiConfigured,
      items: result.items.slice(0, 100),
      total: result.items.length,
      warnings: result.warnings,
      error: result.error,
      synced_at: new Date().toISOString(),
    },
    { status }
  );
}
