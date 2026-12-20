import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasPermission } from "../../../../lib/permissions";
import { authenticateFtmRequest } from "../../../../lib/server/ftmRequestAuth";
import { createFtmOwnedParcelClient } from "../../../../lib/server/ftmSupabase";
import { normalizeBooking, validateBookingAssignment } from "../../../../lib/server/ftmBookings";
import { belongsToAirshipCourier, getAirshipCouriers, isAirshipCourier } from "../../../../lib/server/ftmCourier";
import { syncTransportationRequestsOnAssignment } from "../../../../lib/server/ftmIncomingTransport";

export const dynamic = "force-dynamic";

type BookingTripSource = {
  id: string;
  route_plan_id?: string | null;
  courier_id?: string | null;
  pickup_location?: string | null;
  dropoff_location?: string | null;
  pickup_latitude?: number | null;
  pickup_longitude?: number | null;
  dropoff_latitude?: number | null;
  dropoff_longitude?: number | null;
  total_weight_kg?: number | null;
  load_kg?: number | null;
  cargo_weight?: number | null;
};

type TripAssignment = {
  driverId?: string;
  driverName?: string;
  vehicleId?: string;
  vehiclePlate?: string | null;
};

async function syncAssignedTrip(supabase: SupabaseClient, booking: BookingTripSource, assignment: TripAssignment) {
  if (!booking.id || !assignment.driverId || !assignment.vehicleId) return null;
  const trip = {
    id: `TRIP-${booking.id}`,
    booking_id: booking.id,
    route_plan_id: booking.route_plan_id || null,
    courier_id: booking.courier_id || null,
    driver_id: assignment.driverId,
    driver_name: assignment.driverName || null,
    vehicle_id: assignment.vehicleId,
    vehicle_plate: assignment.vehiclePlate || null,
    from_location: booking.pickup_location || null,
    to_location: booking.dropoff_location || null,
    from_latitude: booking.pickup_latitude || null,
    from_longitude: booking.pickup_longitude || null,
    to_latitude: booking.dropoff_latitude || null,
    to_longitude: booking.dropoff_longitude || null,
    load_kg: booking.total_weight_kg || booking.load_kg || booking.cargo_weight || 0,
    status: "Assigned",
    progress: 0,
    pickup_status: "pending",
    updated_at: new Date().toISOString(),
  };
  const { data: existing, error: lookupError } = await supabase.from("trips").select("id").eq("booking_id", booking.id).maybeSingle();
  if (lookupError) {
    console.warn("Unable to look up assigned trip for booking:", lookupError.message);
    return null;
  }
  const persist = async (payload: Record<string, unknown>) => existing
    ? supabase.from("trips").update(payload).eq("id", existing.id).select("id").single()
    : supabase.from("trips").insert(payload).select("id").single();
  let result = await persist(trip);
  if (result.error && /column .* does not exist|schema cache|from_location|to_location|from_latitude|from_longitude|to_latitude|to_longitude|load_kg/i.test(result.error.message)) {
    const legacy = { ...trip } as Record<string, unknown>;
    delete legacy.from_location;
    delete legacy.to_location;
    delete legacy.from_latitude;
    delete legacy.from_longitude;
    delete legacy.to_latitude;
    delete legacy.to_longitude;
    delete legacy.load_kg;
    result = await persist(legacy);
  }
  if (result.error) {
    console.warn("Unable to synchronize assigned trip for driver app:", result.error.message);
    return null;
  }
  const tripId = String(result.data?.id || existing?.id || trip.id);

  // Sync ordered OR-Tools / approved stops from route_plan into trip_stops
  if (booking.route_plan_id) {
    try {
      const { data: rp } = await supabase
        .from("route_plans")
        .select("id, pickup_location, pickup_latitude, pickup_longitude, delivery_destinations, route_details, stop_sequence")
        .eq("id", booking.route_plan_id)
        .maybeSingle();
      if (rp) {
        const details = (rp.route_details && typeof rp.route_details === "object" ? rp.route_details : {}) as Record<string, unknown>;
        const stopSeq = (rp.stop_sequence && typeof rp.stop_sequence === "object" ? rp.stop_sequence : {}) as Record<string, unknown>;
        const optimizedList = Array.isArray(stopSeq.optimized) ? stopSeq.optimized : [];
        const rawStops: Array<Record<string, unknown>> = optimizedList.length >= 2
          ? (optimizedList as Array<Record<string, unknown>>)
          : [
              ...(details.origin ? [details.origin as Record<string, unknown>] : rp.pickup_location ? [{ kind: "hub", name: rp.pickup_location, address: rp.pickup_location, lat: rp.pickup_latitude, lng: rp.pickup_longitude }] : []),
              ...(Array.isArray(details.stops) ? (details.stops as Array<Record<string, unknown>>) : []),
              ...(details.destination ? [details.destination as Record<string, unknown>] : Array.isArray(rp.delivery_destinations) && rp.delivery_destinations.length ? [rp.delivery_destinations[rp.delivery_destinations.length - 1] as Record<string, unknown>] : []),
            ];

        if (rawStops.length > 0) {
          const baseRows = rawStops.map((s, idx) => ({
            trip_id: tripId,
            route_plan_id: String(rp.id),
            sequence: idx + 1,
            name: String(s.name || s.address || `Stop ${idx + 1}`),
            latitude: Number(s.lat ?? s.latitude ?? 0),
            longitude: Number(s.lng ?? s.longitude ?? 0),
            status: "pending",
          })).filter((r) => Number.isFinite(r.latitude) && Number.isFinite(r.longitude) && (r.latitude !== 0 || r.longitude !== 0));

          if (baseRows.length > 0) {
            await supabase.from("trip_stops").upsert(baseRows, { onConflict: "trip_id,sequence" });
          }
        }
      }
    } catch (stopSyncErr) {
      console.warn("Non-fatal trip_stops sync warning:", stopSyncErr instanceof Error ? stopSyncErr.message : String(stopSyncErr));
    }
  }

  return tripId;
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "vrds", "update")) {
    return NextResponse.json({ error: "Permission denied: vrds.update" }, { status: 403 });
  }

  let body: { driver_id?: string; driver_name?: string; vehicle_id?: string; vehicle_plate?: string; courier_id?: string; courier?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }
  const bookingId = id;
  const { driver_id, driver_name, vehicle_id, vehicle_plate } = body;
  if (!driver_id || !vehicle_id) {
    return NextResponse.json({ error: "driver_id and vehicle_id are required" }, { status: 400 });
  }

  const supabase = context.serviceClient;
  const { data: bookingBefore, error: lookupError } = await supabase
    .from("bookings")
    .select("*")
    .eq("id", bookingId)
    .maybeSingle();
  if (lookupError) return NextResponse.json({ error: `Unable to load booking for assignment: ${lookupError.message}` }, { status: 500 });
  if (!bookingBefore) return NextResponse.json({ error: "Booking not found" }, { status: 404 });

  let validation;
  try {
    const { data: linkedTrip, error: tripLookupError } = await supabase.from("trips").select("id").eq("booking_id", bookingId).maybeSingle();
    if (tripLookupError) throw new Error(`Unable to verify the booking's current trip: ${tripLookupError.message}`);
    validation = await validateBookingAssignment(supabase, bookingBefore, driver_id, vehicle_id, body.courier_id || body.courier, linkedTrip?.id ? String(linkedTrip.id) : undefined);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Driver and vehicle are not eligible for this booking." }, { status: 409 });
  }
  if (!isAirshipCourier(validation.courier.name || validation.courier.code)) {
    return NextResponse.json({ error: "Only Airship Express bookings can be assigned from VRDS." }, { status: 409 });
  }

  const assignedVehiclePlate = validation.vehicle.plate_number || vehicle_plate || null;
  const { data, error } = await supabase.rpc("assign_ftm_booking_resources", {
    p_booking_id: bookingId,
    p_driver_id: driver_id,
    p_vehicle_id: vehicle_id,
    p_driver_name: driver_name || validation.driver.full_name || null,
    p_vehicle_plate: assignedVehiclePlate,
    p_actor_id: context.user.id,
  });
  if (error) {
    const conflict = /overlapping|already on an active|unavailable|capacity|eligible|courier|cancelled|completed/i.test(error.message);
    return NextResponse.json({ error: error.message || "Unable to assign booking resources." }, { status: conflict ? 409 : 500 });
  }
  if (!data) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  const { data: assignment, error: assignmentLookupError } = await supabase.from("booking_assignments").select("*").eq("booking_id", bookingId).maybeSingle();
  if (assignmentLookupError) return NextResponse.json({ error: `Assignment was saved, but its current record could not be loaded: ${assignmentLookupError.message}`, booking_id: bookingId }, { status: 500 });
  const assignedAt = new Date().toISOString();

  if (data.route_plan_id) {
    const [{ data: routePlan, error: routePlanLookupError }, { data: assignedVehicle, error: vehicleLookupError }] = await Promise.all([
      supabase.from("route_plans").select("vehicle_info,driver_info,optimization_result,baseline_distance_km,optimized_distance_km").eq("id", data.route_plan_id).maybeSingle(),
      supabase.from("vehicles").select("id,plate_number,vehicle_type,capacity_kg,fuel_efficiency,courier_id").eq("id", vehicle_id).maybeSingle(),
    ]);
    const syncLookupError = routePlanLookupError || vehicleLookupError;
    if (syncLookupError || !routePlan || !assignedVehicle) {
      return NextResponse.json({
        error: "Booking was assigned, but its route-plan vehicle/driver snapshot could not be loaded.",
        details: syncLookupError?.message || "Linked route plan or vehicle was not found.",
        booking_id: data.id,
        route_plan_id: data.route_plan_id,
      }, { status: 500 });
    }
    const fuelEfficiencyKmPerL = Number(assignedVehicle.fuel_efficiency);
    const validFuelEfficiency = Number.isFinite(fuelEfficiencyKmPerL) && fuelEfficiencyKmPerL > 0
      ? fuelEfficiencyKmPerL
      : null;
    const baselineDistanceKm = routePlan.baseline_distance_km == null ? NaN : Number(routePlan.baseline_distance_km);
    const optimizedDistanceKm = routePlan.optimized_distance_km == null ? NaN : Number(routePlan.optimized_distance_km);
    const baselineFuelLiters = validFuelEfficiency !== null && Number.isFinite(baselineDistanceKm)
      ? baselineDistanceKm / validFuelEfficiency
      : null;
    const optimizedFuelLiters = validFuelEfficiency !== null && Number.isFinite(optimizedDistanceKm)
      ? optimizedDistanceKm / validFuelEfficiency
      : null;
    const fuelSavedLiters = baselineFuelLiters !== null && optimizedFuelLiters !== null
      ? baselineFuelLiters - optimizedFuelLiters
      : null;
    const { error: routePlanUpdateError } = await supabase.from("route_plans").update({
      vehicle_id,
      driver_id,
      status: "assigned",
      fuel_efficiency_km_per_l: validFuelEfficiency,
      baseline_fuel_liters: baselineFuelLiters,
      optimized_fuel_liters: optimizedFuelLiters,
      fuel_saved_liters: fuelSavedLiters,
      vehicle_info: {
        ...(routePlan.vehicle_info || {}),
        id: assignedVehicle.id,
        plate: assignedVehicle.plate_number || assignedVehicle.id,
        vehicleType: assignedVehicle.vehicle_type || null,
        capacityKg: assignedVehicle.capacity_kg ?? null,
        fuelEfficiencyKmPerL: validFuelEfficiency,
        courierId: assignedVehicle.courier_id || null,
      },
      driver_info: {
        ...(routePlan.driver_info || {}),
        id: validation.driver.id,
        name: driver_name || validation.driver.full_name || null,
        courierId: validation.driver.courier_id || null,
      },
      optimization_result: {
        ...(routePlan.optimization_result || {}),
        vehicleId: assignedVehicle.id,
        driverId: validation.driver.id,
        fuelEfficiencyKmPerL: validFuelEfficiency,
        baselineFuelLiters,
        optimizedFuelLiters,
        fuelSavedLiters,
      },
      updated_at: assignedAt,
    }).eq("id", data.route_plan_id);
    if (routePlanUpdateError) {
      return NextResponse.json({
        error: "Booking was assigned, but the linked route plan could not be synchronized.",
        details: routePlanUpdateError.message,
        booking_id: data.id,
        route_plan_id: data.route_plan_id,
      }, { status: 500 });
    }
  }

  const syncedTripId = await syncAssignedTrip(supabase, data, { driverId: driver_id, driverName: driver_name, vehicleId: vehicle_id, vehiclePlate: assignedVehiclePlate });
  if (!syncedTripId) {
    return NextResponse.json({
      error: "Booking resources were assigned, but the shared trip record could not be created or updated.",
      booking_id: data.id,
    }, { status: 500 });
  }
  if (data.route_plan_id && syncedTripId) {
    const { error: tripLinkError } = await context.serviceClient
      .from("route_plans")
      .update({ trip_id: syncedTripId })
      .eq("id", data.route_plan_id);
    if (tripLinkError) {
      return NextResponse.json({
        error: "Booking assignment and trip were saved, but the route-plan trip link failed.",
        details: tripLinkError.message,
        booking_id: data.id,
        trip_id: syncedTripId,
        route_plan_id: data.route_plan_id,
      }, { status: 500 });
    }
  } else if (data.route_plan_id) {
    return NextResponse.json({
      error: "Booking assignment was saved, but its trip could not be synchronized to the route plan.",
      booking_id: data.id,
      route_plan_id: data.route_plan_id,
    }, { status: 500 });
  }
  let syncedTransportRequestIds: string[] = [];
  if (data.route_plan_id && syncedTripId) {
    try {
      const syncResult = await syncTransportationRequestsOnAssignment(context.serviceClient, {
        routePlanId: String(data.route_plan_id),
        bookingId: String(data.id),
        tripId: syncedTripId,
        driverId: driver_id,
        driverName: driver_name || validation.driver.full_name || null,
        vehicleId: vehicle_id,
        vehiclePlate: assignedVehiclePlate,
        actorName: String(context.profile?.full_name || context.user.email || "Dispatcher"),
        actorId: context.user.id,
      });
      syncedTransportRequestIds = syncResult.syncedIds;
      if (syncResult.warnings.length) {
        console.warn("Delivery request assignment sync warning:", syncResult.warnings.join(" "));
      }
    } catch (syncError) {
      console.warn("Unable to synchronize linked delivery requests on assignment:", syncError);
    }
  }
  const { error: notificationError } = await supabase.from("notifications").insert({
    user_id: driver_id,
    title: "New booking assignment",
    message: `Booking ${data.id} has been assigned to you: ${data.pickup_location || "pickup"} to ${data.dropoff_location || "destination"}.`,
    is_read: false,
  });
  if (notificationError) console.warn("Booking assignment saved but driver notification could not be sent:", notificationError.message);

  try {
    const cargoDescription = String(data.cargo_description || "");
    const cargoParcelIds = cargoDescription.match(/parcel_ids=([^;\s]+)/i)?.[1]?.split(",").map((id: string) => id.trim()).filter(Boolean) || [];
    const parcelsSupabase = createFtmOwnedParcelClient();
    if (parcelsSupabase) {
      const targetParcelIds = new Set<string>(cargoParcelIds);
      if (data.route_plan_id) {
        const { data: routedParcels } = await parcelsSupabase
          .from("parcels")
          .select("id")
          .eq("route_plan_id", String(data.route_plan_id));
        for (const rpParcel of routedParcels || []) {
          if (rpParcel?.id) targetParcelIds.add(String(rpParcel.id));
        }
      }
      const ids = Array.from(targetParcelIds);
      if (ids.length) {
        let parcelUpdate = await parcelsSupabase
          .from("parcels")
          .update({ status: "booked", booking_id: bookingId, trip_id: syncedTripId })
          .in("id", ids);
        if (parcelUpdate.error && /invalid input value|status.*constraint|check constraint/i.test(parcelUpdate.error.message)) {
          parcelUpdate = await parcelsSupabase
            .from("parcels")
            .update({ status: "picked_up", booking_id: bookingId, trip_id: syncedTripId })
            .in("id", ids);
        }
        if (parcelUpdate.error) console.warn("Unable to preserve booked parcel status during assignment:", parcelUpdate.error.message);
      }
    }
  } catch (error) {
    console.warn("Unable to synchronize parcel assignment status:", error);
  }

  return NextResponse.json({
    ...normalizeBooking(data),
    assignment,
    trip_id: syncedTripId,
    coverage_rules: {
      vehicle_category: validation.vehicleCategory,
      coverage_mode: validation.coverageRule.coverageMode,
      max_areas_per_day: validation.coverageRule.maxAreasPerDriverPerDay,
      route_barangays: validation.routeBarangays,
    },
    ...(syncedTransportRequestIds.length ? { synced_transport_request_ids: syncedTransportRequestIds } : {}),
  });
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "vrds", "view")) {
    return NextResponse.json({ error: "Permission denied: vrds.view" }, { status: 403 });
  }
  const couriers = await getAirshipCouriers(context.serviceClient).catch((error) => ({ error }));
  if ("error" in couriers) return NextResponse.json({ error: "Unable to verify booking ownership." }, { status: 500 });
  const courierIds = new Set(couriers.map((courier) => courier.id));
  const { data: booking, error: bookingError } = await context.serviceClient.from("bookings").select("id,courier_id,courier,route_plan_id").eq("id", id).maybeSingle();
  if (bookingError) return NextResponse.json({ error: `Unable to load booking: ${bookingError.message}` }, { status: 500 });
  if (!booking) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  let scopeRecord = booking;
  if (!belongsToAirshipCourier(scopeRecord, courierIds) && booking.route_plan_id) {
    const { data: routePlan, error: planError } = await context.serviceClient.from("route_plans").select("courier_id,courier").eq("id", booking.route_plan_id).maybeSingle();
    if (planError) return NextResponse.json({ error: `Unable to verify booking route ownership: ${planError.message}` }, { status: 500 });
    scopeRecord = { ...booking, courier_id: booking.courier_id || routePlan?.courier_id, courier: booking.courier || routePlan?.courier };
  }
  if (!belongsToAirshipCourier(scopeRecord, courierIds)) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  const { data, error } = await context.serviceClient
    .from("booking_assignment_history")
    .select("id,booking_id,previous_driver_id,previous_vehicle_id,driver_id,vehicle_id,action,reason,actor_id,created_at")
    .eq("booking_id", id)
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: `Unable to load assignment history: ${error.message}` }, { status: 500 });
  const userIds = [...new Set((data || []).flatMap((row) => [row.driver_id, row.previous_driver_id, row.actor_id].filter(Boolean).map(String)))];
  const vehicleIds = [...new Set((data || []).flatMap((row) => [row.vehicle_id, row.previous_vehicle_id].filter(Boolean).map(String)))];
  const { data: users, error: usersError } = userIds.length
    ? await context.serviceClient.from("users").select("id,full_name,email").in("id", userIds)
    : { data: [], error: null };
  if (usersError) return NextResponse.json({ error: `Unable to resolve assignment history names: ${usersError.message}` }, { status: 500 });
  const { data: vehicles, error: vehiclesError } = vehicleIds.length
    ? await context.serviceClient.from("vehicles").select("id,plate_number").in("id", vehicleIds)
    : { data: [], error: null };
  if (vehiclesError) return NextResponse.json({ error: `Unable to resolve assignment history vehicles: ${vehiclesError.message}` }, { status: 500 });
  const names = new Map((users || []).map((user) => [String(user.id), String(user.full_name || user.email || user.id)] as const));
  const plates = new Map((vehicles || []).map((vehicle) => [String(vehicle.id), String(vehicle.plate_number || vehicle.id)] as const));
  return NextResponse.json((data || []).map((row) => ({
    ...row,
    driver_name: row.driver_id ? names.get(String(row.driver_id)) || null : null,
    previous_driver_name: row.previous_driver_id ? names.get(String(row.previous_driver_id)) || null : null,
    vehicle_plate: row.vehicle_id ? plates.get(String(row.vehicle_id)) || null : null,
    previous_vehicle_plate: row.previous_vehicle_id ? plates.get(String(row.previous_vehicle_id)) || null : null,
    actor_name: row.actor_id ? names.get(String(row.actor_id)) || null : null,
  })));
}
