import { NextResponse } from "next/server";
import { hasPermission } from "../../lib/permissions";
import { authenticateFtmRequest } from "../../lib/server/ftmRequestAuth";
import { AIRSHIP_COURIER_NAME, belongsToAirshipCourier, getAirshipCouriers } from "../../lib/server/ftmCourier";
import { buildVehiclePayload, getNextVehicleId, normalizeVehicle } from "../../lib/server/ftmVehicles";
import { isOperationalTrip } from "../../lib/parcelTypes";
import { createFtmOwnedParcelClient } from "../../lib/server/ftmSupabase";
import { getActiveDesignatedVehicles } from "../../lib/server/ftmDesignatedVehicles";
import { classifyParcelCargoState, classifySupplyCargoState } from "../../lib/fvmCargoMonitoring";
import { determineWorkflowForVehicle } from "../../lib/transportationWorkflows";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "fvm", "view")) return NextResponse.json({ error: "Permission denied: fvm.view" }, { status: 403 });
  let airshipCouriers;
  try {
    airshipCouriers = await getAirshipCouriers(context.serviceClient);
  } catch (error) {
    return NextResponse.json({ error: "Unable to load Airship Express vehicles", details: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
  const courierIds = new Set<string>(airshipCouriers.map((courier) => courier.id));
  if (!courierIds.size) return NextResponse.json([]);
  let query = context.serviceClient.from("vehicles").select("*").order("created_at", { ascending: false });
  const plate = new URL(request.url).searchParams.get("plate_number")?.trim();
  if (plate) query = query.ilike("plate_number", plate);
  const data: Array<Record<string, unknown>> = [];
  let error: { message: string } | null = null;
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const result = await query.range(from, from + pageSize - 1);
    if (result.error) { error = result.error; break; }
    data.push(...(result.data || []));
    if ((result.data || []).length < pageSize) break;
  }
  if (error) {
    const forbidden = /permission denied|not authorized|rls|jwt/i.test(error.message);
    return NextResponse.json({ error: forbidden ? "Vehicle list is not available from Supabase yet" : "Unable to load vehicles", details: error.message }, { status: forbidden ? 403 : 500 });
  }
  const courierById = new Map(airshipCouriers.map((courier) => [courier.id, courier.name]));
  const vehicles: Array<Record<string, unknown>> = (data || [])
    .map((vehicle) => ({
      ...vehicle,
      courier: courierById.get(String(vehicle.courier_id || "")) || vehicle.courier || vehicle.courier_name || vehicle.courierName || null,
    }))
    .filter((vehicle) => belongsToAirshipCourier(vehicle, courierIds));
  if (new URL(request.url).searchParams.get("include_assignments") !== "true") {
    return NextResponse.json(vehicles.map(normalizeVehicle));
  }
  const vehicleIds = vehicles.map((vehicle) => String(vehicle.id || vehicle.vehicle_id || "")).filter(Boolean);
  const loadVehicleTrips = async () => {
    const rows: Array<Record<string, unknown>> = [];
    if (!vehicleIds.length) return { data: rows, error: null };
    const tripsQuery = context.serviceClient.from("trips").select("*").in("vehicle_id", vehicleIds).order("created_at", { ascending: false });
    for (let from = 0; ; from += 1000) {
      const result = await tripsQuery.range(from, from + 999);
      if (result.error) return { data: null, error: result.error };
      rows.push(...((result.data || []) as Array<Record<string, unknown>>));
      if ((result.data || []).length < 1000) break;
    }
    return { data: rows, error: null };
  };
  const todayManila = new Date(Date.now() + 8 * 60 * 60_000).toISOString().slice(0, 10);
  const [tripsResult, assignmentsResult, bookingAssignmentsResult, designatedVehicles, activeMaintResult, areaAssignResult] = await Promise.all([
    loadVehicleTrips(),
    vehicleIds.length
      ? context.serviceClient.from("driver_assignments").select("vehicle_id,driver_id").in("vehicle_id", vehicleIds).is("released_at", null)
      : Promise.resolve({ data: [], error: null }),
    vehicleIds.length
      ? context.serviceClient.from("booking_assignments").select("vehicle_id,driver_id,status,assigned_at").in("vehicle_id", vehicleIds).order("assigned_at", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    getActiveDesignatedVehicles(context.serviceClient).catch(() => ({
      links: [],
      byDriverId: new Map(),
      byVehicleId: new Map(),
    })),
    vehicleIds.length
      ? context.serviceClient.from("maintenance_history").select("*").in("vehicle_id", vehicleIds).eq("status", "in_progress")
      : Promise.resolve({ data: [], error: null }),
    context.serviceClient.from("ftm_motorcycle_area_assignments").select("*").eq("assignment_date", todayManila),
  ]);
  const activeMaintByVehicle = new Map<string, { id: string; maintenance_type: string; status: string; scheduled_at: string | null }>();
  if (!activeMaintResult.error) {
    for (const m of ((activeMaintResult.data || []) as Array<Record<string, unknown>>)) {
      const vid = String(m.vehicle_id || "").trim();
      if (vid && !activeMaintByVehicle.has(vid)) {
        activeMaintByVehicle.set(vid, {
          id: String(m.id || ""),
          maintenance_type: String(m.maintenance_type || "Maintenance"),
          status: String(m.status || "in_progress"),
          scheduled_at: m.scheduled_at ? String(m.scheduled_at) : null,
        });
      }
    }
  }
  const barangaysByDriverId = new Map<string, string[]>();
  if (!areaAssignResult.error) {
    for (const row of ((areaAssignResult.data || []) as Array<Record<string, unknown>>)) {
      const did = String(row.driver_id || "").trim();
      if (!did) continue;
      const found = new Set<string>(barangaysByDriverId.get(did) || []);
      for (const k of ["assigned_areas", "designated_barangays", "assigned_barangays", "barangays", "coverage_areas"]) {
        const arr = row[k];
        if (Array.isArray(arr)) {
          for (const item of arr) {
            if (typeof item === "string" && item.trim()) found.add(item.trim());
            else if (item && typeof item === "object") {
              const obj = item as Record<string, unknown>;
              const lbl = String(obj.barangay || obj.area || obj.name || obj.label || "").trim();
              if (lbl) found.add(lbl);
            }
          }
        }
      }
      for (const k of ["primary_barangay", "secondary_barangay"]) {
        const val = String(row[k] || "").trim();
        if (val) found.add(val);
      }
      if (found.size) barangaysByDriverId.set(did, [...found].slice(0, 2));
    }
  }
  const assignmentDriversByVehicle = new Map<string, Set<string>>();
  (assignmentsResult.data || []).forEach((assignment) => {
    if (!assignment.vehicle_id || !assignment.driver_id) return;
    const vehicleId = String(assignment.vehicle_id);
    const driverIds = assignmentDriversByVehicle.get(vehicleId) || new Set<string>();
    driverIds.add(String(assignment.driver_id));
    assignmentDriversByVehicle.set(vehicleId, driverIds);
  });
  const activeAssignmentStatuses = new Set(["assigned", "accepted", "in_progress"]);
  const canonicalDriverByVehicle = new Map<string, string>();
  (bookingAssignmentsResult.data || []).forEach((assignment) => {
    const vehicleId = assignment.vehicle_id == null ? "" : String(assignment.vehicle_id);
    const driverId = assignment.driver_id == null ? "" : String(assignment.driver_id);
    if (!vehicleId || !driverId || !activeAssignmentStatuses.has(String(assignment.status || "").toLowerCase()) || canonicalDriverByVehicle.has(vehicleId)) return;
    canonicalDriverByVehicle.set(vehicleId, driverId);
    const driverIds = assignmentDriversByVehicle.get(vehicleId) || new Set<string>();
    driverIds.add(driverId);
    assignmentDriversByVehicle.set(vehicleId, driverIds);
  });
  const activeTripByVehicle = new Map<string, Record<string, unknown>>();
  (tripsResult.data || []).forEach((trip) => {
    const vehicleId = String(trip.vehicle_id || "");
    if (vehicleId && !activeTripByVehicle.has(vehicleId) && isOperationalTrip({
      id: trip.id == null ? null : String(trip.id),
      status: trip.status == null ? null : String(trip.status),
    })) {
      activeTripByVehicle.set(vehicleId, trip);
    }
  });
  const routePlanIds = [...new Set([...activeTripByVehicle.values()].map((trip) => String(trip.route_plan_id || "")).filter(Boolean))];
  const { data: routePlans } = routePlanIds.length
    ? await context.serviceClient.from("route_plans").select("*").in("id", routePlanIds)
    : { data: [] };
  const routePlanById = new Map((routePlans || []).map((plan) => [String(plan.id), plan] as const));
  const routeNameByPlanId = new Map((routePlans || []).map((plan) => {
    const details = plan.route_details || plan.routeDetails || {};
    const routeName = details.route_name || details.routeName || details.name || plan.name || plan.route_name || plan.routeName || null;
    return [String(plan.id), routeName ? String(routeName) : ""];
  }));
  const activeBookingIds = [...new Set([...activeTripByVehicle.values()].map((trip) => String(trip.booking_id || "")).filter(Boolean))];
  const { data: bookings } = activeBookingIds.length
    ? await context.serviceClient.from("bookings").select("*").in("id", activeBookingIds)
    : { data: [] };
  const bookingById = new Map((bookings || []).map((booking) => [String(booking.id), booking] as const));
  const bookingRoutePlanIds = [...new Set((bookings || []).map((booking) => String(booking.route_plan_id || "")).filter((id) => id && !routePlanById.has(id)))];
  if (bookingRoutePlanIds.length) {
    const { data: bookingRoutePlans } = await context.serviceClient.from("route_plans").select("*").in("id", bookingRoutePlanIds);
    (bookingRoutePlans || []).forEach((plan) => {
      routePlanById.set(String(plan.id), plan);
      const details = (plan.route_details || plan.routeDetails || {}) as Record<string, unknown>;
      const label = details.route_name || details.routeName || details.name || plan.name || plan.route_name || plan.routeName || "";
      routeNameByPlanId.set(String(plan.id), String(label));
    });
  }
  const activeTripIds = [...new Set([...activeTripByVehicle.values()].map((trip) => String(trip.id || "")).filter(Boolean))];
  const { data: tripStops } = activeTripIds.length
    ? await context.serviceClient.from("trip_stops").select("trip_id,sequence,name,latitude,longitude,status").in("trip_id", activeTripIds).order("sequence", { ascending: true })
    : { data: [] };
  const tripStopsById = new Map<string, Array<Record<string, unknown>>>();
  (tripStops || []).forEach((stop) => {
    const key = String(stop.trip_id);
    tripStopsById.set(key, [...(tripStopsById.get(key) || []), stop]);
  });
  const getParcelIds = (trip: Record<string, unknown>, booking: Record<string, unknown> | undefined, routePlan: Record<string, unknown> | undefined) => {
    const cargoDescription = String(booking?.cargo_description || "");
    const encodedIds = cargoDescription.match(/parcel_ids=([^;\s]+)/i)?.[1]?.split(",").map((id) => id.trim()).filter(Boolean) || [];
    const bookingIds = Array.isArray(booking?.parcel_ids) ? booking.parcel_ids.map(String) : [];
    const details = (routePlan?.route_details || routePlan?.routeDetails || {}) as Record<string, unknown>;
    const routeIds = Array.isArray(details.included_parcel_ids) ? details.included_parcel_ids.map(String) : [];
    const tripIds = Array.isArray(trip.parcel_ids) ? trip.parcel_ids.map(String) : [];
    return [...new Set([...bookingIds, ...encodedIds, ...routeIds, ...tripIds].filter(Boolean))];
  };
  const parcelIdsByTrip = new Map<string, string[]>();
  for (const [vehicleId, trip] of activeTripByVehicle) {
    const booking = bookingById.get(String(trip.booking_id || ""));
    const routePlan = routePlanById.get(String(trip.route_plan_id || booking?.route_plan_id || ""));
    parcelIdsByTrip.set(vehicleId, getParcelIds(trip, booking, routePlan));
  }
  const allActiveParcelIds = [...new Set([...parcelIdsByTrip.values()].flat())];
  const parcelSummaryById = new Map<string, { type: string; weightKg: number | null; status: string }>();
  let parcelSummaryAvailable = false;
  const supplyByTripId = new Map<string, Array<{ status: string; weightKg: number | null }>>();
  if (activeTripIds.length) {
    try {
      const supplyRes = await context.serviceClient
        .from("trip_supply_items")
        .select("*")
        .in("trip_id", activeTripIds);
      if (!supplyRes.error) {
        for (const s of ((supplyRes.data || []) as Array<Record<string, unknown>>)) {
          const tid = String(s.trip_id || "");
          if (!tid) continue;
          const w = Number(s.weight_kg);
          supplyByTripId.set(tid, [...(supplyByTripId.get(tid) || []), {
            status: String(s.status || "pending"),
            weightKg: Number.isFinite(w) && w > 0 ? w : null,
          }]);
        }
      }
    } catch {
      // Optional table fallback
    }
  }
  if (allActiveParcelIds.length) {
    try {
      const parcelClient = createFtmOwnedParcelClient();
      if (parcelClient) {
        const { data: parcelRows, error: parcelError } = await parcelClient
          .from("parcels")
          .select("id,parcel_type,weight_kg,status")
          .in("id", allActiveParcelIds);
        if (!parcelError) {
          parcelSummaryAvailable = true;
          (parcelRows || []).forEach((parcel) => {
            const weight = Number(parcel.weight_kg);
            parcelSummaryById.set(String(parcel.id), {
              type: String(parcel.parcel_type || "Parcel"),
              weightKg: Number.isFinite(weight) && weight > 0 ? weight : null,
              status: String(parcel.status || "pending"),
            });
          });
        }
      }
    } catch (error) {
      console.warn("Vehicle details could not load the linked parcel summary:", error instanceof Error ? error.message : error);
    }
  }
  const driverIds = [...new Set([
    ...[...assignmentDriversByVehicle.values()].flatMap((ids) => [...ids]),
    ...[...activeTripByVehicle.values()].map((trip) => String(trip.driver_id || "")).filter(Boolean),
  ])];
  const { data: drivers } = driverIds.length
    ? await context.serviceClient.from("users").select("id,full_name").in("id", driverIds)
    : { data: [] };
  const driverNameById = new Map((drivers || []).map((driver) => [String(driver.id), String(driver.full_name || "")]));

  return NextResponse.json(vehicles.map((vehicle) => {
    const normalized = normalizeVehicle(vehicle);
    const vehicleId = String(normalized.id || normalized.vehicle_id || "");
    const activeTrip = activeTripByVehicle.get(vehicleId) || null;
    const booking = activeTrip ? bookingById.get(String(activeTrip.booking_id || "")) : null;
    const routePlanId = String(activeTrip?.route_plan_id || booking?.route_plan_id || "");
    const routePlan = activeTrip ? routePlanById.get(routePlanId) : null;
    const assignmentDriverIds = assignmentDriversByVehicle.get(vehicleId) || new Set<string>();
    const assignmentConflict = assignmentDriverIds.size > 1 && !activeTrip;
    const driverId = String(activeTrip?.driver_id || canonicalDriverByVehicle.get(vehicleId) || (assignmentDriverIds.size === 1 ? [...assignmentDriverIds][0] : "") || "") || null;
    const routeName = activeTrip
      ? routeNameByPlanId.get(routePlanId)
        || (routePlan ? `Route plan ${String(routePlan.id || routePlanId).slice(0, 8)}` : activeTrip.route_name || activeTrip.routeName || null)
      : null;
    const routeDetails = (routePlan?.route_details || routePlan?.routeDetails || {}) as Record<string, unknown>;
    const activeParcelIds = parcelIdsByTrip.get(vehicleId) || [];
    const parcelTypeCounts = new Map<string, number>();
    let parcelWeightKg = 0;
    let knownParcelWeights = 0;
    let loadedCount = 0;
    let deliveredCount = 0;
    let pendingCount = 0;
    let failedCount = 0;
    let returnedCount = 0;
    let activeCargoWeightSum = 0;
    let hasCargoWeight = false;
    const isTripStarted = Boolean(activeTrip && /picked_up|in_transit|out_for_delivery|in_progress|returning/.test(String(activeTrip.status || "").toLowerCase().replace(/[\s-]+/g, "_")));
    activeParcelIds.forEach((id) => {
      const summary = parcelSummaryById.get(id);
      if (!summary) return;
      parcelTypeCounts.set(summary.type, (parcelTypeCounts.get(summary.type) || 0) + 1);
      if (summary.weightKg != null) { parcelWeightKg += summary.weightKg; knownParcelWeights += 1; }
      const st = classifyParcelCargoState(summary.status, activeTrip?.status, isTripStarted, false);
      if (st === "loaded") loadedCount += 1;
      else if (st === "delivered") deliveredCount += 1;
      else if (st === "failed") failedCount += 1;
      else if (st === "returned") returnedCount += 1;
      else pendingCount += 1;
      if (summary.weightKg != null && (st === "loaded" || st === "pending")) {
        activeCargoWeightSum += summary.weightKg;
        hasCargoWeight = true;
      }
    });
    const tripSupplies = activeTrip ? (supplyByTripId.get(String(activeTrip.id)) || []) : [];
    tripSupplies.forEach((sup) => {
      const st = classifySupplyCargoState(sup.status, false);
      if (st === "loaded") loadedCount += 1;
      else if (st === "delivered") deliveredCount += 1;
      else if (st === "failed") failedCount += 1;
      else if (st === "returned") returnedCount += 1;
      else pendingCount += 1;
      if (sup.weightKg != null && (st === "loaded" || st === "pending")) {
        activeCargoWeightSum += sup.weightKg;
        hasCargoWeight = true;
      }
    });
    const capNum = Number(normalized.capacity_kg ?? normalized.capacity);
    const capacityKg = Number.isFinite(capNum) && capNum > 0 ? capNum : null;
    const tripLoadFallback = Number(activeTrip?.load_kg ?? booking?.cargo_weight ?? routeDetails.cargo_weight_kg);
    const recordedLoadKg = hasCargoWeight
      ? Math.round(activeCargoWeightSum * 100) / 100
      : Number.isFinite(tripLoadFallback) && tripLoadFallback > 0
        ? Math.round(tripLoadFallback * 100) / 100
        : null;
    const utilizationPct = capacityKg != null && recordedLoadKg != null
      ? Math.min(100, Math.round((recordedLoadKg / capacityKg) * 1000) / 10)
      : null;
    const activeMaintenance = activeMaintByVehicle.get(vehicleId) || null;
    const rawVehStatus = `${String(normalized.status || "")} ${String(normalized.availability || "")}`.toLowerCase();
    const isMotorcycle = determineWorkflowForVehicle(String(normalized.vehicle_type || normalized.type || "")) === "motorcycle_last_mile";
    let assignmentEligible = true;
    let assignmentBlockReason: string | null = null;
    if (activeMaintenance) {
      assignmentEligible = false;
      assignmentBlockReason = "Under active maintenance";
    } else if (/maintenance|service|repair|out[\s_-]?of[\s_-]?service/.test(rawVehStatus)) {
      assignmentEligible = false;
      assignmentBlockReason = "Vehicle under maintenance";
    } else if (/inactive|offline|retired|unavailable|decommission/.test(rawVehStatus)) {
      assignmentEligible = false;
      assignmentBlockReason = "Vehicle inactive or unavailable";
    } else if (activeTrip && !isMotorcycle) {
      assignmentEligible = false;
      assignmentBlockReason = "Currently on an active bulk trip";
    }
    const designatedDriverId = designatedVehicles.byVehicleId.get(vehicleId)?.driverId || null;
    const effectiveDriverId = driverId || designatedDriverId;
    const designatedBarangays = effectiveDriverId ? (barangaysByDriverId.get(effectiveDriverId) || []) : [];
    const manifest = routeDetails.supply_manifest ?? routeDetails.supplyManifest ?? booking?.supply_manifest ?? booking?.cargo_description ?? null;
    const purpose = String(routeDetails.transport_purpose || routeDetails.purpose || booking?.transport_purpose || "").toLowerCase();
    const stops = (activeTrip && tripStopsById.get(String(activeTrip.id))?.length
      ? tripStopsById.get(String(activeTrip.id))
      : Array.isArray(routeDetails.stops) && routeDetails.stops.length
        ? routeDetails.stops
        : Array.isArray(routePlan?.delivery_destinations) ? routePlan.delivery_destinations : []) || [];
    return {
      ...normalized,
      active_trip: activeTrip ? {
        ...activeTrip,
        route_name: routeName,
        transport_context: {
          type: purpose.includes("supply") ? "company_supply" : activeParcelIds.length || purpose.includes("parcel") ? "business_parcel" : "unclassified",
          booking_reference: booking?.id || activeTrip.booking_id || null,
          route_reference: routePlan?.id || activeTrip.route_plan_id || null,
          pickup_location: activeTrip.from_location || booking?.pickup_location || routePlan?.pickup_location || null,
          destination: activeTrip.to_location || booking?.dropoff_location || null,
          stops,
          progress: activeTrip.progress == null ? null : Number(activeTrip.progress),
          estimated_arrival: activeTrip.estimated_arrival || activeTrip.eta_at || routePlan?.expected_arrival || routePlan?.planned_delivery_date || null,
          actual_arrival: activeTrip.actual_arrival || activeTrip.completed_at || null,
          status: activeTrip.status || null,
          cargo_weight_kg: activeTrip.load_kg ?? booking?.cargo_weight ?? routeDetails.cargo_weight_kg ?? null,
          parcel_count: activeParcelIds.length,
          parcel_type_counts: [...parcelTypeCounts].map(([type, count]) => ({ type, count })),
          parcel_weight_kg: knownParcelWeights === activeParcelIds.length && activeParcelIds.length > 0 ? parcelWeightKg : null,
          parcel_summary_available: parcelSummaryAvailable,
          supply_category: routeDetails.supply_category || routeDetails.supplyCategory || null,
          supply_manifest: manifest,
          supply_units: routeDetails.supply_units || routeDetails.supplyUnits || null,
          transport_purpose: purpose || null,
        },
      } : null,
      driver_id: driverId,
      driver: (driverId && driverNameById.get(driverId)) || activeTrip?.driver_name || null,
      designated_driver_id: designatedDriverId,
      designated_driver_name: designatedVehicles.byVehicleId.get(vehicleId)?.driverName || null,
      designated_barangays: designatedBarangays,
      active_maintenance: activeMaintenance,
      cargo_workload: {
        assigned_count: loadedCount + pendingCount + deliveredCount + failedCount + returnedCount,
        loaded_count: loadedCount,
        delivered_count: deliveredCount,
        remaining_count: loadedCount + pendingCount,
        failed_count: failedCount,
        returned_count: returnedCount,
        recorded_load_kg: recordedLoadKg,
        utilization_pct: utilizationPct,
      },
      assignment_eligible: assignmentEligible,
      assignment_block_reason: assignmentBlockReason,
      assignment_conflict: assignmentConflict,
      trip_data_available: !tripsResult.error,
      assignment_data_available: !bookingAssignmentsResult.error || !assignmentsResult.error,
    };
  }));
}

export async function POST(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "fvm", "create")) return NextResponse.json({ error: "Permission denied: fvm.create" }, { status: 403 });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }
  let airshipCourier;
  try { airshipCourier = (await getAirshipCouriers(context.serviceClient))[0]; } catch (error) {
    return NextResponse.json({ error: "Unable to resolve Airship Express courier", details: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
  if (!airshipCourier) return NextResponse.json({ error: "Register an active Airship Express courier before creating vehicles." }, { status: 409 });
  if (body.courier_id && String(body.courier_id) !== airshipCourier.id) {
    return NextResponse.json({ error: "Vehicles can only be registered for Airship Express." }, { status: 400 });
  }
  const payload = buildVehiclePayload(body);
  const courierId = airshipCourier.id;
  payload.courier_id = airshipCourier.id;
  payload.courier = AIRSHIP_COURIER_NAME;
  const requestedStatus = String(body.status || "Available").trim();
  if (!["Available", "Under Maintenance", "Inactive"].includes(requestedStatus)) {
    return NextResponse.json({ error: "Choose Available, Under Maintenance, or Inactive as the initial vehicle status." }, { status: 400 });
  }
  payload.status = requestedStatus;
  payload.availability = requestedStatus === "Available" ? "available" : requestedStatus === "Inactive" ? "inactive" : "maintenance";
  payload.assignment_status = payload.courier_id ? "pending" : null;
  if (typeof payload.id !== "string" || typeof payload.plate_number !== "string" || typeof payload.vehicle_type !== "string") {
    return NextResponse.json({ error: "id, plate_number, and vehicle_type are required" }, { status: 400 });
  }

  const supabase = context.serviceClient;
  const { data: duplicate } = await supabase.from("vehicles").select("id").ilike("plate_number", payload.plate_number).limit(1);
  if (duplicate?.length) return NextResponse.json({ error: "This plate number is already registered." }, { status: 409 });

  const insert = async (vehicle: Record<string, unknown>) => supabase.from("vehicles").insert(vehicle).select("*").single();
  let { data, error } = await insert(payload);
  if (error && /assignment_status|schema cache|column .* does not exist/i.test(error.message)) {
    const legacy = { ...payload };
    delete legacy.assignment_status;
    ({ data, error } = await insert(legacy));
  }
  if (error?.code === "23505" && /vehicles_pkey|duplicate key/i.test(error.message)) {
    try {
      payload.id = await getNextVehicleId(supabase, courierId);
      ({ data, error } = await insert(payload));
      if (error && /assignment_status|schema cache|column .* does not exist/i.test(error.message)) {
        const legacy = { ...payload };
        delete legacy.assignment_status;
        ({ data, error } = await insert(legacy));
      }
    } catch (retryError) {
      return NextResponse.json({ error: `Unable to create vehicle: ${retryError instanceof Error ? retryError.message : String(retryError)}` }, { status: 500 });
    }
  }
  if (error) {
    const forbidden = /permission denied|not authorized|rls|jwt/i.test(error.message);
    return NextResponse.json({ error: forbidden ? "Vehicle could not be created in Supabase" : `Unable to create vehicle: ${error.message}` }, { status: forbidden ? 403 : 500 });
  }
  if (payload.courier_id) {
    const { error: notificationError } = await supabase.from("notifications").insert({
      user_id: payload.courier_id,
      title: "Vehicle assignment request",
      message: `You have been assigned vehicle ${data.plate_number || data.id}. Accept or reject it in the driver app.`,
      is_read: false,
    });
    if (notificationError) console.warn("Vehicle created but assignment notification could not be sent:", notificationError.message);
  }
  return NextResponse.json(normalizeVehicle(data), { status: 201 });
}

export async function PATCH(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "fvm", "update")) {
    return NextResponse.json({ error: "Permission denied: fvm.update" }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }
  const id = String(body.id || "").trim();
  if (!id) return NextResponse.json({ error: "A vehicle id is required." }, { status: 400 });

  const supabase = context.serviceClient;
  let courierIds: Set<string>;
  try { courierIds = new Set((await getAirshipCouriers(supabase)).map((courier) => courier.id)); } catch (error) {
    return NextResponse.json({ error: "Unable to verify Airship Express vehicle scope", details: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
  const { data: existing, error: lookupError } = await supabase.from("vehicles").select("id,courier_id").eq("id", id).maybeSingle();
  if (lookupError) return NextResponse.json({ error: `Unable to load vehicle: ${lookupError.message}` }, { status: 500 });
  if (!existing) return NextResponse.json({ error: "Vehicle not found." }, { status: 404 });
  if (!belongsToAirshipCourier(existing, courierIds)) return NextResponse.json({ error: "Vehicle not found." }, { status: 404 });

  const updates: Record<string, unknown> = {};
  const fields: Array<[string, string]> = [
    ["plate_number", "plate_number"], ["vehicle_type", "vehicle_type"], ["manufacturer", "manufacturer"],
    ["model", "model"], ["year", "year"], ["capacity_kg", "capacity_kg"], ["fuel_type", "fuel_type"],
    ["mileage", "mileage"], ["registration_expiry", "registration_expiry"], ["insurance_expiry", "insurance_expiry"],
    ["acquisition_date", "acquisition_date"], ["or_cr_number", "or_cr_number"],
    ["insurance_provider", "insurance_provider"], ["insurance_policy_number", "insurance_policy_number"],
    ["vin_number", "vin_number"], ["engine_number", "engine_number"], ["last_service", "last_service"],
    ["maintenance_interval_days", "maintenance_interval_days"], ["maintenance_interval_km", "maintenance_interval_km"],
    ["maintenance_due_soon_km", "maintenance_due_soon_km"], ["maintenance_recurring_fault_limit", "maintenance_recurring_fault_limit"], ["maintenance_base_date", "maintenance_base_date"],
    ["maintenance_base_odometer", "maintenance_base_odometer"],
  ];
  fields.forEach(([input, column]) => {
    if (body[input] !== undefined) updates[column] = body[input] === "" ? null : body[input];
  });

  if (updates.plate_number != null) {
    const plate = String(updates.plate_number).trim().toUpperCase();
    if (plate.length < 3 || plate.length > 20) return NextResponse.json({ error: "Enter a valid plate number." }, { status: 400 });
    const { data: duplicate, error: duplicateError } = await supabase.from("vehicles").select("id").ilike("plate_number", plate).neq("id", id).limit(1);
    if (duplicateError) return NextResponse.json({ error: `Unable to validate plate number: ${duplicateError.message}` }, { status: 500 });
    if (duplicate?.length) return NextResponse.json({ error: "This plate number is already registered." }, { status: 409 });
    updates.plate_number = plate;
  }

  if (updates.year != null && (!Number.isInteger(Number(updates.year)) || Number(updates.year) < 1900 || Number(updates.year) > new Date().getFullYear() + 1)) {
    return NextResponse.json({ error: "Enter a valid vehicle year." }, { status: 400 });
  }
  for (const field of ["capacity_kg", "mileage"] as const) {
    if (updates[field] != null && (!Number.isFinite(Number(updates[field])) || Number(updates[field]) < 0 || (field === "capacity_kg" && Number(updates[field]) === 0))) {
      return NextResponse.json({ error: `${field === "capacity_kg" ? "Capacity" : "Mileage"} must be a valid non-negative number.` }, { status: 400 });
    }
  }
  for (const field of ["maintenance_interval_days", "maintenance_interval_km", "maintenance_due_soon_km", "maintenance_recurring_fault_limit", "maintenance_base_odometer"] as const) {
    if (updates[field] != null && (!Number.isFinite(Number(updates[field])) || Number(updates[field]) < 0 || (["maintenance_interval_days", "maintenance_interval_km"].includes(field) && Number(updates[field]) === 0))) {
      return NextResponse.json({ error: `${field.replaceAll("_", " ")} must be a valid positive or non-negative number.` }, { status: 400 });
    }
  }
  if (updates.maintenance_interval_days != null && !Number.isInteger(Number(updates.maintenance_interval_days))) {
    return NextResponse.json({ error: "Maintenance interval days must be a whole number." }, { status: 400 });
  }
  if (updates.maintenance_recurring_fault_limit != null && (!Number.isInteger(Number(updates.maintenance_recurring_fault_limit)) || Number(updates.maintenance_recurring_fault_limit) < 2)) {
    return NextResponse.json({ error: "Recurring fault escalation must be a whole-number threshold of at least 2 reports." }, { status: 400 });
  }
  if (updates.maintenance_base_date != null && !Number.isFinite(Date.parse(String(updates.maintenance_base_date)))) {
    return NextResponse.json({ error: "Enter a valid maintenance baseline date." }, { status: 400 });
  }

  if (body.status !== undefined) {
    const requested = String(body.status).trim().toLowerCase().replace(/[_-]+/g, " ");
    const statuses: Record<string, { status: string; availability: string }> = {
      available: { status: "Available", availability: "available" },
      "under maintenance": { status: "Under Maintenance", availability: "under maintenance" },
      inactive: { status: "Inactive", availability: "inactive" },
    };
    const nextStatus = statuses[requested];
    if (!nextStatus) return NextResponse.json({ error: "Vehicle status must be Available, Under Maintenance, or Inactive. On Trip is set by trip assignments." }, { status: 400 });
    const { data: linkedTrips, error: tripsError } = await supabase.from("trips").select("id,status").eq("vehicle_id", id);
    if (tripsError) return NextResponse.json({ error: `Unable to validate vehicle assignment status: ${tripsError.message}` }, { status: 500 });
    const hasActiveTrip = (linkedTrips || []).some((trip) => {
      const status = String(trip.status || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
      return /assign|accepted|pickup|scheduled|dispatch|transit|deliver|enroute|active|moving|progress|delay|late/.test(status)
        && !/complete|delivered|arrived|cancel|reject|fail/.test(status);
    });
    if (hasActiveTrip) return NextResponse.json({ error: "Vehicle status cannot be changed while it is linked to an active trip." }, { status: 409 });
    if (nextStatus.availability === "available") {
      const { data: activeMaintenance, error: maintenanceError } = await supabase.from("maintenance_history").select("id,status").eq("vehicle_id", id).eq("status", "in_progress").limit(1);
      if (maintenanceError && !/could not find the table|schema cache|relation .* does not exist/i.test(maintenanceError.message)) {
        return NextResponse.json({ error: `Unable to validate maintenance status: ${maintenanceError.message}` }, { status: 500 });
      }
      if (activeMaintenance?.length) return NextResponse.json({ error: "Vehicle cannot be marked available while maintenance is in progress." }, { status: 409 });
    }
    updates.status = nextStatus.status;
    updates.availability = nextStatus.availability;
  }

  if (!Object.keys(updates).length) return NextResponse.json({ error: "No vehicle fields were provided." }, { status: 400 });
  updates.updated_at = new Date().toISOString();
  let result = await supabase.from("vehicles").update(updates).eq("id", id).select("*").maybeSingle();
  if (result.error && /column .* does not exist|schema cache/i.test(result.error.message) && updates.updated_at) {
    const legacy = { ...updates };
    delete legacy.updated_at;
    result = await supabase.from("vehicles").update(legacy).eq("id", id).select("*").maybeSingle();
  }
  if (result.error) return NextResponse.json({ error: `Unable to update vehicle: ${result.error.message}` }, { status: 500 });
  if (!result.data) return NextResponse.json({ error: "Vehicle not found." }, { status: 404 });
  return NextResponse.json(normalizeVehicle(result.data));
}
