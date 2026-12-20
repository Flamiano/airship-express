import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import { normalizeBooking } from "../../../lib/server/ftmBookings";
import { belongsToAirshipCourier, getAirshipCouriers } from "../../../lib/server/ftmCourier";
import { syncFreightStatusFromTrip } from "../../../lib/server/ftmFreightIntegration";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "vrds", "update")) return NextResponse.json({ error: "Permission denied: vrds.update" }, { status: 403 });
  let courierIds: Set<string>;
  try { courierIds = new Set((await getAirshipCouriers(context.serviceClient)).map((courier) => courier.id)); }
  catch (error) { return NextResponse.json({ error: "Unable to verify booking ownership.", details: error instanceof Error ? error.message : String(error) }, { status: 500 }); }
  const { data: scopedBooking, error: scopeError } = await context.serviceClient.from("bookings").select("*").eq("id", id).maybeSingle();
  if (scopeError) return NextResponse.json({ error: `Unable to load booking: ${scopeError.message}` }, { status: 500 });
  if (!scopedBooking) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  let scopeRecord = scopedBooking;
  if (!belongsToAirshipCourier(scopeRecord, courierIds) && scopedBooking.route_plan_id) {
    const { data: routePlan, error: routeError } = await context.serviceClient.from("route_plans").select("courier_id,courier").eq("id", scopedBooking.route_plan_id).maybeSingle();
    if (routeError) return NextResponse.json({ error: `Unable to verify booking route ownership: ${routeError.message}` }, { status: 500 });
    scopeRecord = { ...scopedBooking, courier_id: scopedBooking.courier_id || routePlan?.courier_id, courier: scopedBooking.courier || routePlan?.courier };
  }
  if (!belongsToAirshipCourier(scopeRecord, courierIds)) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 }); }
  const db = context.serviceClient;
  if (body.action === "cancel") {
    const cancelReason = typeof body.reason === "string" ? body.reason.trim() || null : null;
    const { data, error } = await db.rpc("cancel_ftm_booking", {
      p_booking_id: id,
      p_actor_id: context.user.id,
      p_reason: cancelReason,
    });
    if (error) {
      const status = /not found/i.test(error.message) ? 404 : /completed/i.test(error.message) ? 409 : 500;
      return NextResponse.json({ error: error.message }, { status });
    }
    await syncFreightStatusFromTrip(
      db,
      {
        bookingId: id,
        routePlanId: scopedBooking.route_plan_id ? String(scopedBooking.route_plan_id) : null,
      },
      {
        eventType: "cancelled",
        bookingId: id,
        remarks: cancelReason || "Booking cancelled in FTM",
      },
    );
    return NextResponse.json(normalizeBooking(data));
  }
  return NextResponse.json({ error: "Booking route details are managed by its saved Route Plan. Only resource assignment or cancellation is available here." }, { status: 400 });
}
