import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasPermission } from "../../../lib/permissions";
import { getRouteLocationCoordinates, isWithinMetroManila } from "../../../lib/metroManilaGeo";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import { createFtmOwnedParcelClient } from "../../../lib/server/ftmSupabase";
import { FTM_PARCELS_SCHEMA_SETUP, syncRouteParcelLinks, validateRouteParcelSelection, validateRouteParcelSuggestions } from "../../../lib/server/ftmParcels";
import { isRoutePlanSchemaUnavailable, normalizeRoutePlan } from "../../../lib/server/ftmRoutePlans";
import { linkTransportationRequestsToRoutePlan } from "../../../lib/server/ftmIncomingTransport";
import { AIRSHIP_COURIER_NAME, belongsToAirshipCourier, getAirshipCouriers, isAirshipCourier } from "../../../lib/server/ftmCourier";

export const dynamic = "force-dynamic";

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function routePolylineFromPlan(plan: Record<string, unknown>) {
  const geojson = asRecord(plan.route_geojson || plan.routeGeojson);
  const features = Array.isArray(geojson.features) ? geojson.features : [];
  const geometry = asRecord(geojson.route_geometry || asRecord(features[0]).geometry);
  const coordinates = geometry.coordinates;
  return Array.isArray(coordinates)
    ? coordinates.filter((coordinate: unknown) => Array.isArray(coordinate) && coordinate.length >= 2)
      .map((coordinate: number[]) => ({ lng: coordinate[0], lat: coordinate[1] }))
    : [];
}

function isAirshipRoutePlan(routePlan: Record<string, unknown>, courierIds: Set<string>) {
  const details = asRecord(routePlan.route_details || routePlan.routeDetails);
  return belongsToAirshipCourier(routePlan, courierIds)
    || (details.manual_fleet === true && isAirshipCourier(details.owner));
}

