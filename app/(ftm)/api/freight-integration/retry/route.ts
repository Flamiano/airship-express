import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import {
  getFreightIntegrationSnapshot,
  retryFailedFreightSyncs,
} from "../../../lib/server/ftmFreightIntegration";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "vrds", "update")) {
    return NextResponse.json({ error: "Permission denied: vrds.update" }, { status: 403 });
  }

  let body: { log_id?: string; freight_shipment_id?: string } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }

  const retryResult = await retryFailedFreightSyncs(context.serviceClient, {
    logId: typeof body.log_id === "string" && body.log_id.trim() ? body.log_id.trim() : undefined,
    freightShipmentId:
      typeof body.freight_shipment_id === "string" && body.freight_shipment_id.trim()
        ? body.freight_shipment_id.trim()
        : undefined,
  });
  const snapshot = await getFreightIntegrationSnapshot(context.serviceClient);

  return NextResponse.json({
    ok: retryResult.failed === 0,
    retryResult,
    ...snapshot,
  });
}
