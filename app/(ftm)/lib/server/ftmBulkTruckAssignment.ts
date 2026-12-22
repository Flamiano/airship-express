import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { classifyVehicleCategory } from "../driverIncentives";
import { solveHeuristic } from "../heuristicSolver";
import { MOTORCYCLE_HUB_FALLBACK } from "../motorcycleOperations";
import type { OptimizeRequest, OptimizeStop } from "../optimize";
import {
  planBulkTruckAssignments,
  WORKFLOW_STEPS,
  type BulkTransportRequestCandidate,
  type BulkTruckDriverCandidate,
  type UnassignedBulkDecision,
} from "../transportationWorkflows";
import { AIRSHIP_COURIER_NAME, getAirshipCouriers } from "./ftmCourier";
import { getActiveDesignatedVehicles } from "./ftmDesignatedVehicles";
import { todayManilaDateKey } from "./ftmDriverIncentives";
import {
  listIncomingTransportationRequests,
  syncTransportationRequestsOnAssignment,
} from "./ftmIncomingTransport";
import { fetchOsrmCostMatrix, fetchOsrmRouteGeometry } from "./ftmOsrmClient";
import { runFtmPythonOptimizer } from "./ftmPythonOptimizer";
import {
  createRoutePlanIdempotencyKey,
  prepareRoutePlanPayload,
  upsertRoutePlan,
} from "./ftmRoutePlans";
import { createFtmOwnedParcelClient } from "./ftmSupabase";

const DEFAULT_TRUCK_FUEL_EFFICIENCY = 8;

function isUnavailableVehicle(vehicle: Record<string, unknown>): boolean {
  const tokens = [vehicle.status, vehicle.availability, vehicle.assignment_status]
    .filter((v) => v != null)
    .map((v) => String(v).trim().toLowerCase().replace(/[^a-z0-9]+/g, ""));
  return tokens.some((s) =>
    ["maintenance", "undermaintenance", "underrepair", "outofservice", "unavailable", "inactive", "breakdown"].includes(s)
  );
}

function isActiveTripRow(trip: Record<string, unknown>): boolean {
  const raw = String(trip.status || "").trim().toLowerCase();
  if (/deliver|complete|cancel|return|fail|closed/.test(raw)) return false;
  return /assigned|accepted|pickup|scheduled|dispatch|transit|en route|delivering|active|moving|delayed/.test(raw);
}

function isValidCoord(lat: unknown, lng: unknown): boolean {
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    !(nLat === 0 && nLng === 0) &&
    Math.abs(nLat) <= 90 &&
    Math.abs(nLng) <= 180
  );
}

function toManilaDateKey(isoValue: unknown): string | null {
  if (!isoValue) return null;
  const raw = String(isoValue);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const ms = new Date(raw).getTime();
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + 8 * 60 * 60_000).toISOString().slice(0, 10);
}

