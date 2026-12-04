import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import { AIRSHIP_COURIER_NAME, belongsToAirshipCourier, getAirshipCouriers } from "../../../lib/server/ftmCourier";
import { normalizeBooking } from "../../../lib/server/ftmBookings";
import { isRoutePlanSchemaUnavailable, normalizeRoutePlan } from "../../../lib/server/ftmRoutePlans";
import { createFtmOwnedParcelClient } from "../../../lib/server/ftmSupabase";
export const dynamic = "force-dynamic";
type JsonRecord = Record<string, unknown>;
function asRecord(value: unknown): JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as JsonRecord : {};
}
function routePointName(point: JsonRecord, fallback: string) {
  return String(point.name || point.address || point.location || point.delivery_address || fallback).trim();
}
function stopRecord(value: unknown, index: number): JsonRecord | null {
  if (typeof value === "string") {
    const name = value.trim();
    return name ? { name, id: `stop-${index + 1}` } : null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const point = value as JsonRecord;
  const name = String(point.name || point.address || point.location || point.delivery_address || "").trim();
  return name || point.lat != null || point.latitude != null
    ? point
    : null;
}
export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "vrds", "view")) return NextResponse.json({ error: "Permission denied: vrds.view" }, { status: 403 });
  const { data: plans, error: plansError } = await context.serviceClient.from("route_plans").select("*").order("created_at", { ascending: false });
  if (plansError) {
    if (isRoutePlanSchemaUnavailable(plansError)) return NextResponse.json([]);
    return NextResponse.json({ error: `Unable to load saved routes: ${plansError.message}` }, { status: 500 });
  }
  const { data: bookings, error: bookingsError } = await context.serviceClient.from("bookings").select("route_plan_id");
  if (bookingsError) return NextResponse.json({ error: `Unable to check route bookings: ${bookingsError.message}` }, { status: 500 });
  let courierIds: Set<string>;
  try { courierIds = new Set((await getAirshipCouriers(context.serviceClient)).map((courier) => courier.id)); } catch (error) {
    return NextResponse.json({ error: "Unable to resolve Airship Express route scope.", details: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
  const linkedPlanIds = new Set((bookings || []).map((booking) => String(booking.route_plan_id || "")).filter(Boolean));
  return NextResponse.json((plans || []).filter((plan) => {
    const planStatus = String(plan.status || "draft").toLowerCase();
    const isEligible = !["cancelled", "canceled", "completed", "completed_with_remaining", "failed"].includes(planStatus);
    return isEligible && belongsToAirshipCourier(plan, courierIds) && !linkedPlanIds.has(String(plan.id));
  }).map(normalizeRoutePlan));
}

export async function POST(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "vrds", "create")) return NextResponse.json({ error: "Permission denied: vrds.create" }, { status: 403 });

  let body: JsonRecord;
  try {
    const parsed: unknown = await request.json();
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return NextResponse.json({ error: "A JSON object is required." }, { status: 400 });
    body = parsed as JsonRecord;
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }
  const routePlanId = String(body.route_plan_id || body.routePlanId || "").trim();
  if (!routePlanId) return NextResponse.json({ error: "route_plan_id is required." }, { status: 400 });
  const { data: routePlan, error: planError } = await context.serviceClient.from("route_plans").select("*").eq("id", routePlanId).maybeSingle();
  if (planError) return NextResponse.json({ error: `Unable to load saved route: ${planError.message}` }, { status: 500 });
  if (!routePlan) return NextResponse.json({ error: "Saved route not found." }, { status: 404 });
  if (["cancelled", "canceled", "completed", "completed_with_remaining", "failed"].includes(String(routePlan.status || "draft").toLowerCase())) {
    return NextResponse.json({ error: `A ${String(routePlan.status).replace(/_/g, " ")} Route Plan cannot generate a new booking.` }, { status: 409 });
  }

  let courierIds: Set<string>;
  try { courierIds = new Set((await getAirshipCouriers(context.serviceClient)).map((courier) => courier.id)); } catch (error) {
    return NextResponse.json({ error: "Unable to resolve Airship Express route scope.", details: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
  if (!belongsToAirshipCourier(routePlan, courierIds)) return NextResponse.json({ error: "Saved route does not belong to Airship Express." }, { status: 404 });

  const { data: existingBooking, error: existingError } = await context.serviceClient.from("bookings").select("id").eq("route_plan_id", routePlanId).limit(1).maybeSingle();
  if (existingError) return NextResponse.json({ error: `Unable to check for an existing route booking: ${existingError.message}` }, { status: 500 });
  if (existingBooking) return NextResponse.json({ error: "This saved route already has a booking.", booking_id: existingBooking.id }, { status: 409 });

  const details = asRecord(routePlan.route_details || routePlan.routeDetails);
  const origin = asRecord(details.origin || routePlan.depot);
  const destinations = Array.isArray(routePlan.delivery_destinations) ? routePlan.delivery_destinations.filter((point) => typeof point === "object" && point !== null) as JsonRecord[] : [];
  const detailStops = Array.isArray(details.stops)
    ? details.stops.map(stopRecord).filter((point): point is JsonRecord => point !== null)
    : [];
  const detailDestinations = Array.isArray(details.destinations)
    ? details.destinations.map(stopRecord).filter((point): point is JsonRecord => point !== null)
    : [];
  const sequenceStops = Array.isArray(routePlan.stop_sequence)
    ? routePlan.stop_sequence.map(stopRecord).filter((point): point is JsonRecord => point !== null)
    : [];
  const orderedStops = destinations.length
    ? destinations
    : detailStops.length
      ? detailStops
      : detailDestinations.length
        ? detailDestinations
        : sequenceStops;
  const destination = asRecord(details.destination || destinations[destinations.length - 1] || orderedStops[orderedStops.length - 1]);
  const originName = String(
    routePlan.pickup_location
    || details.pickup_location
    || origin.name
    || origin.address
    || origin.location
    || ""
  ).trim();
  const finalStop = asRecord(orderedStops[orderedStops.length - 1]);
  const destinationName = routePointName(destination, routePointName(finalStop, ""));
  if (!originName || !destinationName || !orderedStops.length) {
    return NextResponse.json({
      error: "This saved route needs an origin and at least one destination before it can become a booking.",
      route_plan_id: routePlanId,
      missing: {
        origin: !originName,
        destination: !destinationName || !orderedStops.length,
      },
    }, { status: 400 });
  }

  const routeParcelIdsValue = details.included_parcel_ids ?? details.parcel_ids ?? [];
  const routeParcelIds = Array.isArray(routeParcelIdsValue) ? routeParcelIdsValue.map(String).filter(Boolean) : [];
  const routePurpose = String(details.transport_purpose || details.purpose || routePlan.transport_purpose || "").toLowerCase();
  const isSupplyRoute = routePurpose.includes("supply") || Boolean(details.supply_manifest || details.supplyManifest);
  const routeStops = [
    ...orderedStops,
    ...(destinations.length > orderedStops.length ? destinations.slice(orderedStops.length) : []),
  ].map((point) => ({
    ...point,
    name: routePointName(point, "Delivery stop"),
    lat: point.lat ?? point.latitude ?? null,
    lng: point.lng ?? point.longitude ?? null,
  }));
  const bookingId = `BK-${routePlanId}`;
  const schedule = asRecord(details.schedule);
  const scheduledAt = routePlan.scheduled_at || schedule.depart_at || null;
  const expectedArrival = routePlan.expected_arrival || schedule.expected_arrival || null;
  const bookingPayload: JsonRecord = {
    id: bookingId,
    route_plan_id: routePlanId,
    booking_type: isSupplyRoute ? "Company Supply" : "Business Parcel",
    courier: AIRSHIP_COURIER_NAME,
    courier_id: routePlan.courier_id || [...courierIds][0],
    pickup_location: originName,
    pickup_latitude: routePlan.pickup_latitude ?? origin.lat ?? origin.latitude ?? null,
    pickup_longitude: routePlan.pickup_longitude ?? origin.lng ?? origin.longitude ?? null,
    dropoff_location: destinationName,
    dropoff_latitude: destination.lat ?? destination.latitude ?? finalStop.lat ?? finalStop.latitude ?? null,
    dropoff_longitude: destination.lng ?? destination.longitude ?? finalStop.lng ?? finalStop.longitude ?? null,
    delivery_destinations: routeStops,
    status: "Pending",
    cargo_description: isSupplyRoute
      ? String(details.supply_manifest || details.supplyManifest || `Company supply route: ${String(routePlan.name || routePlan.route_type || routePlan.id)}`)
      : routeParcelIds.length
        ? `${routeParcelIds.length} parcel(s) for ${AIRSHIP_COURIER_NAME}; parcel_ids=${routeParcelIds.join(",")}`
        : `Saved route: ${String(routePlan.name || routePlan.route_type || routePlan.id)}`,
    cargo_weight: Number(details.estimated_load_kg ?? details.cargo_weight_kg ?? 0) || 0,
    pickup_date: scheduledAt ? String(scheduledAt).slice(0, 10) : routePlan.planned_delivery_date || null,
    pickup_time: scheduledAt && String(scheduledAt).includes("T") ? `${String(scheduledAt).slice(11, 16)}:00` : null,
    pickup_at: scheduledAt,
    delivery_schedule: expectedArrival,
    quantity: isSupplyRoute
      ? Math.max(1, Number(details.supply_units) || 1)
      : routeParcelIds.length || 1,
    priority: String(details.priority || "normal"),
    idempotency_key: `route-plan:${routePlanId}`,
  };
  const { data: createdBooking, error: createError } = await context.serviceClient.rpc("create_ftm_booking_from_route_plan", {
    p_route_plan_id: routePlanId,
    p_payload: bookingPayload,
  });
  if (createError) {
    if (/duplicate key|unique constraint/i.test(createError.message)) return NextResponse.json({ error: "This saved route already has a booking. Refresh the list to view it." }, { status: 409 });
    return NextResponse.json({ error: `Unable to create booking from saved route: ${createError.message}` }, { status: 500 });
  }
  const bookingRecord = Array.isArray(createdBooking) ? asRecord(createdBooking[0]) : asRecord(createdBooking);
  const bookingIdFromDb = String(bookingRecord.id || bookingId);

  const { error: routeBookingLinkError } = await context.serviceClient.from("route_plan_bookings").upsert({ route_plan_id: routePlanId, booking_id: bookingIdFromDb }, { onConflict: "route_plan_id,booking_id" });
  const legacyLinkSchema = Boolean(routeBookingLinkError && /route_plan_bookings/i.test(routeBookingLinkError.message) && /route_plan_id/i.test(routeBookingLinkError.message));
  if (routeBookingLinkError && !legacyLinkSchema) return NextResponse.json({ error: `Booking ${bookingIdFromDb} was created, but the route link could not be synchronized: ${routeBookingLinkError.message}`, booking_id: bookingIdFromDb }, { status: 500 });

  let parcelLinkWarning: string | null = null;
  if (routeParcelIds.length) {
    const parcelClient = createFtmOwnedParcelClient();
    if (!parcelClient) parcelLinkWarning = "FTM parcel database is not configured.";
    else {
      const { error: parcelLinkError } = await parcelClient.from("parcels").update({ booking_id: bookingIdFromDb }).in("id", routeParcelIds).eq("route_plan_id", routePlanId);
      if (parcelLinkError) parcelLinkWarning = parcelLinkError.message;
    }
  }
  return NextResponse.json({ booking: normalizeBooking({ ...bookingRecord, routePlan: normalizeRoutePlan(routePlan) }), parcel_link_warning: parcelLinkWarning }, { status: 201 });
}
