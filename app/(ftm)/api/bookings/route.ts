import { NextResponse } from "next/server";
import { hasPermission } from "../../lib/permissions";
import { authenticateFtmRequest } from "../../lib/server/ftmRequestAuth";
import { belongsToAirshipCourier, getAirshipCouriers } from "../../lib/server/ftmCourier";
import { normalizeBooking } from "../../lib/server/ftmBookings";
import { isRoutePlanSchemaUnavailable, normalizeRoutePlan } from "../../lib/server/ftmRoutePlans";
import { deriveTripWorkflowState } from "../../lib/tripWorkflow";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "vrds", "view")) {
    return NextResponse.json({ error: "Permission denied: vrds.view" }, { status: 403 });
  }

  const bookings: Record<string, unknown>[] = [];
  for (let from = 0; ; from += 1000) {
    const result = await context.serviceClient.from("bookings").select("*").range(from, from + 999);
    if (result.error) {
      if (/JWT issued at future|permission denied for table bookings|Could not find the table 'public\.bookings'|invalid JWT|Unauthorized|timed out/i.test(result.error.message)) {
        return NextResponse.json({ error: `Unable to load bookings: ${result.error.message}` }, { status: 503 });
      }
      return NextResponse.json({ error: `Unable to load bookings: ${result.error.message}` }, { status: 500 });
    }
    bookings.push(...(result.data || []));
    if ((result.data || []).length < 1000) break;
  }

  // Booking Management is the Route Plan intake and assignment queue. Legacy or
  // unrelated bookings without a source plan are deliberately not listed here.
  const routePlanBookings = bookings.filter((booking) => Boolean(booking.route_plan_id));
  const routePlanIds = [...new Set(routePlanBookings.map((booking) => booking.route_plan_id).filter(Boolean).map(String))];
  const routePlansResult = routePlanIds.length
    ? await context.serviceClient.from("route_plans").select("*").in("id", routePlanIds)
    : { data: [], error: null };
  if (routePlansResult.error && !isRoutePlanSchemaUnavailable(routePlansResult.error)) {
    return NextResponse.json({ error: `Unable to load booking route plans: ${routePlansResult.error.message}` }, { status: 500 });
  }
  const routePlansById = new Map((routePlansResult.data || []).map((routePlan) => [String(routePlan.id), normalizeRoutePlan(routePlan)] as const));

  let courierIds: Set<string>;
  try {
    courierIds = new Set((await getAirshipCouriers(context.serviceClient)).map((courier) => courier.id));
  } catch (error) {
    return NextResponse.json({ error: "Unable to resolve Airship Express booking scope.", details: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }

  const bookingIds = routePlanBookings.map((booking) => String(booking.id)).filter(Boolean);
  const bookingAssignmentsResult = bookingIds.length
    ? await context.serviceClient.from("booking_assignments").select("booking_id,driver_id,vehicle_id,status").in("booking_id", bookingIds)
    : { data: [], error: null };
  if (bookingAssignmentsResult.error) {
    return NextResponse.json({ error: `Unable to load booking assignments: ${bookingAssignmentsResult.error.message}` }, { status: 500 });
  }
  const assignmentsByBooking = new Map((bookingAssignmentsResult.data || []).map((assignment) => [String(assignment.booking_id), assignment] as const));
  const tripsResult = bookingIds.length
    ? await context.serviceClient
        .from("trips")
        .select("id,booking_id,status,progress,delay_reason,pickup_status,created_at,updated_at,actual_arrival")
        .in("booking_id", bookingIds)
        .order("created_at", { ascending: false })
    : { data: [], error: null };
  if (tripsResult.error) return NextResponse.json({ error: `Unable to load booking missions: ${tripsResult.error.message}` }, { status: 500 });

  const tripRows = (tripsResult.data || []) as Array<Record<string, unknown>>;
  const tripByBooking = new Map<string, Record<string, unknown>>();
  for (const trip of tripRows) {
    const bId = String(trip.booking_id || "");
    if (bId && !tripByBooking.has(bId)) tripByBooking.set(bId, trip);
  }
  const latestTripIds = [...new Set([...tripByBooking.values()].map((t) => String(t.id || "")).filter(Boolean))];

  const [stopsRes, eventsRes] = latestTripIds.length
    ? await Promise.all([
        context.serviceClient.from("trip_stops").select("*").in("trip_id", latestTripIds),
        context.serviceClient.from("trip_events").select("*").in("trip_id", latestTripIds).order("created_at", { ascending: true }),
      ])
    : [{ data: [], error: null }, { data: [], error: null }];

  const stopsByTrip = new Map<string, Array<Record<string, unknown>>>();
  if (!stopsRes.error) {
    for (const row of (stopsRes.data || []) as Array<Record<string, unknown>>) {
      const tId = String(row.trip_id || "");
      if (!tId) continue;
      const list = stopsByTrip.get(tId) || [];
      list.push(row);
      stopsByTrip.set(tId, list);
    }
  }
  const eventsByTrip = new Map<string, Array<{ status?: string | null; remarks?: string | null; created_at?: string | null }>>();
  if (!eventsRes.error) {
    for (const row of (eventsRes.data || []) as Array<{ trip_id?: unknown; status?: string | null; remarks?: string | null; created_at?: string | null }>) {
      const tId = String(row.trip_id || "");
      if (!tId) continue;
      const list = eventsByTrip.get(tId) || [];
      list.push(row);
      eventsByTrip.set(tId, list);
    }
  }

  const workflowByBooking = new Map<string, ReturnType<typeof deriveTripWorkflowState>>();
  for (const [bId, trip] of tripByBooking.entries()) {
    const tId = String(trip.id || "");
    workflowByBooking.set(
      bId,
      deriveTripWorkflowState(
        trip,
        stopsByTrip.get(tId) || [],
        eventsByTrip.get(tId) || []
      )
    );
  }
  const assignedVehicleIds = [...new Set(routePlanBookings.flatMap((booking) => {
    const assignment = assignmentsByBooking.get(String(booking.id));
    const id = booking.vehicle_id || assignment?.vehicle_id;
    return id ? [String(id)] : [];
  }))];
  const assignedDriverIds = [...new Set(routePlanBookings.flatMap((booking) => {
    const assignment = assignmentsByBooking.get(String(booking.id));
    const id = booking.driver_id || assignment?.driver_id;
    return id ? [String(id)] : [];
  }))];
  const [vehiclesResult, driversResult] = await Promise.all([
    assignedVehicleIds.length
      ? context.serviceClient.from("vehicles").select("id,courier_id").in("id", assignedVehicleIds)
      : Promise.resolve({ data: [], error: null }),
    assignedDriverIds.length
      ? context.serviceClient.from("users").select("id,courier_id,role").in("id", assignedDriverIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const resourceLookupError = vehiclesResult.error || driversResult.error;
  if (resourceLookupError) {
    return NextResponse.json({ error: `Unable to verify booking resource ownership: ${resourceLookupError.message}` }, { status: 500 });
  }
  const airshipVehicleIds = new Set((vehiclesResult.data || [])
    .filter((vehicle) => courierIds.has(String(vehicle.courier_id || "")))
    .map((vehicle) => String(vehicle.id)));
  const airshipDriverIds = new Set((driversResult.data || [])
    .filter((driver) => String(driver.role || "").toLowerCase() === "driver" && courierIds.has(String(driver.courier_id || "")))
    .map((driver) => String(driver.id)));

  const airshipBookings = routePlanBookings.filter((booking) => {
    const routePlan = booking.route_plan_id ? routePlansById.get(String(booking.route_plan_id)) : null;
    const assignment = assignmentsByBooking.get(String(booking.id));
    return belongsToAirshipCourier({
      ...booking,
      courier: booking.courier || routePlan?.courier,
      courier_id: booking.courier_id || routePlan?.courier_id || routePlan?.courierId,
    }, courierIds)
      || Boolean((booking.vehicle_id || assignment?.vehicle_id)
        && airshipVehicleIds.has(String(booking.vehicle_id || assignment?.vehicle_id)))
      || Boolean((booking.driver_id || assignment?.driver_id)
        && airshipDriverIds.has(String(booking.driver_id || assignment?.driver_id)));
  });

  return NextResponse.json(airshipBookings.map((booking) => {
    const bId = String(booking.id);
    const workflow = workflowByBooking.get(bId);
    const missionStatus = workflow?.display_status || "not created";
    let effectiveBookingStatus = booking.status;
    if (workflow) {
      if (workflow.display_status === "Returned to Origin") effectiveBookingStatus = "Returned to Origin";
      else if (workflow.display_status === "Returning") effectiveBookingStatus = "Returning";
      else if (workflow.display_status === "Cancelled") effectiveBookingStatus = "Cancelled";
      else if (workflow.display_status === "Missing Parcel Reported") effectiveBookingStatus = "Missing Parcel Reported";
      else if (/completed|delivered/i.test(workflow.display_status)) effectiveBookingStatus = "Completed";
    }
    return normalizeBooking({
      ...booking,
      status: effectiveBookingStatus,
      routePlan: booking.route_plan_id ? routePlansById.get(String(booking.route_plan_id)) || null : null,
      assignment_status: assignmentsByBooking.get(bId)?.status || (booking.driver_id && booking.vehicle_id ? "assigned" : "unassigned"),
      mission_status: missionStatus,
      mission_is_active: workflow ? workflow.is_active_trip : null,
      mission_has_active_returns: workflow ? workflow.has_active_returns : null,
      mission_outcome_summary: workflow ? workflow.outcome_summary : null,
    });
  }));
}

export async function POST(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "vrds", "create")) return NextResponse.json({ error: "Permission denied: vrds.create" }, { status: 403 });
  return NextResponse.json({
    error: "Bookings must be generated from an eligible saved Route Plan. Use POST /api/bookings/saved-routes with route_plan_id.",
    code: "ROUTE_PLAN_REQUIRED",
  }, { status: 410 });
}
