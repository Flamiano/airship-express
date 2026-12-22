import { buildActiveTripMapState } from "../../lib/activeTripMap";
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasPermission } from "../../lib/permissions";
import { authenticateFtmRequest } from "../../lib/server/ftmRequestAuth";
import { buildTripPayload, isInTransitStatus, normalizeTrip, normalizeTripStop, notifyDriverTripAssigned, persistTripStops, updateRemoteParcelStatus, updateTripResources, validateTripAssignment } from "../../lib/server/ftmTrips";
import { deriveTripWorkflowState } from "../../lib/tripWorkflow";
import { isRoutePlanSchemaUnavailable, normalizeRoutePlan } from "../../lib/server/ftmRoutePlans";
import { belongsToAirshipCourier, getAirshipCouriers, isAirshipCourier } from "../../lib/server/ftmCourier";

export const dynamic = "force-dynamic";

function parseTripNotesMetadata(notesText: unknown): {
  vehicle_inspection: Record<string, unknown> | null;
  cargo_acknowledgment: Record<string, unknown> | null;
} {
  const text = String(notesText || "");
  let vehicle_inspection: Record<string, unknown> | null = null;
  let cargo_acknowledgment: Record<string, unknown> | null = null;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    const inspMatch = /^\[VEHICLE_INSPECTION\s+([^\]]+)\]\s*(.*)$/.exec(trimmed);
    if (inspMatch) {
      const rest = inspMatch[2] || "";
      const noteMatch = /\bnote=(.+)$/.exec(rest);
      vehicle_inspection = {
        inspected_at: inspMatch[1].trim(),
        brakes_ok: /\bbrakes=OK\b/i.test(rest),
        tires_ok: /\btires=OK\b/i.test(rest),
        lights_ok: /\blights=OK\b/i.test(rest),
        cargo_locks_ok: /\blocks=OK\b/i.test(rest),
        fuel_checked: /\bfuel=OK\b/i.test(rest),
        cargo_verified: /\bcargo=VERIFIED\b/i.test(rest),
        remarks: noteMatch ? noteMatch[1].trim() : null,
      };
    }
    const ackMatch = /^\[CARGO_ACK\s+([^\]]+)\]\s*(.*)$/.exec(trimmed);
    if (ackMatch) {
      const rest = ackMatch[2] || "";
      const recMatch = /\brecipient=(.+?)(?=\s+(?:condition|qty|note)=|$)/.exec(rest);
      const condMatch = /\bcondition=([^\s]+)/.exec(rest);
      const qtyMatch = /\bqty=([0-9.]+)/.exec(rest);
      const noteMatch = /\bnote=(.+)$/.exec(rest);
      cargo_acknowledgment = {
        acknowledged_at: ackMatch[1].trim(),
        recipient_name: recMatch ? recMatch[1].trim() : null,
        cargo_condition: condMatch ? condMatch[1].trim() : "good",
        delivered_quantity: qtyMatch ? Number(qtyMatch[1]) : null,
        remarks: noteMatch ? noteMatch[1].trim() : null,
      };
    }
  }
  return { vehicle_inspection, cargo_acknowledgment };
}

function isMissingRoutePlanLinkColumn(error: { message?: string; code?: string } | null) {
  return Boolean(error && (
    error.code === "PGRST204"
    || /column .*route_plan_id|route_plan_id.*schema cache/i.test(error.message || "")
  ));
}

function isMissingRoutePlanTripLinkColumn(error: { message?: string; code?: string } | null) {
  return Boolean(error && (
    error.code === "PGRST204"
    || error.code === "42703"
    || /column .*trip_id|trip_id.*(schema cache|does not exist)/i.test(error.message || "")
  ));
}

