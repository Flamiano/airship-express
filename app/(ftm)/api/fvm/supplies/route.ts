import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import {
  fetchFtmRequestedSupplyItems,
  type SupplyRequestServiceError,
} from "../../../lib/server/ftmSupplyRequests";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "fvm", "view")) {
    return NextResponse.json({ error: "Permission denied: fvm.view" }, { status: 403 });
  }

  try {
    const data = await fetchFtmRequestedSupplyItems();
    return NextResponse.json(
      {
        items: data.items,
        summary: {
          total_items: data.items.length,
          total_requests: data.requests.length,
          pending: data.items.filter((i) => i.status_key === "pending_approval" || i.status_key === "draft").length,
          approved_or_in_delivery: data.items.filter(
            (i) => i.status_key === "approved" || i.status_key === "processing" || i.status_key === "partially_fulfilled"
          ).length,
          delivered: data.items.filter((i) => i.status_key === "fulfilled").length,
        },
        warnings: data.warnings,
        synced_at: data.synced_at,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    const err = error as Partial<SupplyRequestServiceError>;
    const status = typeof err?.statusCode === "number" ? err.statusCode : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to load FTM requested supplies." },
      { status }
    );
  }
}

export async function POST(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  return NextResponse.json(
    {
      error:
        "Direct creation of Supply Chain inventory records is prohibited in FTM. Submit a supply request via the Supply Chain Request Portal.",
    },
    { status: 403 }
  );
}