async function ensureRoutePlanBooking(supabase: SupabaseClient, routePlan: Record<string, unknown>) {
  const routePlanId = String(routePlan.id);
  const findExisting = () => supabase.from("bookings").select("id").eq("route_plan_id", routePlanId).limit(1).maybeSingle();
  const { data: existing, error: lookupError } = await findExisting();
  if (lookupError) throw new Error(`Unable to find an existing booking for this route: ${lookupError.message}`);

  const details = asRecord(routePlan.route_details || routePlan.routeDetails);
  const parcelIdsValue = details.included_parcel_ids ?? details.parcel_ids ?? routePlan.parcel_ids ?? routePlan.parcelIds ?? [];
  const parcelIds = Array.isArray(parcelIdsValue) ? Array.from(new Set(parcelIdsValue.map(String).filter(Boolean))) : [];
  const destinations = Array.isArray(routePlan.delivery_destinations) ? routePlan.delivery_destinations : [];
  const destination = asRecord(destinations[destinations.length - 1] || details.destination);
  const origin = asRecord(details.origin || routePlan.depot);
  let bookingId = String(existing?.id || "");
  if (!bookingId) {
    const isSupplyRoute = String(details.transport_purpose || details.purpose || "").toLowerCase().includes("supply")
      || Boolean(details.supply_manifest || details.supplyManifest);
    const departure = routePlan.scheduled_at || details.scheduled_at || asRecord(details.schedule).depart_at || null;
    const arrival = routePlan.expected_arrival || asRecord(details.schedule).expected_arrival || null;
    const bookingPayload = {
      id: `BK-${routePlanId}`,
      route_plan_id: routePlanId,
      booking_type: isSupplyRoute ? "Company Supply" : "Business Parcel",
      courier: AIRSHIP_COURIER_NAME,
      courier_id: routePlan.courier_id || null,
      pickup_location: routePlan.pickup_location || origin.name || origin.address || null,
      pickup_latitude: routePlan.pickup_latitude ?? origin.lat ?? origin.latitude ?? null,
      pickup_longitude: routePlan.pickup_longitude ?? origin.lng ?? origin.longitude ?? null,
      dropoff_location: destination.name || destination.address || destination.location || null,
      dropoff_latitude: destination.lat ?? destination.latitude ?? null,
      dropoff_longitude: destination.lng ?? destination.longitude ?? null,
      delivery_destinations: destinations,
      status: "Pending",
      cargo_description: isSupplyRoute
        ? String(details.supply_manifest || details.supplyManifest || `Company supply route: ${String(routePlan.name || routePlan.id)}`)
        : parcelIds.length
          ? `${parcelIds.length} parcel(s) for ${AIRSHIP_COURIER_NAME}; parcel_ids=${parcelIds.join(",")}`
          : `Saved route: ${String(routePlan.name || routePlan.route_type || routePlan.id)}`,
      cargo_weight: Number(details.estimated_load_kg ?? details.cargo_weight_kg ?? 0) || 0,
      quantity: isSupplyRoute ? Math.max(1, Number(details.supply_units) || 1) : parcelIds.length || 1,
      priority: String(details.priority || "normal"),
      pickup_date: departure ? String(departure).slice(0, 10) : routePlan.planned_delivery_date || null,
      pickup_time: departure && String(departure).includes("T") ? `${String(departure).slice(11, 16)}:00` : null,
      pickup_at: departure,
      delivery_schedule: arrival,
      idempotency_key: `route-plan:${routePlanId}`,
    };
    const { data: created, error: createError } = await supabase.rpc("create_ftm_booking_from_route_plan", {
      p_route_plan_id: routePlanId,
      p_payload: bookingPayload,
    });
    if (createError) {
      const { data: concurrentBooking } = await findExisting();
      if (!concurrentBooking) throw new Error(`Unable to create a booking for this route: ${createError.message}`);
      bookingId = String(concurrentBooking.id);
    } else if (created) {
      const record = Array.isArray(created) ? asRecord(created[0]) : asRecord(created);
      bookingId = String(record.id || `BK-${routePlanId}`);
    } else {
      throw new Error("The route booking was not returned after creation.");
    }
  }

  const { error: linkError } = await supabase.from("route_plan_bookings").upsert({ route_plan_id: routePlanId, booking_id: bookingId }, { onConflict: "route_plan_id,booking_id" });
  if (linkError && !(/route_plan_bookings/i.test(linkError.message) && /route_plan_id/i.test(linkError.message))) {
    throw new Error(`Booking was created, but the route reference link could not be synchronized: ${linkError.message}`);
  }

  if (parcelIds.length) {
    const parcelClient = createFtmOwnedParcelClient();
    if (!parcelClient) throw new Error("The parcel database is not configured, so route parcels could not be linked to the booking.");
    const { error: parcelLinkError } = await parcelClient.from("parcels")
      .update({ booking_id: bookingId })
      .in("id", parcelIds)
      .eq("route_plan_id", routePlanId);
    if (parcelLinkError) throw new Error(`Booking was created, but route parcels could not be linked: ${parcelLinkError.message}`);
  }
  return bookingId;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "vrds", "view")) {
    return NextResponse.json({ error: "Permission denied: vrds.view" }, { status: 403 });
  }
  const { data, error } = await context.serviceClient.from("route_plans").select("*").eq("id", id).maybeSingle();
  if (error) {
    if (isRoutePlanSchemaUnavailable(error)) return NextResponse.json({ error: "Route plan not found" }, { status: 404 });
    return NextResponse.json({ error: `Unable to load route plan: ${error.message}` }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: "Route plan not found" }, { status: 404 });
  const courierIds = new Set((await getAirshipCouriers(context.serviceClient)).map((courier) => courier.id));
  if (!isAirshipRoutePlan(data, courierIds)) return NextResponse.json({ error: "Route plan not found" }, { status: 404 });
  return NextResponse.json(normalizeRoutePlan(data));
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "vrds", "update")) {
    return NextResponse.json({ error: "Permission denied: vrds.update" }, { status: 403 });
  }
  const { data: existingPlan, error: existingPlanError } = await context.serviceClient.from("route_plans").select("*").eq("id", id).maybeSingle();
  if (existingPlanError) return NextResponse.json({ error: `Unable to load route plan: ${existingPlanError.message}` }, { status: 500 });
  if (!existingPlan) return NextResponse.json({ error: "Route plan not found." }, { status: 404 });
  const updateCourierIds = new Set((await getAirshipCouriers(context.serviceClient)).map((courier) => courier.id));
  if (!isAirshipRoutePlan(existingPlan, updateCourierIds)) return NextResponse.json({ error: "Route plan not found." }, { status: 404 });
  if (!updateCourierIds.size) return NextResponse.json({ error: "No active Airship Express courier is registered." }, { status: 409 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }
  const allowedStatuses = new Set(["draft", "planned", "assigned", "vehicle_assigned", "driver_assigned", "ready", "active", "in_progress", "completed", "completed_with_remaining", "failed", "cancelled"]);
  if (body.status && !allowedStatuses.has(String(body.status).toLowerCase())) {
    return NextResponse.json({ error: "Invalid route plan status." }, { status: 400 });
  }
  const routeDetailsValue = body.route_details ?? body.routeDetails;
  const routeDetails = asRecord(routeDetailsValue);
  const locationsChanged = routeDetailsValue !== undefined
    || body.delivery_destinations !== undefined
    || body.deliveryDestinations !== undefined
    || body.pickup_latitude !== undefined
    || body.pickup_longitude !== undefined
    || body.pickupLatitude !== undefined
    || body.pickupLongitude !== undefined;
  if (locationsChanged) {
    const storedDetails = asRecord(existingPlan.route_details || existingPlan.routeDetails);
    const effectiveDetails = { ...storedDetails, ...routeDetails };
    const deliveryDestinations = body.delivery_destinations
      ?? body.deliveryDestinations
      ?? existingPlan.delivery_destinations
      ?? [];
    const deliveries = Array.isArray(deliveryDestinations) ? deliveryDestinations : [];
    const origin = effectiveDetails.origin || {
      lat: body.pickup_latitude ?? body.pickupLatitude ?? existingPlan.pickup_latitude,
      lng: body.pickup_longitude ?? body.pickupLongitude ?? existingPlan.pickup_longitude,
    };
    const destination = effectiveDetails.destination || deliveries[deliveries.length - 1];
    const routeLocations = [
      { label: "Origin", point: origin },
      ...(Array.isArray(effectiveDetails.stops)
        ? effectiveDetails.stops.map((point: unknown, index: number) => ({ label: `Stop #${index + 1}`, point }))
        : []),
      { label: "Destination", point: destination },
      ...deliveries.map((point: unknown, index: number) => ({ label: `Destination #${index + 1}`, point })),
    ];
    const invalidLocation = routeLocations.find(({ point }) => {
      const coordinates = getRouteLocationCoordinates(point);
      return !coordinates || !isWithinMetroManila(coordinates.lat, coordinates.lng);
    });
    if (invalidLocation) {
      return NextResponse.json({
        error: `${invalidLocation.label} must have valid coordinates inside Metro Manila.`,
      }, { status: 400 });
    }
  }
  let includedParcelIds = routeDetails?.included_parcel_ids ?? routeDetails?.parcel_ids;
  const suggestedParcelIds = routeDetails?.suggested_parcel_ids ?? routeDetails?.suggestedParcelIds;
  if (includedParcelIds !== undefined) {
    if (!Array.isArray(includedParcelIds)) return NextResponse.json({ error: "included_parcel_ids must be an array." }, { status: 400 });
    if (includedParcelIds.length) {
    const parcelClient = createFtmOwnedParcelClient();
      if (!parcelClient) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
      const selection = await validateRouteParcelSelection(context.serviceClient, parcelClient, includedParcelIds.map(String), id);
      if (!selection.valid) return NextResponse.json({ error: selection.error }, { status: 409 });
    }
  }
  if (suggestedParcelIds !== undefined) {
    if (!Array.isArray(suggestedParcelIds)) return NextResponse.json({ error: "suggested_parcel_ids must be an array." }, { status: 400 });
    const parcelClient = suggestedParcelIds.length ? createFtmOwnedParcelClient() : null;
    if (suggestedParcelIds.length && !parcelClient) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
    const effectiveDetails = routeDetailsValue !== undefined
      ? routeDetails
      : asRecord(existingPlan.route_details || existingPlan.routeDetails);
    const routeCoverage = [effectiveDetails.origin, ...(Array.isArray(effectiveDetails.stops) ? effectiveDetails.stops : []), effectiveDetails.destination,
      ...(Array.isArray(body.delivery_destinations ?? body.deliveryDestinations) ? body.delivery_destinations ?? body.deliveryDestinations : existingPlan.delivery_destinations || [])]
      .filter((point) => point && typeof point === "object");
    const assignedIds = includedParcelIds ?? effectiveDetails.included_parcel_ids ?? effectiveDetails.parcel_ids ?? [];
    const mergedPlan = { ...existingPlan, ...body };
    const suggestionResult = suggestedParcelIds.length && parcelClient
      ? await validateRouteParcelSuggestions(context.serviceClient, parcelClient, suggestedParcelIds.map(String), Array.isArray(assignedIds) ? assignedIds.map(String) : [], id, routeCoverage, routePolylineFromPlan(mergedPlan), Number(effectiveDetails.suggestion_distance_threshold_km) || 5)
      : { suggestions: [], error: null };
    if (suggestionResult.error) return NextResponse.json({ error: suggestionResult.error }, { status: 500 });
    if (routeDetailsValue !== undefined) {
      const autoLinkedSuggestions = body.auto_assign_suggestions === true
        ? suggestionResult.suggestions.filter(({ pickupDistanceKm, deliveryDistanceKm, pickupUsesRouteOriginFallback }) =>
          (pickupDistanceKm != null && pickupDistanceKm <= 2) || (pickupUsesRouteOriginFallback && deliveryDistanceKm != null && deliveryDistanceKm <= 2))
        : [];
      const autoLinkedIds = autoLinkedSuggestions.map(({ parcel }) => String(parcel.id));
      if (autoLinkedIds.length) {
        const combinedIds = Array.from(new Set([...(Array.isArray(includedParcelIds) ? includedParcelIds.map(String) : []), ...autoLinkedIds]));
        const parcelClientForSelection = createFtmOwnedParcelClient();
        if (!parcelClientForSelection) return NextResponse.json({ error: "Database not configured" }, { status: 503 });
        const selection = await validateRouteParcelSelection(context.serviceClient, parcelClientForSelection, combinedIds, id);
        if (!selection.valid) return NextResponse.json({ error: selection.error }, { status: 409 });
        includedParcelIds = combinedIds;
        routeDetails.included_parcel_ids = combinedIds;
        const previouslyAutoLinkedIds = Array.isArray(routeDetails.auto_linked_parcel_ids) ? routeDetails.auto_linked_parcel_ids.map(String) : [];
        routeDetails.auto_linked_parcel_ids = Array.from(new Set([...previouslyAutoLinkedIds, ...autoLinkedIds]));
        const includedParcels = Array.isArray(routeDetails.included_parcels) ? routeDetails.included_parcels : [];
        routeDetails.included_parcels = [...includedParcels.filter((item: Record<string, unknown>) => !autoLinkedIds.includes(String(item.id))), ...autoLinkedSuggestions.map(({ parcel }) => ({
          id: String(parcel.id),
          tracking_number: parcel.tracking_number || parcel.trackingNumber || String(parcel.id),
          pickup_address: parcel.pickup_address || parcel.pickup_location || parcel.sender_address || asRecord(effectiveDetails.origin).address || asRecord(effectiveDetails.origin).name || body.pickup_location || existingPlan.pickup_location || "",
          delivery_address: parcel.dropoff_location || parcel.delivery_address || parcel.destination || parcel.address || "",
        }))];
      }
      const remainingSuggestions = suggestionResult.suggestions.filter(({ parcel }) => !autoLinkedIds.includes(String(parcel.id)));
      routeDetails.suggested_parcel_ids = remainingSuggestions.map(({ parcel }) => String(parcel.id));
      routeDetails.suggested_parcels = remainingSuggestions.map(({ parcel, distanceKm, matchedLocation, reason }) => ({
        id: String(parcel.id),
        distance_km: Number(distanceKm.toFixed(2)),
        matched_location: matchedLocation,
        reason,
      }));
    }
  }
  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  const assign = (column: string, ...keys: string[]) => {
    const key = keys.find((candidate) => Object.prototype.hasOwnProperty.call(body, candidate));
    if (key) updates[column] = body[key];
  };
  assign("status", "status");
  assign("pickup_location", "pickup_location", "pickupLocation");
  assign("pickup_latitude", "pickup_latitude", "pickupLatitude");
  assign("pickup_longitude", "pickup_longitude", "pickupLongitude");
  assign("delivery_destinations", "delivery_destinations", "deliveryDestinations");
  assign("planned_delivery_date", "planned_delivery_date", "plannedDeliveryDate");
  assign("vehicle_id", "vehicle_id", "vehicleId");
  assign("driver_id", "driver_id", "driverId");
  assign("vehicle_info", "vehicle_info", "vehicleInfo");
  assign("driver_info", "driver_info", "driverInfo");
  assign("route_geojson", "route_geojson", "routeGeojson");
  assign("baseline_route", "baseline_route", "baselineRoute");
  assign("optimized_route", "optimized_route", "optimizedRoute");
  assign("stop_sequence", "stop_sequence", "stopSequence");
  assign("depot", "depot");
  assign("distance_km", "distance_km", "distanceKm");
  assign("estimated_duration_min", "estimated_duration_min", "durationMinutes");
  assign("baseline_distance_km", "baseline_distance_km", "baselineDistanceKm");
  assign("baseline_duration_min", "baseline_duration_min", "baselineDurationMinutes");
  assign("optimized_distance_km", "optimized_distance_km", "optimizedDistanceKm");
  assign("optimized_duration_min", "optimized_duration_min", "optimizedDurationMinutes");
  assign("distance_saved_km", "distance_saved_km", "distanceSavedKm");
  assign("fuel_efficiency_km_per_l", "fuel_efficiency_km_per_l", "fuelEfficiencyKmPerL");
  assign("baseline_fuel_liters", "baseline_fuel_liters", "baselineFuelLiters");
  assign("optimized_fuel_liters", "optimized_fuel_liters", "optimizedFuelLiters");
  assign("fuel_saved_liters", "fuel_saved_liters", "fuelSavedLiters");
  assign("eta_impact_min", "eta_impact_min", "etaImpactMinutes");
  assign("optimization_result", "optimization_result", "optimizationResult");
  if (routeDetailsValue !== undefined) updates.route_details = routeDetails;
  if (body.courier !== undefined && (typeof body.courier !== "string" || !isAirshipCourier(body.courier))) return NextResponse.json({ error: "Route plans can only use Airship Express." }, { status: 400 });
  updates.courier = AIRSHIP_COURIER_NAME;
  updates.courier_id = String(existingPlan.courier_id || [...updateCourierIds][0]);

  const { data, error } = await context.serviceClient.from("route_plans").update(updates).eq("id", id).select("*").maybeSingle();
  if (error) return NextResponse.json({ error: `Unable to update route plan: ${error.message}` }, { status: error.code === "23514" ? 409 : 500 });
  if (!data) return NextResponse.json({ error: "Route plan not found." }, { status: 404 });
  if (Array.isArray(includedParcelIds)) {
    const parcelClient = createFtmOwnedParcelClient();
    const linkResult = parcelClient ? await syncRouteParcelLinks(parcelClient, String(data.id), includedParcelIds.map(String)) : { error: "Parcel database is not configured." };
    if (linkResult.error) {
      const parcelTableMissing = /public\.parcels.*(schema cache|does not exist|could not find)|could not find the table 'public\.parcels'/i.test(linkResult.error);
      return NextResponse.json({
        ...normalizeRoutePlan(data),
        parcel_link_warning: linkResult.error,
        ...(parcelTableMissing ? { parcel_setup_sql: FTM_PARCELS_SCHEMA_SETUP } : {}),
      }, { status: 200 });
    }
  }
  const status = String(updates.status || data.status || "").toLowerCase();

  // If this route plan already has an active trip, synchronize updated route notice to driver
  const routeChanged = Boolean(updates.route_details || updates.stop_sequence || updates.delivery_destinations);
  if (routeChanged) {
    try {
      const { data: linkedTrips } = await context.serviceClient
        .from("trips")
        .select("id, driver_id, status")
        .eq("route_plan_id", String(data.id))
        .not("status", "in", "(Completed,Cancelled,Rejected)");

      for (const activeTrip of linkedTrips || []) {
        const stopSeq = asRecord(data.stop_sequence);
        const det = asRecord(data.route_details);
        const rawStops = Array.isArray(stopSeq.optimized) && stopSeq.optimized.length >= 2
          ? (stopSeq.optimized as Array<Record<string, unknown>>)
          : [
              ...(det.origin ? [det.origin as Record<string, unknown>] : []),
              ...(Array.isArray(det.stops) ? (det.stops as Array<Record<string, unknown>>) : []),
              ...(det.destination ? [det.destination as Record<string, unknown>] : []),
            ];

        if (rawStops.length > 0) {
          const { data: existingStops } = await context.serviceClient
            .from("trip_stops")
            .select("sequence, status")
            .eq("trip_id", String(activeTrip.id));
          const terminalSeqs = new Set(
            (existingStops || [])
              .filter((s) => ["completed", "failed", "skipped"].includes(String(s.status || "").toLowerCase()))
              .map((s) => Number(s.sequence))
          );

          const pendingRows = rawStops
            .map((s, idx) => ({
              trip_id: String(activeTrip.id),
              route_plan_id: String(data.id),
              sequence: idx + 1,
              name: String(s.name || s.address || `Stop ${idx + 1}`),
              latitude: Number(s.lat ?? s.latitude ?? 0),
              longitude: Number(s.lng ?? s.longitude ?? 0),
              status: "pending",
            }))
            .filter((row) => !terminalSeqs.has(row.sequence) && Number.isFinite(row.latitude) && Number.isFinite(row.longitude));

          if (pendingRows.length > 0) {
            await context.serviceClient.from("trip_stops").upsert(pendingRows, { onConflict: "trip_id,sequence" });
          }
        }

        if (activeTrip.driver_id) {
          await context.serviceClient.from("notifications").insert({
            user_id: activeTrip.driver_id,
            title: "Route Updated by Dispatch",
            message: `Dispatch updated route plan "${String(data.name || data.id)}". Review the latest approved stop sequence.`,
            is_read: false,
          });
        }
      }
    } catch (syncErr) {
      console.warn("Non-fatal active trip route sync warning:", syncErr instanceof Error ? syncErr.message : String(syncErr));
    }
  }

  let linkedTransportRequestIds: string[] = [];
  let transportRequestLinkWarning: string | null = null;
  const savedDetails = asRecord(data.route_details || routeDetails);
  const requestedTransportIds = Array.isArray(savedDetails.linked_transport_request_ids)
    ? savedDetails.linked_transport_request_ids.map(String).filter(Boolean)
    : Array.isArray(body.linked_transport_request_ids)
      ? body.linked_transport_request_ids.map(String).filter(Boolean)
      : [];
  if (requestedTransportIds.length) {
    try {
      const linkRes = await linkTransportationRequestsToRoutePlan(context.serviceClient, {
        requestIds: requestedTransportIds,
        routePlanId: String(data.id),
        routePlanName: String(data.name || data.id),
        scheduledAt: typeof data.scheduled_at === "string" ? data.scheduled_at : null,
        expectedArrival: typeof data.expected_arrival === "string" ? data.expected_arrival : null,
        actorName: String(context.profile?.full_name || context.user.email || "Fleet Planner"),
      });
      linkedTransportRequestIds = linkRes.linkedIds;
      if (linkRes.warnings.length) {
        transportRequestLinkWarning = linkRes.warnings.join(" ");
      }
    } catch (linkErr) {
      transportRequestLinkWarning = linkErr instanceof Error ? linkErr.message : "Unable to synchronize delivery requests with this route plan.";
    }
  }

  if (status === "in_progress") {
    try {
      const bookingId = await ensureRoutePlanBooking(context.serviceClient, data);
      return NextResponse.json({
        ...normalizeRoutePlan(data),
        booking_id: bookingId,
        ...(linkedTransportRequestIds.length ? { linked_transport_request_ids: linkedTransportRequestIds } : {}),
        ...(transportRequestLinkWarning ? { transport_request_link_warning: transportRequestLinkWarning } : {}),
      });
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Route activated, but its booking could not be prepared." }, { status: 500 });
    }
  }
  return NextResponse.json({
    ...normalizeRoutePlan(data),
    ...(linkedTransportRequestIds.length ? { linked_transport_request_ids: linkedTransportRequestIds } : {}),
    ...(transportRequestLinkWarning ? { transport_request_link_warning: transportRequestLinkWarning } : {}),
  });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "vrds", "delete")) {
    return NextResponse.json({ error: "Permission denied: vrds.delete" }, { status: 403 });
  }
  const { data: plan, error: lookupError } = await context.serviceClient.from("route_plans").select("id,trip_id,status,courier,courier_id,route_details").eq("id", id).maybeSingle();
  if (lookupError) return NextResponse.json({ error: `Unable to load route plan: ${lookupError.message}` }, { status: 500 });
  if (!plan) return NextResponse.json({ error: "Route plan not found." }, { status: 404 });
  const deleteCourierIds = new Set((await getAirshipCouriers(context.serviceClient)).map((courier) => courier.id));
  if (!isAirshipRoutePlan(plan, deleteCourierIds)) return NextResponse.json({ error: "Route plan not found." }, { status: 404 });
  if (plan.trip_id || ["in_progress", "completed", "completed_with_remaining"].includes(String(plan.status || "").toLowerCase())) {
    return NextResponse.json({ error: "This route plan is linked to trip history and cannot be deleted. Cancel it instead." }, { status: 409 });
  }
  const { data: linkedBooking, error: bookingLookupError } = await context.serviceClient.from("bookings").select("id,status,driver_id,vehicle_id").eq("route_plan_id", id).maybeSingle();
  if (bookingLookupError) return NextResponse.json({ error: `Unable to check for a linked booking: ${bookingLookupError.message}` }, { status: 500 });
  if (linkedBooking) return NextResponse.json({ error: "This Route Plan has a linked booking. Cancel the booking and keep the plan as history instead of deleting it.", booking_id: linkedBooking.id, booking_status: linkedBooking.status }, { status: 409 });
  const { error } = await context.serviceClient.from("route_plans").delete().eq("id", id);
  if (error) return NextResponse.json({ error: `Unable to delete route plan: ${error.message}` }, { status: 500 });
  return NextResponse.json({ success: true, id });
}