async function syncRoutePlanTripLink(serviceClient: SupabaseClient, trip: Record<string, unknown>, updateStatus = false) {
  const routePlanId = String(trip.route_plan_id || "");
  if (!routePlanId || !trip.id) return;
  const update: Record<string, unknown> = { trip_id: trip.id };
  if (updateStatus) {
    const assignmentReady = Boolean(trip.driver_id && trip.vehicle_id);
    update.status = isInTransitStatus(trip.status) ? "in_progress" : assignmentReady ? "assigned" : "draft";
  }
  await serviceClient.from("route_plans").update(update).eq("id", routePlanId);
}

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "operations", "view")) {
    return NextResponse.json({ error: "Permission denied: operations.view" }, { status: 403 });
  }

  const url = new URL(request.url);
  const light = url.searchParams.get("light") === "true";
  const allRows = url.searchParams.get("all") === "true";
  const includePerformanceTimestamps = url.searchParams.get("performance") === "true";
  const pageSize = light ? 100 : 200;
  let query = context.serviceClient.from("trips").select("*").order("created_at", { ascending: false });
  const status = url.searchParams.get("status");
  if (status) query = query.eq("status", status);
  const driverId = context.user.role === "driver" ? context.user.id : url.searchParams.get("driver_id");
  if (driverId) query = query.eq("driver_id", driverId);
  let trips: Record<string, unknown>[] = [];
  let error: { message: string } | null = null;
  if (allRows) {
    for (let from = 0; ; from += pageSize) {
      const result = await query.range(from, from + pageSize - 1);
      if (result.error) { error = result.error; break; }
      trips.push(...(result.data || []));
      if ((result.data || []).length < pageSize) break;
    }
  } else {
    const result = await query.limit(pageSize);
    trips = result.data || [];
    error = result.error;
  }
  if (error) {
    const forbidden = /permission denied|not authorized|rls|jwt/i.test(error.message);
    return NextResponse.json({ error: forbidden ? "RLS policies not configured" : "Unable to load trips", details: error.message }, { status: forbidden ? 403 : 500 });
  }

  const tripRows = trips || [];
  const bookingIds = [...new Set(tripRows.map((trip) => trip.booking_id).filter(Boolean))];
  const inferredRoutePlanIds = tripRows
    .map((trip) => String(trip.id || ""))
    .filter((id) => id.startsWith("SUPPLY-"))
    .map((id) => id.slice("SUPPLY-".length))
    .filter(Boolean);
  const routePlanIds = [...new Set([...tripRows.map((trip) => trip.route_plan_id).filter(Boolean), ...inferredRoutePlanIds])];
  const tripIds = [...new Set(tripRows.map((trip) => trip.id).filter(Boolean).map(String))];
  const vehicleIds = [...new Set(tripRows.map((trip) => trip.vehicle_id).filter(Boolean).map(String))];
  const driverIds = [...new Set(tripRows.map((trip) => trip.driver_id).filter(Boolean).map(String))];
  const [bookingsResult, stopsResult, routePlansResult, routePlansByTripResult, eventsResult, proofResult, vehiclesResult, driversResult, bookingAssignmentsResult] = await Promise.all([
    bookingIds.length ? context.serviceClient.from("bookings").select("*").in("id", bookingIds) : Promise.resolve({ data: [], error: null }),
    tripRows.length ? context.serviceClient.from("trip_stops").select("*").in("trip_id", tripRows.map((trip) => trip.id)) : Promise.resolve({ data: [], error: null }),
    routePlanIds.length ? context.serviceClient.from("route_plans").select("*").in("id", routePlanIds) : Promise.resolve({ data: [], error: null }),
    tripIds.length ? context.serviceClient.from("route_plans").select("*").in("trip_id", tripIds) : Promise.resolve({ data: [], error: null }),
    tripRows.length ? context.serviceClient.from("trip_events").select("*").in("trip_id", tripRows.map((trip) => trip.id)).order("created_at", { ascending: true }) : Promise.resolve({ data: [], error: null }),
    tripRows.length && (!light || includePerformanceTimestamps)
      ? includePerformanceTimestamps
        ? context.serviceClient.from("proof_of_delivery").select("trip_id,delivered_at").in("trip_id", tripRows.map((trip) => trip.id))
        : context.serviceClient.from("proof_of_delivery").select("*").in("trip_id", tripRows.map((trip) => trip.id))
      : Promise.resolve({ data: [], error: null }),
    vehicleIds.length ? context.serviceClient.from("vehicles").select("id,courier_id").in("id", vehicleIds) : Promise.resolve({ data: [], error: null }),
    driverIds.length ? context.serviceClient.from("users").select("id,courier_id,role").in("id", driverIds) : Promise.resolve({ data: [], error: null }),
    bookingIds.length ? context.serviceClient.from("booking_assignments").select("booking_id,driver_id,vehicle_id,route_plan_id,status").in("booking_id", bookingIds) : Promise.resolve({ data: [], error: null }),
  ]);
  // Legacy trips can store their resource IDs only on the official assignment.
  const extraVehicleIds = [...new Set((bookingAssignmentsResult.data || []).map((row) => row.vehicle_id).filter((id) => id && !vehicleIds.includes(String(id))))];
  const extraDriverIds = [...new Set((bookingAssignmentsResult.data || []).map((row) => row.driver_id).filter((id) => id && !driverIds.includes(String(id))))];
  const [extraVehicles, extraDrivers] = await Promise.all([
    extraVehicleIds.length ? context.serviceClient.from("vehicles").select("id,courier_id").in("id", extraVehicleIds) : Promise.resolve({ data: [], error: null }),
    extraDriverIds.length ? context.serviceClient.from("users").select("id,courier_id,role").in("id", extraDriverIds) : Promise.resolve({ data: [], error: null }),
  ]);
  vehiclesResult.data = [...(vehiclesResult.data || []), ...(extraVehicles.data || [])];
  driversResult.data = [...(driversResult.data || []), ...(extraDrivers.data || [])];
  const routePlanError = [routePlansResult.error, routePlansByTripResult.error]
    .find((candidate) => candidate && !isMissingRoutePlanTripLinkColumn(candidate));
  if (routePlanError && !isRoutePlanSchemaUnavailable(routePlanError)) {
    return NextResponse.json({ error: `Unable to load trip route plans: ${routePlanError.message}` }, { status: 500 });
  }
  const isOptionalActivityTableMissing = (error: { message: string } | null) =>
    Boolean(error && /could not find the table|schema cache|relation .* does not exist/i.test(error.message));
  const relationshipError = [bookingsResult.error, stopsResult.error, eventsResult.error, proofResult.error, vehiclesResult.error, driversResult.error, bookingAssignmentsResult.error]
    .find((error) => error && !isOptionalActivityTableMissing(error));
  if (relationshipError) return NextResponse.json({ error: `Unable to load trip relationships: ${relationshipError.message}` }, { status: 500 });
  let airshipCourierIds: Set<string>;
  try { airshipCourierIds = new Set((await getAirshipCouriers(context.serviceClient)).map((courier) => courier.id)); } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to resolve Airship Express trips." }, { status: 500 });
  }
  const eventsByTrip = new Map<string, Record<string, unknown>[]>();
  (eventsResult.data || []).forEach((event) => {
    const key = String(event.trip_id);
    eventsByTrip.set(key, [...(eventsByTrip.get(key) || []), event]);
  });
  const proofByTrip = new Map((proofResult.data || []).map((proof) => [String(proof.trip_id), proof]));
  const stops = new Map<string, Array<{ sequence: number; [key: string]: unknown }>>();
  (stopsResult.data || []).forEach((stop) => {
    const list = stops.get(String(stop.trip_id)) || [];
    list.push(stop);
    stops.set(String(stop.trip_id), list);
  });
  const routePlanRows = [...(routePlansResult.data || []), ...(routePlansByTripResult.data || [])];
  const routePlans = new Map(routePlanRows
    .filter((routePlan) => belongsToAirshipCourier(routePlan, airshipCourierIds))
    .map((routePlan) => [String(routePlan.id), normalizeRoutePlan(routePlan)]));
  const routePlansByTripId = new Map([...routePlans.values()]
    .filter((routePlan) => routePlan.tripId)
    .map((routePlan) => [String(routePlan.tripId), routePlan]));
  const airshipVehicleIds = new Set((vehiclesResult.data || [])
    .filter((vehicle) => belongsToAirshipCourier(vehicle, airshipCourierIds))
    .map((vehicle) => String(vehicle.id)));
  const airshipDriverIds = new Set((driversResult.data || [])
    .filter((driver) => String(driver.role || "").toLowerCase() === "driver" && airshipCourierIds.has(String(driver.courier_id || "")))
    .map((driver) => String(driver.id)));
  const assignmentByBookingId = new Map((bookingAssignmentsResult.data || []).map((assignment) => [String(assignment.booking_id), assignment]));
  const bookings = new Map((bookingsResult.data || []).flatMap((booking) => {
    const routePlan = booking.route_plan_id ? routePlans.get(String(booking.route_plan_id)) : null;
    const assignment = assignmentByBookingId.get(String(booking.id));
    const inAirshipScope = belongsToAirshipCourier({
      ...booking,
      courier: booking.courier || routePlan?.courier,
      courier_id: booking.courier_id || routePlan?.courier_id || routePlan?.courierId,
    }, airshipCourierIds)
      || Boolean(assignment?.vehicle_id && airshipVehicleIds.has(String(assignment.vehicle_id)))
      || Boolean(assignment?.driver_id && airshipDriverIds.has(String(assignment.driver_id)));
    return inAirshipScope ? [[String(booking.id), booking] as const] : [];
  }));
  const airshipTrips = tripRows.filter((trip) => {
    const routePlanId = String(trip.route_plan_id || "");
    const inferredRoutePlanId = String(trip.id || "").startsWith("SUPPLY-") ? String(trip.id).slice("SUPPLY-".length) : "";
    const linkedRoutePlan = routePlansByTripId.get(String(trip.id));
    const bookingId = String(trip.booking_id || "");
    const assignment = bookingId ? assignmentByBookingId.get(bookingId) : null;
    return isAirshipCourier(trip.courier) || airshipCourierIds.has(String(trip.courier_id || ""))
      || Boolean(routePlanId && routePlans.has(routePlanId))
      || Boolean(inferredRoutePlanId && routePlans.has(inferredRoutePlanId))
      || Boolean(linkedRoutePlan)
      || Boolean(bookingId && bookings.has(bookingId))
      || Boolean(trip.vehicle_id && airshipVehicleIds.has(String(trip.vehicle_id)))
      || Boolean(trip.driver_id && airshipDriverIds.has(String(trip.driver_id)))
      || Boolean(assignment?.vehicle_id && airshipVehicleIds.has(String(assignment.vehicle_id)))
      || Boolean(assignment?.driver_id && airshipDriverIds.has(String(assignment.driver_id)));
  });
  return NextResponse.json(airshipTrips.map((trip) => {
    const booking = bookings.get(String(trip.booking_id));
    const inferredRoutePlanId = String(trip.id || "").startsWith("SUPPLY-") ? String(trip.id).slice("SUPPLY-".length) : "";
    const routePlan = routePlans.get(String(trip.route_plan_id))
      || (inferredRoutePlanId ? routePlans.get(inferredRoutePlanId) : null)
      || routePlansByTripId.get(String(trip.id));
    const assignment = trip.booking_id ? assignmentByBookingId.get(String(trip.booking_id)) : null;
    const tripStops = (stops.get(String(trip.id)) || []).sort((left, right) => left.sequence - right.sequence);
    const eventList = eventsByTrip.get(String(trip.id)) || [];
    const metaBySeq = new Map<number, Record<string, unknown>>();
    const scannedCodeSet = new Set<string>();
    const scannedParcels: Array<Record<string, unknown>> = [];
    const parcelStatusHistory: Record<string, Array<Record<string, unknown>>> = {};

    for (const s of tripStops) {
      const rawCodes = Array.isArray(s.scanned_barcodes) ? s.scanned_barcodes : [];
      for (const c of rawCodes) {
        const clean = String(c || "").trim();
        if (clean) scannedCodeSet.add(clean);
      }
    }

    for (const ev of eventList) {
      const match = String(ev.remarks || "").match(/\[stop_meta:(\{.*\})\]/i);
      if (!match) continue;
      try {
        const parsed = JSON.parse(match[1]) as Record<string, unknown>;
        const seq = Number(parsed.stop_sequence);
        if (Number.isFinite(seq)) metaBySeq.set(seq, { ...(metaBySeq.get(seq) || {}), ...parsed });
        const evStatus = String(ev.status || "").toLowerCase();
        if (evStatus === "parcel scanned" || parsed.scanned_code) {
          const code = String(parsed.scanned_code || "").trim();
          if (code) {
            scannedCodeSet.add(code);
            scannedParcels.push({
              parcel_id: parsed.parcel_id || null,
              tracking_number: parsed.tracking_number || null,
              scanned_code: code,
              stop_sequence: Number.isFinite(seq) ? seq : null,
              scanned_at: parsed.scanned_at || ev.created_at || null,
            });
          }
        }
        const historyIds = Array.isArray(parsed.parcel_ids)
          ? parsed.parcel_ids
          : Array.isArray(parsed.affected_parcel_ids)
            ? parsed.affected_parcel_ids
            : Array.isArray(parsed.returned_parcel_ids)
              ? parsed.returned_parcel_ids
              : [];
        const hStatus = parsed.status || ev.status || null;
        if (hStatus && historyIds.length > 0) {
          for (const pid of historyIds) {
            const key = String(pid || "").trim();
            if (!key) continue;
            if (!parcelStatusHistory[key]) parcelStatusHistory[key] = [];
            parcelStatusHistory[key].push({
              status: hStatus,
              reason: parsed.failure_reason || parsed.reason || parsed.remarks || null,
              at: parsed.completed_at || parsed.at || ev.created_at || null,
            });
          }
        }
      } catch {
        // ignore malformed stop meta
      }
    }
    const notesMeta = parseTripNotesMetadata(trip.notes);
    const enrichedTripStops = tripStops.map((s) => {
      const meta = metaBySeq.get(Number(s.sequence)) || {};
      return { ...s, ...meta };
    });
    const routeStops = Array.isArray(routePlan?.deliveryDestinations) ? routePlan.deliveryDestinations : [];
    const resolvedStops = (enrichedTripStops.length ? enrichedTripStops : routeStops)
      .map((s) => {
        const base = normalizeTripStop(s as Record<string, unknown>);
        if (!base) return null;
        const rec = s as Record<string, unknown>;
        return {
          ...rec,
          ...base,
          sequence: rec.sequence != null ? Number(rec.sequence) : undefined,
          stop_type: rec.stop_type ? String(rec.stop_type) : undefined,
          parcel_ids: Array.isArray(rec.parcel_ids) ? rec.parcel_ids.map(String) : undefined,
          failure_reason: rec.failure_reason != null ? String(rec.failure_reason) : undefined,
          issue_type: rec.issue_type != null ? String(rec.issue_type) : undefined,
          distance_from_stop_km: rec.distance_from_stop_km != null ? Number(rec.distance_from_stop_km) : undefined,
          skip_reason: rec.skip_reason != null ? String(rec.skip_reason) : undefined,
          receiver_name: rec.receiver_name != null ? String(rec.receiver_name) : undefined,
          proof_url: rec.proof_url != null ? String(rec.proof_url) : undefined,
          signature_url: rec.signature_url != null ? String(rec.signature_url) : undefined,
          arrived_at: rec.arrived_at != null ? String(rec.arrived_at) : undefined,
          completed_at: rec.completed_at != null ? String(rec.completed_at) : undefined,
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
    const workflow = deriveTripWorkflowState(
      trip,
      resolvedStops as unknown as Parameters<typeof deriveTripWorkflowState>[1],
      eventList
    );
    const routeDetails = routePlan?.routeDetails && typeof routePlan.routeDetails === "object"
      ? routePlan.routeDetails as Record<string, unknown>
      : {};
    const locationText = (...values: unknown[]) => values.map((value) => {
      if (typeof value === "string") return value.trim();
      if (!value || typeof value !== "object" || Array.isArray(value)) return "";
      const location = value as Record<string, unknown>;
      return String(location.address || location.formatted_address || location.formatted || location.display_name || location.name || location.location || "").trim();
    }).find((value) => value && !/^(origin|destination) (not recorded|unavailable)$/i.test(value)) || null;
    const routeStopsFromDetails = Array.isArray(routeDetails.stops) ? routeDetails.stops : [];
    const routeOrigin = routeDetails.origin || routeDetails.from || routePlan?.depot || null;
    const routeDestination = routeDetails.destination || routeDetails.dropoff || routeDetails.to
      || routeStopsFromDetails[routeStopsFromDetails.length - 1]
      || routeStops[routeStops.length - 1]
      || null;
    return normalizeTrip({
      ...trip,
      vehicle_id: trip.vehicle_id || assignment?.vehicle_id || null,
      driver_id: trip.driver_id || assignment?.driver_id || null,
      route_plan_id: trip.route_plan_id || assignment?.route_plan_id || routePlan?.id || null,
      routePlan: routePlan || null,
      distance_km: routePlan?.optimizedDistanceKm ?? trip.distance_km,
      duration_minutes: routePlan?.optimizedDurationMinutes ?? trip.duration_minutes,
      from_location: locationText(trip.from_location, routePlan?.pickupLocation, routeOrigin, booking?.pickup_location),
      to_location: locationText(trip.to_location, routeDestination, booking?.dropoff_location),
      from_latitude: trip.from_latitude ?? routePlan?.pickupLatitude ?? booking?.pickup_latitude,
      from_longitude: trip.from_longitude ?? routePlan?.pickupLongitude ?? booking?.pickup_longitude,
      to_latitude: trip.to_latitude ?? booking?.dropoff_latitude,
      to_longitude: trip.to_longitude ?? booking?.dropoff_longitude,
      load_kg: trip.load_kg ?? booking?.cargo_weight,
      ...buildActiveTripMapState(trip, workflow,
        vehiclesResult.data?.find((row) => String(row.id) === String(trip.vehicle_id || assignment?.vehicle_id)),
        driversResult.data?.find((row) => String(row.id) === String(trip.driver_id || assignment?.driver_id)),
        assignment, routePlan),
      stops: workflow.stops,
      active_stops: workflow.active_stops,
      routePlanStops: workflow.stops,
      active_return_tasks: workflow.active_return_tasks,
      archived_stops: workflow.archived_stops,
      trip_history: workflow.trip_history,
      outcome_summary: workflow.outcome_summary,
      display_status: workflow.display_status,
      is_active_trip: workflow.is_active_trip,
      has_active_returns: workflow.has_active_returns,
      current_stop: workflow.current_stop,
      events: eventList,
      scanned_barcodes: Array.from(scannedCodeSet),
      scanned_parcels: scannedParcels,
      parcel_status_history: parcelStatusHistory,
      vehicle_inspection: notesMeta.vehicle_inspection,
      cargo_acknowledgment: notesMeta.cargo_acknowledgment,
      proof_of_delivery: proofByTrip.get(String(trip.id)) || null,
      proofOfDelivery: proofByTrip.get(String(trip.id)) || null,
    });
  }));
}

export async function POST(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "operations", "create")) {
    return NextResponse.json({ error: "Permission denied: operations.create" }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }
  const stops = Array.isArray(body.stops) ? body.stops : [];
  const payload = buildTripPayload(body);
  if (!payload.id || !payload.from_location || !payload.to_location) {
    return NextResponse.json({ error: "id, from_location, and to_location are required" }, { status: 400 });
  }
  if (isInTransitStatus(payload.status) && !payload.vehicle_id) {
    return NextResponse.json({ error: "A vehicle must be assigned before a trip can be dispatched." }, { status: 400 });
  }

  if (payload.route_plan_id) {
    const linkedResult = await context.serviceClient.from("trips").select("*").eq("route_plan_id", payload.route_plan_id).maybeSingle();
    if (linkedResult.data) {
      await syncRoutePlanTripLink(context.serviceClient, linkedResult.data);
      return NextResponse.json(normalizeTrip(linkedResult.data));
    }
    if (linkedResult.error && !isMissingRoutePlanLinkColumn(linkedResult.error)) {
      return NextResponse.json({ error: `Unable to check for an existing route trip: ${linkedResult.error.message}` }, { status: 500 });
    }
  }

  let assignment;
  if (payload.driver_id || payload.vehicle_id) {
    try {
      assignment = await validateTripAssignment(context.serviceClient, payload, payload.driver_id || undefined);
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Driver and vehicle are not eligible for this trip." }, { status: 409 });
    }
    if (!isAirshipCourier(assignment.courier.name || assignment.courier.code)) {
      return NextResponse.json({ error: "Only Airship Express resources can be dispatched from VRDS." }, { status: 409 });
    }
    payload.courier_id = assignment.courier.id || payload.courier_id;
  }

  let { data, error } = await context.serviceClient.from("trips").insert(payload).select("*").single();
  if (error && (/column|schema cache/i.test(error.message) || error.code === "PGRST204")) {
    const legacy = {
      id: payload.id,
      booking_id: payload.booking_id,
      vehicle_id: payload.vehicle_id,
      driver_id: payload.driver_id,
      status: payload.status,
      progress: payload.progress,
      estimated_departure: payload.scheduled_at,
    };
    ({ data, error } = await context.serviceClient.from("trips").insert(legacy).select("*").single());
  }
  if (error?.code === "23503" && /trips_driver_id_fkey/i.test(error.message)) {
    return NextResponse.json({ error: "The selected driver has no dispatch profile yet. Apply the driver-profile backfill migration, then assign again." }, { status: 409 });
  }
  if (error?.code === "23505") {
    const existingByRoute = payload.route_plan_id
      ? await context.serviceClient.from("trips").select("*").eq("route_plan_id", payload.route_plan_id).maybeSingle()
      : { data: null, error: null };
    if (!existingByRoute.error && existingByRoute.data) {
      await syncRoutePlanTripLink(context.serviceClient, existingByRoute.data);
      return NextResponse.json(normalizeTrip(existingByRoute.data));
    }

    const existingById = await context.serviceClient.from("trips").select("*").eq("id", payload.id).maybeSingle();
    if (!existingById.error && existingById.data && payload.route_plan_id) {
      const existingRoutePlanId = String(existingById.data.route_plan_id || "");
      const routePlanResult = await context.serviceClient.from("route_plans").select("id,trip_id").eq("id", payload.route_plan_id).maybeSingle();
      const routePlanTripId = String(routePlanResult.data?.trip_id || "");
      const deterministicSupplyTripId = payload.id === `SUPPLY-${payload.route_plan_id}`;
      const belongsToRequestedPlan = existingRoutePlanId === payload.route_plan_id
        || (!existingRoutePlanId && (routePlanTripId === payload.id || deterministicSupplyTripId));

      if (belongsToRequestedPlan) {
        let recoveredTrip = existingById.data;
        if (!existingRoutePlanId) {
          const recovery = await context.serviceClient.from("trips").update({ route_plan_id: payload.route_plan_id }).eq("id", payload.id).is("route_plan_id", null).select("*").maybeSingle();
          if (!recovery.error && recovery.data) recoveredTrip = recovery.data;
        }
        await syncRoutePlanTripLink(context.serviceClient, { ...recoveredTrip, route_plan_id: payload.route_plan_id });
        return NextResponse.json(normalizeTrip({ ...recoveredTrip, route_plan_id: payload.route_plan_id }));
      }
    } else if (!existingById.error && existingById.data && payload.booking_id && String(existingById.data.booking_id || "") === String(payload.booking_id)) {
      return NextResponse.json(normalizeTrip(existingById.data));
    }

    const existingByBooking = payload.booking_id
      ? await context.serviceClient.from("trips").select("*").eq("booking_id", payload.booking_id).maybeSingle()
      : { data: null, error: null };
    if (!existingByBooking.error && existingByBooking.data) return NextResponse.json(normalizeTrip(existingByBooking.data));
  }
  if (error) {
    const forbidden = /permission denied|not authorized|rls|jwt/i.test(error.message);
    return NextResponse.json({ error: `Unable to create trip: ${error.message}` }, { status: forbidden ? 403 : 500 });
  }

  const activeStatus = isInTransitStatus(data.status);
  const assignmentStatus = activeStatus ? "in_progress" : "assigned";
  const bookingStatus = activeStatus ? "In Transit" : "Dispatched";
  if (data.booking_id && data.driver_id && data.vehicle_id) {
    const assignedAt = data.updated_at || new Date().toISOString();
    const { error: assignmentError } = await context.serviceClient.from("booking_assignments").upsert({
      booking_id: data.booking_id,
      driver_id: data.driver_id,
      vehicle_id: data.vehicle_id,
      route_plan_id: data.route_plan_id || payload.route_plan_id || null,
      assigned_at: assignedAt,
      status: assignmentStatus,
      updated_at: assignedAt,
    }, { onConflict: "booking_id" });
    if (assignmentError) return NextResponse.json({ error: `Trip was created, but its shared booking assignment could not be saved: ${assignmentError.message}` }, { status: 500 });
  }
  if (data.driver_id) await notifyDriverTripAssigned(context.serviceClient, data);
  await updateTripResources(context.serviceClient, { driverId: data.driver_id, vehicleId: data.vehicle_id }, activeStatus ? "In Transit" : "Assigned");
  if (data.booking_id) {
    await context.serviceClient.from("bookings").update({
      driver_id: data.driver_id || null,
      driver_name: payload.driver_name || null,
      vehicle_id: data.vehicle_id || null,
      vehicle_plate: body.vehicle_plate || null,
      status: bookingStatus,
    }).eq("id", data.booking_id);
  }
  const routePlanId = data.route_plan_id || payload.route_plan_id;
  if (routePlanId) {
    await syncRoutePlanTripLink(context.serviceClient, { ...data, route_plan_id: routePlanId }, true);
  }
  if (data.booking_id) await updateRemoteParcelStatus(context.serviceClient, data.booking_id, activeStatus ? "in_transit" : "booked");
  await persistTripStops(context.serviceClient, data.id, stops);
  return NextResponse.json(normalizeTrip({ ...data, stops }), { status: 201 });
}
