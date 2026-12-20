import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import { createFtmOwnedParcelClient } from "../../../lib/server/ftmSupabase";
import { getAllowedParcelStatuses, normalizeParcelStatus } from "../../../lib/server/ftmParcels";
import { mapFtmEventToFreightStatus, syncFreightStatusForParcels } from "../../../lib/server/ftmFreightIntegration";
import { recordDriverPayoutSnapshot, todayManilaDateKey } from "../../../lib/server/ftmDriverIncentives";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "vrds", "update")) {
    return NextResponse.json({ error: "Permission denied: vrds.update" }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }
  const parcels = createFtmOwnedParcelClient();
  if (!parcels) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  const safeUpdate: Record<string, unknown> = {};

  if (body.booking_id != null || body.trip_id != null) {
    return NextResponse.json({ error: "Link parcels through the booking manifest; parcel records do not store booking_id or trip_id." }, { status: 400 });
  }
  if (body.status != null) {
    const allowed = await getAllowedParcelStatuses(parcels);
    const status = normalizeParcelStatus(body.status) || String(body.status);
    if (allowed.includes(status)) safeUpdate.status = status;
  }
  if (body.courier !== undefined) safeUpdate.courier = body.courier === null ? null : String(body.courier);
  if (!Object.keys(safeUpdate).length) return NextResponse.json({ error: "No valid fields to update" }, { status: 400 });

  const { data, error } = await parcels.from("parcels").update(safeUpdate).eq("id", id).select("*").maybeSingle();
  if (error) return NextResponse.json({ error: error.message || "Failed to update parcel", details: error }, { status: 500 });
  if (safeUpdate.status) {
    const mapping = mapFtmEventToFreightStatus(String(safeUpdate.status));
    if (mapping) {
      await syncFreightStatusForParcels(context.serviceClient, [id], {
        eventType: mapping.ftmEvent,
        remarks: `Parcel status updated to ${String(safeUpdate.status)} in FTM`,
      });
    }
    if (String(safeUpdate.status).toLowerCase() === "delivered" && data) {
      try {
        let driverId = data.driver_id ? String(data.driver_id) : null;
        if (!driverId && data.trip_id) {
          const { data: tripRow } = await context.serviceClient
            .from("trips")
            .select("driver_id")
            .eq("id", String(data.trip_id))
            .maybeSingle();
          if (tripRow?.driver_id) driverId = String(tripRow.driver_id);
        }
        if (driverId) {
          await recordDriverPayoutSnapshot(context.serviceClient, {
            dateKey: todayManilaDateKey(),
            driverId,
            actorId: context.user.id,
            triggerSource: "parcel_delivered_patch",
          });
        }
      } catch (incErr) {
        console.warn("[api/parcels/[id]] Non-blocking Driver Performance incentive sync warning:", incErr);
      }
    }
  }
  return NextResponse.json(data || {});
}
