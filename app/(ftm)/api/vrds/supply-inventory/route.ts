import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import { listIncomingTransportationRequests } from "../../../lib/server/ftmIncomingTransport";
import { fetchFtmSupplyRequests } from "../../../lib/server/ftmSupplyRequests";

export const dynamic = "force-dynamic";

export interface FtmVrdsRequestedSupply {
  id: string;
  request_reference: string;
  source_type: "delivery_request" | "ftm_supply_request";
  item_code: string | null;
  item_name: string;
  category: string;
  unit: string;
  requested_quantity: number;
  approved_quantity: number | null;
  approval_status: string;
  delivery_status: string;
  receiving_department: string | null;
  delivery_location: string | null;
  updated_at: string | null;
}

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (!hasPermission(auth.context.user.role, "vrds", "view")) {
    return NextResponse.json({ error: "Permission denied: vrds.view" }, { status: 403 });
  }

  const [incomingResult, ftmReqResult] = await Promise.allSettled([
    listIncomingTransportationRequests(auth.context.serviceClient),
    fetchFtmSupplyRequests(),
  ]);

  const items: FtmVrdsRequestedSupply[] = [];
  const warnings: string[] = [];

  if (incomingResult.status === "fulfilled") {
    for (const req of incomingResult.value) {
      if (["cancelled", "rejected"].includes(req.status)) continue;
      for (const line of req.items) {
        if (line.ftm_item_status === "cancelled" || line.ftm_item_status === "returned") continue;
        items.push({
          id: `${req.request_reference}:${line.id}`,
          request_reference: req.sc_request_number || req.request_reference,
          source_type: "delivery_request",
          item_code: line.sc_item_code || null,
          item_name: line.item_name,
          category: line.item_category || "Supplies",
          unit: line.unit_of_measurement || "pcs",
          requested_quantity: Math.max(0, Number(line.requested_qty ?? line.quantity) || 0),
          approved_quantity:
            line.approved_qty !== null && line.approved_qty !== undefined
              ? Math.max(0, Number(line.approved_qty) || 0)
              : Math.max(0, Number(line.quantity) || 0),
          approval_status: req.status.replaceAll("_", " "),
          delivery_status: line.ftm_item_status.replaceAll("_", " "),
          receiving_department: line.department || req.requesting_department || null,
          delivery_location: req.destination_branch || req.delivery_location || null,
          updated_at: req.updated_at || req.created_at || null,
        });
      }
    }
  } else {
    warnings.push("Unable to load incoming transportation supply items.");
  }

  if (ftmReqResult.status === "fulfilled") {
    for (const req of ftmReqResult.value.requests) {
      if (req.status_key === "rejected") continue;
      for (const line of req.items) {
        items.push({
          id: `${req.request_number}:${line.id}`,
          request_reference: req.request_number,
          source_type: "ftm_supply_request",
          item_code: line.item_code || null,
          item_name: line.name,
          category: line.category || "Supplies",
          unit: line.unit || "pcs",
          requested_quantity: line.quantity,
          approved_quantity: line.approved_quantity,
          approval_status: req.status_label,
          delivery_status: req.delivery_status,
          receiving_department: req.department || "Fleet",
          delivery_location: req.requested_for || "FTM",
          updated_at: req.updated_at || req.created_at || null,
        });
      }
    }
  } else {
    warnings.push("Unable to load FTM Supply Chain requisitions.");
  }

  return NextResponse.json(
    { items, warnings, synced_at: new Date().toISOString() },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