async function loadBulkContext(supabase: SupabaseClient) {
  const parcelDb = createFtmOwnedParcelClient() || supabase;
  const todayKey = todayManilaDateKey();

  const [
    requests,
    driversRes,
    vehiclesRes,
    tripsRes,
    parcelsRes,
    designated,
    couriers,
  ] = await Promise.all([
    listIncomingTransportationRequests(supabase).catch(() => []),
    supabase.from("users").select("id, full_name, email, role, is_active, courier_id").eq("role", "driver"),
    supabase.from("vehicles").select("*"),
    supabase.from("trips").select("*"),
    parcelDb
      .from("parcels")
      .select("*")
      .ilike("id", "FRT-%")
      .gt("weight_kg", 25)
      .order("created_at", { ascending: false })
      .limit(200),
    getActiveDesignatedVehicles(supabase).catch(() => ({
      links: [],
      byDriverId: new Map(),
      byVehicleId: new Map(),
    })),
    getAirshipCouriers(supabase).catch(() => []),
  ]);

  const courierIds = new Set(couriers.map((c) => c.id));
  const defaultCourierId = couriers[0]?.id || null;

  const vehiclesById = new Map<string, Record<string, unknown>>();
  for (const v of vehiclesRes.data || []) {
    vehiclesById.set(String(v.id), v as Record<string, unknown>);
  }

  const activeTripByDriver = new Map<string, Record<string, unknown>>();
  const activeTripByVehicle = new Map<string, Record<string, unknown>>();
  const todayCompletedTrips = new Map<string, number>();
  const todayAssignedTrips = new Map<string, number>();

  for (const t of tripsRes.data || []) {
    const trip = t as Record<string, unknown>;
    const dId = trip.driver_id ? String(trip.driver_id) : "";
    const status = String(trip.status || "").toLowerCase();
    const dateKey = toManilaDateKey(trip.completed_at ?? trip.updated_at ?? trip.created_at);
    if (dId && dateKey === todayKey) {
      if (/completed|delivered/.test(status)) {
        todayCompletedTrips.set(dId, (todayCompletedTrips.get(dId) || 0) + 1);
      } else if (isActiveTripRow(trip)) {
        todayAssignedTrips.set(dId, (todayAssignedTrips.get(dId) || 0) + 1);
      }
    }
    if (!isActiveTripRow(trip)) continue;
    if (dId) activeTripByDriver.set(dId, trip);
    if (trip.vehicle_id) activeTripByVehicle.set(String(trip.vehicle_id), trip);
  }

  const truckDrivers: BulkTruckDriverCandidate[] = [];
  for (const raw of driversRes.data || []) {
    const d = raw as Record<string, unknown>;
    const driverId = String(d.id);
    if (courierIds.size > 0 && d.courier_id && !courierIds.has(String(d.courier_id))) continue;

    const dv = designated.byDriverId.get(driverId);
    const vehicleRow = dv ? vehiclesById.get(dv.vehicleId) : null;
    if (!vehicleRow) continue;

    const category = classifyVehicleCategory(String(vehicleRow.vehicle_type || ""));
    if (category === "motorcycle") continue;

    const vActiveTrip = activeTripByVehicle.get(String(vehicleRow.id));
    const dActiveTrip = activeTripByDriver.get(driverId);
    const activeTrip = dActiveTrip || vActiveTrip || null;

    truckDrivers.push({
      driverId,
      driverName: String(d.full_name || d.email || driverId),
      courierId: d.courier_id ? String(d.courier_id) : defaultCourierId,
      isActive: d.is_active !== false,
      hasActiveTrip: Boolean(activeTrip),
      activeTripId: activeTrip ? String(activeTrip.id) : null,
      designatedVehicle: {
        id: String(vehicleRow.id),
        plateNumber: String(vehicleRow.plate_number || vehicleRow.id),
        vehicleType: String(vehicleRow.vehicle_type || "Truck"),
        vehicleCategory: category,
        capacityKg: Number(vehicleRow.capacity_kg || 1000),
        fuelEfficiencyKmPerL:
          Number.isFinite(Number(vehicleRow.fuel_efficiency)) && Number(vehicleRow.fuel_efficiency) > 0
            ? Number(vehicleRow.fuel_efficiency)
            : DEFAULT_TRUCK_FUEL_EFFICIENCY,
        isAvailable: !isUnavailableVehicle(vehicleRow) && !vActiveTrip,
      },
      todayCompletedTrips: todayCompletedTrips.get(driverId) || 0,
      todayAssignedTrips: todayAssignedTrips.get(driverId) || 0,
    });
  }

  const candidates: BulkTransportRequestCandidate[] = [];
  for (const req of requests) {
    if (req.status !== "approved" || req.trip_id) continue;
    const totalQty = (req.items || []).reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
    const rawPickupLat = (req as unknown as Record<string, unknown>).pickup_latitude;
    const rawPickupLng = (req as unknown as Record<string, unknown>).pickup_longitude;
    const rawDelLat = (req as unknown as Record<string, unknown>).delivery_latitude ?? (req as unknown as Record<string, unknown>).dropoff_latitude;
    const rawDelLng = (req as unknown as Record<string, unknown>).delivery_longitude ?? (req as unknown as Record<string, unknown>).dropoff_longitude;

    candidates.push({
      id: req.id,
      reference: req.request_reference,
      sourceType: "transport_request",
      pickupLocation: req.pickup_location_name || req.pickup_complete_address || "Warehouse",
      pickupLat: isValidCoord(rawPickupLat, rawPickupLng) ? Number(rawPickupLat) : MOTORCYCLE_HUB_FALLBACK.lat,
      pickupLng: isValidCoord(rawPickupLat, rawPickupLng) ? Number(rawPickupLng) : MOTORCYCLE_HUB_FALLBACK.lng,
      deliveryLocation: req.destination_branch || req.delivery_complete_address || "Destination",
      deliveryLat: isValidCoord(rawDelLat, rawDelLng) ? Number(rawDelLat) : null,
      deliveryLng: isValidCoord(rawDelLat, rawDelLng) ? Number(rawDelLng) : null,
      totalWeightKg: Number(req.estimated_total_weight_kg || 0),
      totalQuantity: totalQty,
      preferredVehicleType: req.preferred_vehicle_type || null,
      priority: req.request_priority || "Normal",
      requestedDeliveryDate: req.requested_delivery_date || null,
      createdAt: req.created_at || null,
      tripId: req.trip_id || null,
      routePlanId: req.route_plan_id || null,
      driverId: req.assigned_driver_id || null,
      supplySummary: (req.items || []).map((i) => `${i.item_name} x${i.quantity}`).join(", "),
    });
  }

  // Also include oversized Freight parcels (>25 kg) that are unassigned and ready
  for (const raw of parcelsRes.data || []) {
    const p = raw as Record<string, unknown>;
    const status = String(p.status || "").toLowerCase();
    if (!["picked_up", "pending", "ready", "ready_for_delivery"].includes(status)) continue;
    if (p.trip_id || p.route_plan_id || p.booking_id || p.driver_id) continue;
    candidates.push({
      id: String(p.id),
      reference: String(p.tracking_number || p.id),
      sourceType: "oversized_parcel",
      pickupLocation: String(p.pickup_address || "Airship Express Hub - Binondo, Manila"),
      pickupLat: MOTORCYCLE_HUB_FALLBACK.lat,
      pickupLng: MOTORCYCLE_HUB_FALLBACK.lng,
      deliveryLocation: String(p.destination_address || p.dropoff_address || p.destination || "Destination"),
      deliveryLat: isValidCoord(p.dest_lat, p.dest_lng) ? Number(p.dest_lat) : null,
      deliveryLng: isValidCoord(p.dest_lat, p.dest_lng) ? Number(p.dest_lng) : null,
      totalWeightKg: Number(p.weight_kg || 0),
      totalQuantity: 1,
      priority: String(p.priority || "Normal"),
      createdAt: p.created_at ? String(p.created_at) : null,
      parcelIds: [String(p.id)],
    });
  }

  return { parcelDb, defaultCourierId, truckDrivers, candidates };
}

