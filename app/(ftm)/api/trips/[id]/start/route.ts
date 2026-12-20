import { NextResponse } from "next/server";
import { hasPermission } from "../../../../lib/permissions";
import { authenticateFtmRequest } from "../../../../lib/server/ftmRequestAuth";
import { normalizeTrip, updateTripStatus, validateTripAssignment } from "../../../../lib/server/ftmTrips";
import { syncFreightStatusFromTrip } from "../../../../lib/server/ftmFreightIntegration";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "operations", "create")) {
    return NextResponse.json({ error: "Permission denied: operations.create" }, { status: 403 });
  }

  const { data: trip, error } = await context.serviceClient.from("trips").select("*").eq("id", id).maybeSingle();
  if (error) return NextResponse.json({ error: `Unable to load trip: ${error.message}` }, { status: 500 });
  if (!trip) return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  if (!trip.driver_id || !trip.vehicle_id) {
    return NextResponse.json({ error: "A driver and vehicle must both be assigned before the trip can start." }, { status: 409 });
  }
  if (trip.pickup_status !== "confirmed") {
    return NextResponse.json({ error: "Pickup proof and manifest verification are required before starting the delivery trip." }, { status: 409 });
  }

  const departureCandidates: unknown[] = [trip.scheduled_at, trip.estimated_departure];
  let hasValidDeparture = departureCandidates.some((value) => value && Number.isFinite(Date.parse(String(value))));
  if (!hasValidDeparture) {
    const tripId = String(trip.id || "");
    const routePlanId = String(trip.route_plan_id || (tripId.startsWith("SUPPLY-") ? tripId.slice("SUPPLY-".length) : ""));
    if (routePlanId) {
      const { data: routePlan } = await context.serviceClient.from("route_plans").select("*").eq("id", routePlanId).maybeSingle();
      const routeDetails = routePlan?.route_details && typeof routePlan.route_details === "object"
        ? routePlan.route_details as Record<string, unknown>
        : {};
      const schedule = routeDetails.schedule && typeof routeDetails.schedule === "object"
        ? routeDetails.schedule as Record<string, unknown>
        : {};
      departureCandidates.push(routePlan?.scheduled_at, routeDetails.scheduled_at, routeDetails.departure_at, schedule.depart_at, schedule.scheduled_at);
      hasValidDeparture = departureCandidates.some((value) => value && Number.isFinite(Date.parse(String(value))));
    }
  }
  const scheduledDeparture = departureCandidates.find((value) => value && Number.isFinite(Date.parse(String(value))));
  if (hasValidDeparture && scheduledDeparture && Date.now() < Date.parse(String(scheduledDeparture))) {
    return NextResponse.json({
      error: "This trip cannot start before its scheduled departure time.",
      scheduled_at: String(scheduledDeparture),
    }, { status: 409 });
  }
  try {
    await validateTripAssignment(context.serviceClient, trip);
  } catch (validationError) {
    return NextResponse.json({ error: validationError instanceof Error ? validationError.message : "The current driver and vehicle are no longer eligible to dispatch this trip." }, { status: 409 });
  }

  const result = await updateTripStatus(context.serviceClient, id, "In Transit", 5, { pickupStatus: "started", bookingId: trip.booking_id });
  if (result.error) return NextResponse.json({ error: `Unable to update trip: ${result.error.message}` }, { status: 500 });
  if (!result.data) return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  const freightSync = await syncFreightStatusFromTrip(
    context.serviceClient,
    {
      bookingId: trip.booking_id ? String(trip.booking_id) : null,
      tripId: id,
      routePlanId: trip.route_plan_id ? String(trip.route_plan_id) : null,
    },
    {
      eventType: "in_transit",
      tripId: id,
      remarks: "Driver started delivery trip",
    },
  );
  return NextResponse.json({
    ...normalizeTrip(result.data),
    ...(freightSync.matched > 0 ? { freight_sync: freightSync } : {}),
  });
}
