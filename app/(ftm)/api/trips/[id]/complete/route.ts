import { NextResponse } from "next/server";
import { hasPermission } from "../../../../lib/permissions";
import { authenticateFtmRequest } from "../../../../lib/server/ftmRequestAuth";
import { normalizeTrip, updateTripStatus } from "../../../../lib/server/ftmTrips";
import { syncTransportRequestFromTrip } from "../../../../lib/server/ftmIncomingTransport";
import { syncFreightStatusFromTrip } from "../../../../lib/server/ftmFreightIntegration";
import { recordDriverPayoutSnapshot } from "../../../../lib/server/ftmDriverIncentives";
import { triggerReplenishmentForCompletedDriver } from "../../../../lib/server/ftmAutoParcelAssignment";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "operations", "create")) {
    return NextResponse.json({ error: "Permission denied: operations.create" }, { status: 403 });
  }
  let body: { delivery_proof_url?: string; remarks?: string } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }
  const result = await updateTripStatus(context.serviceClient, id, "Completed", 100);
  if (result.error) return NextResponse.json({ error: `Unable to update trip: ${result.error.message}` }, { status: 500 });
  if (!result.data) return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  const deliveryRemarks = typeof body.remarks === "string" && body.remarks.trim() ? body.remarks.trim() : "Driver completed delivery trip";
  const deliveryProof = typeof body.delivery_proof_url === "string" ? body.delivery_proof_url : undefined;
  let supplyChainSync: Awaited<ReturnType<typeof syncTransportRequestFromTrip>> | null = null;
  if (result.data.booking_id) {
    supplyChainSync = await syncTransportRequestFromTrip(context, String(result.data.booking_id), "deliver", {
      deliveryProofUrl: deliveryProof,
      remarks: deliveryRemarks,
    });
  }
  const freightSync = await syncFreightStatusFromTrip(
    context.serviceClient,
    {
      bookingId: result.data.booking_id ? String(result.data.booking_id) : null,
      tripId: id,
      routePlanId: result.data.route_plan_id ? String(result.data.route_plan_id) : null,
    },
    {
      eventType: "delivered",
      tripId: id,
      proofOfDeliveryUrl: deliveryProof,
      remarks: deliveryRemarks,
    },
  );
  // Non-blocking verified-POD incentive payout sync for the completing driver
  let incentiveSync: { synced: boolean; skipped?: boolean; reason?: string } | null = null;
  if (result.data.driver_id) {
    try {
      const snap = await recordDriverPayoutSnapshot(context.serviceClient, {
        driverId: String(result.data.driver_id),
        actorId: context.user.id,
        triggerSource: `trip_complete:${id}`,
      });
      incentiveSync = {
        synced: Boolean(snap.payout && !snap.skipped),
        skipped: snap.skipped,
        reason: snap.reason,
      };
    } catch (syncError) {
      incentiveSync = {
        synced: false,
        reason: syncError instanceof Error ? syncError.message : "Incentive sync failed",
      };
    }
  }
  let replenishment: { triggered: boolean; assignedParcelCount: number; reason?: string } | null = null;
  if (result.data.driver_id) {
    try {
      replenishment = await triggerReplenishmentForCompletedDriver(
        context.serviceClient,
        String(result.data.driver_id)
      );
    } catch (repErr) {
      replenishment = {
        triggered: false,
        assignedParcelCount: 0,
        reason: repErr instanceof Error ? repErr.message : "Replenishment failed",
      };
    }
  }
  return NextResponse.json({
    ...normalizeTrip(result.data),
    ...(supplyChainSync?.synced ? { supply_chain_sync: supplyChainSync } : {}),
    ...(freightSync.matched > 0 ? { freight_sync: freightSync } : {}),
    ...(incentiveSync ? { incentive_sync: incentiveSync } : {}),
    ...(replenishment ? { replenishment } : {}),
  });
}