export async function getBulkTruckAssignmentSnapshot(supabase: SupabaseClient) {
  const ctx = await loadBulkContext(supabase);
  const dryRun = planBulkTruckAssignments(ctx.candidates, ctx.truckDrivers);

  return {
    workflowMode: "truck_bulk_transport" as const,
    workflowSteps: WORKFLOW_STEPS.truck_bulk_transport,
    readyRequests: ctx.candidates,
    truckDrivers: ctx.truckDrivers,
    previewPlans: dryRun.plans,
    unassignedQueue: dryRun.unassigned,
    summary: {
      readyRequestCount: ctx.candidates.length,
      transportRequestCount: ctx.candidates.filter((c) => c.sourceType === "transport_request").length,
      oversizedParcelCount: ctx.candidates.filter((c) => c.sourceType === "oversized_parcel").length,
      activeTruckDrivers: ctx.truckDrivers.length,
      availableTruckDrivers: ctx.truckDrivers.filter((d) => !d.hasActiveTrip && d.designatedVehicle?.isAvailable).length,
      unassignedCount: dryRun.unassigned.length,
    },
  };
}

export async function runAutomaticBulkTruckAssignment(
  supabase: SupabaseClient,
  options: {
    requestIds?: string[];
    actorId?: string | null;
    actorName?: string | null;
  } = {}
) {
  const ctx = await loadBulkContext(supabase);
  const filterSet = options.requestIds?.length ? new Set(options.requestIds.map(String)) : null;
  const targetCandidates = filterSet
    ? ctx.candidates.filter((c) => filterSet.has(c.id))
    : ctx.candidates;

  const planResult = planBulkTruckAssignments(targetCandidates, ctx.truckDrivers);
  const assignedBatches: Array<{
    driverId: string;
    driverName: string;
    vehiclePlate: string;
    vehicleType: string;
    requestReferences: string[];
    totalWeightKg: number;
    totalQuantity: number;
    utilizationPct: number;
    routePlanId: string;
    bookingId: string;
    tripId: string;
    solverEngine: "or-tools" | "heuristic-fallback";
    optimizedDistanceKm: number;
  }> = [];
  const errors: string[] = [];
  const unassigned: UnassignedBulkDecision[] = [...planResult.unassigned];

  for (const plan of planResult.plans) {
    const driver = ctx.truckDrivers.find((d) => d.driverId === plan.driverId);
    const vehicle = driver?.designatedVehicle;
    const courierId = driver?.courierId || ctx.defaultCourierId;
    if (!driver || !vehicle || !courierId) {
      errors.push(`${plan.driverName}: Missing courier or designated vehicle.`);
      continue;
    }

    try {
      const origin = {
        lat: plan.requests[0]?.pickupLat ?? MOTORCYCLE_HUB_FALLBACK.lat,
        lng: plan.requests[0]?.pickupLng ?? MOTORCYCLE_HUB_FALLBACK.lng,
      };
      const stopCandidates = plan.requests.map((r) => ({
        req: r,
        lat: r.deliveryLat ?? MOTORCYCLE_HUB_FALLBACK.lat,
        lng: r.deliveryLng ?? MOTORCYCLE_HUB_FALLBACK.lng,
      }));
      const stopPoints = stopCandidates.map((s) => ({ lat: s.lat, lng: s.lng }));
      const osrmMatrix = stopPoints.length > 0 ? await fetchOsrmCostMatrix(origin, origin, stopPoints) : null;

      let orderedIds = plan.requests.map((r) => r.id);
      let engine: "or-tools" | "heuristic-fallback" = "or-tools";
      let optimizedDistanceKm = 0;
      let optimizedDurationMin = 0;

      if (stopCandidates.length > 1) {
        const optStops: OptimizeStop[] = stopCandidates.map((s) => ({
          id: s.req.id,
          lat: s.lat,
          lng: s.lng,
          name: s.req.deliveryLocation,
          label: s.req.reference,
          kind: "delivery",
          weightKg: s.req.totalWeightKg,
          serviceTimeMinutes: 15,
        }));
        const payload: OptimizeRequest = {
          origin,
          originLabel: plan.requests[0]?.pickupLocation || "Warehouse",
          destination: origin,
          stops: optStops,
          vehicleCount: 1,
          vehicleCapacityKg: vehicle.capacityKg,
          fuelEfficiencyKmPerL: vehicle.fuelEfficiencyKmPerL ?? DEFAULT_TRUCK_FUEL_EFFICIENCY,
          optimizationMode: "fuel",
          ...(osrmMatrix
            ? { distanceMatrix: osrmMatrix.distanceMatrix, durationMatrix: osrmMatrix.durationMatrix }
            : {}),
        };
        try {
          const solved = await runFtmPythonOptimizer(payload);
          orderedIds = solved.orderedStopIds;
          optimizedDistanceKm = Number((solved.distanceMi * 1.609344).toFixed(2));
          optimizedDurationMin = Number(solved.etaMinutes.toFixed(1));
          engine = "or-tools";
        } catch {
          const fb = solveHeuristic(origin, origin, optStops, {
            vehicleCount: 1,
            vehicleCapacityKg: vehicle.capacityKg,
            ...(osrmMatrix
              ? { distanceMatrix: osrmMatrix.distanceMatrix, durationMatrix: osrmMatrix.durationMatrix }
              : {}),
          });
          orderedIds = fb.orderedStopIds;
          optimizedDistanceKm = Number((fb.distanceMi * 1.609344).toFixed(2));
          optimizedDurationMin = Number(fb.etaMinutes.toFixed(1));
          engine = "heuristic-fallback";
        }
      } else if (osrmMatrix) {
        optimizedDistanceKm = Number(
          (((osrmMatrix.distanceMatrix[0]?.[1] ?? 0) + (osrmMatrix.distanceMatrix[1]?.[2] ?? 0)) * 1.609344).toFixed(2)
        );
        optimizedDurationMin = Number(
          ((osrmMatrix.durationMatrix[0]?.[1] ?? 0) + (osrmMatrix.durationMatrix[1]?.[2] ?? 0)).toFixed(1)
        );
      }

      const reqById = new Map(plan.requests.map((r) => [r.id, r]));
      const orderedReqs = orderedIds
        .map((id) => reqById.get(id))
        .filter((r): r is BulkTransportRequestCandidate => Boolean(r));
      const stops = orderedReqs.map((r, idx) => ({
        id: r.id,
        sequence: idx + 1,
        name: r.deliveryLocation,
        address: r.deliveryLocation,
        lat: r.deliveryLat ?? MOTORCYCLE_HUB_FALLBACK.lat,
        lng: r.deliveryLng ?? MOTORCYCLE_HUB_FALLBACK.lng,
        reference: r.reference,
        weightKg: r.totalWeightKg,
        quantity: r.totalQuantity,
      }));
      const geometry = await fetchOsrmRouteGeometry(
        origin,
        origin,
        stops.map((s) => ({ lat: s.lat, lng: s.lng }))
      ).catch(() => null);

      const finalStop = stops[stops.length - 1]!;
      const idempotencyKey = createRoutePlanIdempotencyKey(
        AIRSHIP_COURIER_NAME,
        stops,
        [...orderedIds, `bulk-${Date.now().toString(36)}`]
      );
      const transportReqIds = orderedReqs
        .filter((r) => r.sourceType === "transport_request")
        .map((r) => r.id);
      const oversizedParcelIds = orderedReqs
        .filter((r) => r.sourceType === "oversized_parcel")
        .flatMap((r) => r.parcelIds || [r.id]);

      const routePayload = prepareRoutePlanPayload(
        {
          name: `Bulk Transport: ${plan.driverName} (${vehicle.plateNumber})`,
          route_type: "Company Supply",
          vehicle_type: vehicle.vehicleType,
          courier: AIRSHIP_COURIER_NAME,
          courier_id: courierId,
          pickup_location: plan.requests[0]?.pickupLocation || "Warehouse",
          pickup_latitude: origin.lat,
          pickup_longitude: origin.lng,
          vehicle_id: vehicle.id,
          driver_id: driver.driverId,
          status: "assigned",
          created_by: options.actorId ?? null,
          route_details: {
            workflow_mode: "truck_bulk_transport",
            auto_assigned: true,
            vehicle_inspection_required: true,
            cargo_verification_required: true,
            recipient_acknowledgment_required: true,
            included_parcel_ids: oversizedParcelIds,
            included_transport_request_ids: transportReqIds,
            transport_purpose: transportReqIds.length > 0 ? "company_supply" : "business_parcel",
            cargo_weight_kg: plan.totalWeightKg,
            priority: plan.requests[0]?.priority || "Normal",
            supply_manifest: orderedReqs.map((r) => r.reference).join(", "),
            origin: { name: plan.requests[0]?.pickupLocation || "Warehouse", lat: origin.lat, lng: origin.lng },
            stops,
          },
          route_geojson: geometry?.polyline
            ? {
                type: "FeatureCollection",
                features: [
                  {
                    type: "Feature",
                    properties: { engine, workflow_mode: "truck_bulk_transport" },
                    geometry: { type: "LineString", coordinates: geometry.polyline.map((pt) => [pt.lng, pt.lat]) },
                  },
                ],
              }
            : undefined,
        },
        {
          idempotency_key: idempotencyKey,
          order: orderedIds,
          stop_sequence: { baseline: plan.requests.map((r) => r.id), optimized: stops, optimizedStopIds: orderedIds },
          distance_km: optimizedDistanceKm,
          duration_min: optimizedDurationMin,
          optimized_distance_km: optimizedDistanceKm,
          optimized_duration_min: optimizedDurationMin,
          solver: engine === "or-tools" ? "OR-Tools (Bulk Auto-Assign)" : "Heuristic Fallback (Bulk)",
          optimization_result: { engine, orderedStopIds: orderedIds, workflowMode: "truck_bulk_transport" },
        },
        stops
      );

      const rpRes = await upsertRoutePlan(supabase, routePayload);
      if (rpRes.error || !rpRes.data?.id) {
        throw new Error(rpRes.error?.message || "Unable to create bulk route plan.");
      }
      const routePlanId = String(rpRes.data.id);
      const bookingId = `BK-${routePlanId}`;
      const tripId = `TRIP-${bookingId}`;
      const nowIso = new Date().toISOString();

      const { error: bErr } = await supabase.from("bookings").insert({
        id: bookingId,
        route_plan_id: routePlanId,
        booking_type: transportReqIds.length > 0 ? "Company Supply" : "Business Parcel",
        courier: AIRSHIP_COURIER_NAME,
        courier_id: courierId,
        pickup_location: plan.requests[0]?.pickupLocation || "Warehouse",
        pickup_latitude: origin.lat,
        pickup_longitude: origin.lng,
        dropoff_location: finalStop.address,
        dropoff_latitude: finalStop.lat,
        dropoff_longitude: finalStop.lng,
        delivery_destinations: stops,
        status: "Pending",
        cargo_weight: plan.totalWeightKg,
        quantity: plan.totalQuantity,
        priority: plan.requests[0]?.priority || "Normal",
        cargo_description: `Bulk transport (${orderedReqs.map((r) => r.reference).join(", ")})${oversizedParcelIds.length ? `; parcel_ids=${oversizedParcelIds.join(",")}` : ""}`,
        created_at: nowIso,
        updated_at: nowIso,
      });
      if (bErr) throw new Error(bErr.message);

      const rpcRes = await supabase.rpc("assign_ftm_booking_resources", {
        p_booking_id: bookingId,
        p_driver_id: driver.driverId,
        p_vehicle_id: vehicle.id,
        p_driver_name: driver.driverName,
        p_vehicle_plate: vehicle.plateNumber,
        p_actor_id: options.actorId ?? null,
      });
      if (rpcRes.error) {
        await supabase.from("bookings").delete().eq("id", bookingId);
        await supabase.from("route_plans").delete().eq("id", routePlanId);
        throw new Error(rpcRes.error.message);
      }

      await supabase.from("trips").upsert(
        {
          id: tripId,
          booking_id: bookingId,
          route_plan_id: routePlanId,
          courier_id: courierId,
          driver_id: driver.driverId,
          driver_name: driver.driverName,
          vehicle_id: vehicle.id,
          vehicle_plate: vehicle.plateNumber,
          from_location: plan.requests[0]?.pickupLocation || "Warehouse",
          to_location: finalStop.address,
          from_latitude: origin.lat,
          from_longitude: origin.lng,
          to_latitude: finalStop.lat,
          to_longitude: finalStop.lng,
          load_kg: plan.totalWeightKg,
          distance_km: optimizedDistanceKm,
          duration_minutes: Math.round(optimizedDurationMin || 0),
          status: "Assigned",
          progress: 0,
          pickup_status: "pending",
          updated_at: nowIso,
        },
        { onConflict: "id" }
      );

      const bulkStopRowsExtended = [
        {
          trip_id: tripId,
          route_plan_id: routePlanId,
          sequence: 1,
          name: plan.requests[0]?.pickupLocation || "Warehouse",
          stop_type: "pickup",
          address: plan.requests[0]?.pickupLocation || "Warehouse",
          parcel_ids: oversizedParcelIds,
          latitude: origin.lat,
          longitude: origin.lng,
          status: "pending",
        },
        ...stops.map((s, idx) => ({
          trip_id: tripId,
          route_plan_id: routePlanId,
          sequence: idx + 2,
          name: `${s.reference} — ${s.address}`,
          stop_type: "dropoff",
          address: s.address,
          parcel_ids: oversizedParcelIds.length > 0 && orderedReqs[idx]?.sourceType === "oversized_parcel"
            ? orderedReqs[idx]?.parcelIds || [orderedReqs[idx]!.id]
            : [],
          latitude: s.lat,
          longitude: s.lng,
          status: "pending",
        })),
      ];
      const bulkStopsRes = await supabase
        .from("trip_stops")
        .upsert(bulkStopRowsExtended, { onConflict: "trip_id,sequence" });
      if (bulkStopsRes.error && /column .* does not exist|schema cache/i.test(bulkStopsRes.error.message)) {
        const bulkStopRowsBase = bulkStopRowsExtended.map(({ stop_type: _st, address: _ad, ...rest }) => rest);
        await supabase.from("trip_stops").upsert(bulkStopRowsBase, { onConflict: "trip_id,sequence" });
      }

      await supabase.from("route_plans").update({ trip_id: tripId, updated_at: nowIso }).eq("id", routePlanId);

      if (transportReqIds.length > 0) {
        await syncTransportationRequestsOnAssignment(supabase, {
          routePlanId,
          bookingId,
          tripId,
          driverId: driver.driverId,
          driverName: driver.driverName,
          vehicleId: vehicle.id,
          vehiclePlate: vehicle.plateNumber,
          actorName: options.actorName || "Dispatcher",
          actorId: options.actorId ?? null,
        }).catch(() => {});
      }

      if (oversizedParcelIds.length > 0) {
        await ctx.parcelDb
          .from("parcels")
          .update({
            status: "booked",
            booking_id: bookingId,
            trip_id: tripId,
            route_plan_id: routePlanId,
            driver_id: driver.driverId,
            driver_name: driver.driverName,
            vehicle_id: vehicle.id,
          })
          .in("id", oversizedParcelIds);
      }

      await supabase.from("notifications").insert({
        user_id: driver.driverId,
        title: "New bulk transportation trip assigned",
        message: `Bulk trip ${tripId} (${plan.totalWeightKg} kg, ${plan.totalQuantity} unit(s)) assigned to ${vehicle.plateNumber}. Complete pre-trip vehicle inspection & cargo verification before departure.`,
        is_read: false,
      });

      assignedBatches.push({
        driverId: driver.driverId,
        driverName: driver.driverName,
        vehiclePlate: vehicle.plateNumber,
        vehicleType: vehicle.vehicleType,
        requestReferences: orderedReqs.map((r) => r.reference),
        totalWeightKg: plan.totalWeightKg,
        totalQuantity: plan.totalQuantity,
        utilizationPct: plan.utilizationPct,
        routePlanId,
        bookingId,
        tripId,
        solverEngine: engine,
        optimizedDistanceKm,
      });
    } catch (err) {
      errors.push(`${plan.driverName}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return {
    ok: true,
    assignedBatches,
    assignedTripCount: assignedBatches.length,
    unassigned,
    skippedAlreadyAssignedCount: planResult.skippedAlreadyAssignedCount,
    errors,
  };
}
