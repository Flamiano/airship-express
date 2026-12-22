import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { classifyVehicleCategory, type VehicleCategoryKey } from "../driverIncentives";
import {
  evaluateFleetOperationalPerformance,
  type DriverOperationalPerformanceSnapshot,
  type OperationalDriverInput,
  type OperationalParcelInput,
  type OperationalPerformanceStatus,
  type OperationalPodInput,
  type OperationalTripInput,
  type ParcelEventOutcome,
} from "../driverOperationalPerformance";
import { loadAutoParcelAssignmentSettings } from "./ftmAutoParcelAssignment";
import { getActiveDesignatedVehicles } from "./ftmDesignatedVehicles";
import { isMissingTableError, todayManilaDateKey } from "./ftmDriverIncentives";
import { createFtmOwnedParcelClient } from "./ftmSupabase";

function extractParcelIdsFromCargoDescription(raw: unknown): string[] {
  const text = String(raw || "");
  const match = text.match(/parcel_ids=([^;\s]+)/i);
  if (!match?.[1]) return [];
  return match[1].split(",").map((s) => s.trim()).filter(Boolean);
}

export async function buildDriverOperationalPerformanceSnapshot(
  supabase: SupabaseClient,
  options: {
    anchorDate?: string;
    startDate?: string;
    endDate?: string;
    scopedDriverId?: string | null;
    categoryFilter?: VehicleCategoryKey | "all";
    performanceStatusFilter?: OperationalPerformanceStatus | "all";
  } = {}
): Promise<DriverOperationalPerformanceSnapshot> {
  const anchorDate =
    options.anchorDate && /^\d{4}-\d{2}-\d{2}$/.test(options.anchorDate)
      ? options.anchorDate
      : todayManilaDateKey();
  const rawStart =
    options.startDate && /^\d{4}-\d{2}-\d{2}$/.test(options.startDate)
      ? options.startDate
      : anchorDate;
  const rawEnd =
    options.endDate && /^\d{4}-\d{2}-\d{2}$/.test(options.endDate)
      ? options.endDate
      : rawStart;
  const startDate = rawStart <= rawEnd ? rawStart : rawEnd;
  const endDate = rawStart <= rawEnd ? rawEnd : rawStart;
  const scopedDriverId = options.scopedDriverId || null;

  const parcelDb = createFtmOwnedParcelClient() || supabase;

  const [
    driversRes,
    vehiclesRes,
    parcelsRes,
    tripsRes,
    routePlansRes,
    bookingsRes,
    designatedVehicles,
    autoAssignConfig,
    mcAreasRes,
  ] = await Promise.all([
    (() => {
      let q = supabase
        .from("users")
        .select("id, full_name, email, phone, avatar_url, is_active, dispatch_status, employee_id_number, job_position")
        .eq("role", "driver")
        .eq("is_active", true);
      if (scopedDriverId) q = q.eq("id", scopedDriverId);
      return q;
    })(),
    supabase
      .from("vehicles")
      .select("id, plate_number, vehicle_type, capacity_kg, status, availability, driver"),
    parcelDb
      .from("parcels")
      .select("id, tracking_number, destination, destination_address, address, dropoff_address, weight_kg, status, priority, driver_id, vehicle_id, trip_id, route_plan_id, booking_id, created_at, updated_at")
      .order("created_at", { ascending: false })
      .limit(3000),
    (() => {
      let q = supabase
        .from("trips")
        .select("id, driver_id, vehicle_id, route_plan_id, status, from_location, to_location, distance_km, actual_distance_km, load_kg, estimated_arrival, actual_arrival, completed_at, eta_at, created_at, updated_at")
        .order("created_at", { ascending: false })
        .limit(2000);
      if (scopedDriverId) q = q.eq("driver_id", scopedDriverId);
      return q;
    })(),
    supabase
      .from("route_plans")
      .select("id, driver_id, vehicle_id, expected_arrival, scheduled_at, distance_km, route_details, status")
      .order("created_at", { ascending: false })
      .limit(800),
    supabase
      .from("bookings")
      .select("id, route_plan_id, driver_id, vehicle_id, cargo_description, status")
      .limit(800),
    getActiveDesignatedVehicles(supabase).catch(() => ({
      links: [],
      byDriverId: new Map(),
      byVehicleId: new Map(),
    })),
    loadAutoParcelAssignmentSettings(supabase).catch(() => ({
      settings: {
        dailyParcelTarget: 80,
        suggestedDailyParcelLimit: 100,
        driverDesignatedZones: {} as Record<string, Array<{ areaKey: string; barangay: string; city: string; label: string }>>,
      },
      rawDriverConfig: {},
    })),
    (() => {
      let q = supabase
        .from("ftm_motorcycle_area_assignments")
        .select("driver_id, vehicle_id, assigned_areas, assignment_date")
        .order("assignment_date", { ascending: false })
        .limit(200);
      if (scopedDriverId) q = q.eq("driver_id", scopedDriverId);
      return q;
    })(),
  ]);

  const rawDrivers = (driversRes.data || []) as Array<Record<string, unknown>>;
  const vehicles = (vehiclesRes.data || []) as Array<Record<string, unknown>>;
  const parcels = (parcelsRes.data || []) as Array<Record<string, unknown>>;
  const trips = (tripsRes.data || []) as Array<Record<string, unknown>>;
  const routePlans = (routePlansRes.data || []) as Array<Record<string, unknown>>;
  const bookings = (bookingsRes.data || []) as Array<Record<string, unknown>>;
  const mcAreas =
    mcAreasRes.error && isMissingTableError(mcAreasRes.error)
      ? []
      : ((mcAreasRes.data || []) as Array<Record<string, unknown>>);

  const driverIds = rawDrivers.map((d) => String(d.id));
  const tripIds = trips.map((t) => String(t.id));

  // Fetch Proof of Delivery records across trips and drivers so completed counts are strictly POD-verified
  const proofsOfDelivery: OperationalPodInput[] = [];
  const podChunks: Array<PromiseLike<{ data: unknown[] | null; error: unknown }>> = [];
  const CHUNK_SIZE = 200;
  for (let i = 0; i < tripIds.length; i += CHUNK_SIZE) {
    const slice = tripIds.slice(i, i + CHUNK_SIZE);
    podChunks.push(
      supabase
        .from("proof_of_delivery")
        .select("trip_id, driver_id, receiver_name, receiver_signature_url, delivery_photo_url, delivered_at")
        .in("trip_id", slice)
    );
  }
  if (driverIds.length > 0) {
    for (let i = 0; i < driverIds.length; i += CHUNK_SIZE) {
      const slice = driverIds.slice(i, i + CHUNK_SIZE);
      podChunks.push(
        supabase
          .from("proof_of_delivery")
          .select("trip_id, driver_id, receiver_name, receiver_signature_url, delivery_photo_url, delivered_at")
          .in("driver_id", slice)
      );
    }
  }
  if (podChunks.length > 0) {
    const podResults = await Promise.all(podChunks);
    for (const res of podResults) {
      if (!res.error && Array.isArray(res.data)) {
        proofsOfDelivery.push(...(res.data as OperationalPodInput[]));
      }
    }
  }

  // Optional linkage, intermediate POD evidence, and authoritative stop/event outcomes
  // from trip_stops + trip_events so Driver App completions, failures, and returns sync accurately.
  const parcelToTripFromStops = new Map<string, string>();
  const verifiedParcelIds = new Set<string>();
  const parcelOutcomeById = new Map<string, ParcelEventOutcome>();
  const stopParcelIdsByTripSeq = new Map<string, string[]>();

  if (tripIds.length > 0) {
    const stopChunks: Array<PromiseLike<{ data: unknown[] | null; error: unknown }>> = [];
    const eventChunks: Array<PromiseLike<{ data: unknown[] | null; error: unknown }>> = [];
    for (let i = 0; i < Math.min(tripIds.length, 600); i += CHUNK_SIZE) {
      const slice = tripIds.slice(i, i + CHUNK_SIZE);
      stopChunks.push(
        supabase
          .from("trip_stops")
          .select("trip_id, sequence, parcel_ids, status, proof_url, signature_url, receiver_name, completed_at")
          .in("trip_id", slice)
      );
      eventChunks.push(
        supabase
          .from("trip_events")
          .select("trip_id, status, remarks, created_at")
          .in("trip_id", slice)
          .order("created_at", { ascending: true })
      );
    }
    const [stopResults, eventResults] = await Promise.all([
      Promise.all(stopChunks),
      Promise.all(eventChunks),
    ]);

    const applyOutcome = (pid: string, rawStatus: unknown) => {
      const s = String(rawStatus || "").trim().toLowerCase();
      if (!pid || !s) return;
      if (/cancel/.test(s)) parcelOutcomeById.set(pid, "cancelled");
      else if (/return|returning|rto|rts/.test(s)) parcelOutcomeById.set(pid, "returned");
      else if (/fail|missing|reject|undeliver/.test(s)) parcelOutcomeById.set(pid, "failed");
    };

    for (let idx = 0; idx < stopResults.length; idx += 1) {
      let res = stopResults[idx];
      if (res.error && /column .* does not exist|schema cache/i.test(String((res.error as { message?: string }).message || ""))) {
        const slice = tripIds.slice(idx * CHUNK_SIZE, (idx + 1) * CHUNK_SIZE);
        res = await supabase
          .from("trip_stops")
          .select("trip_id, parcel_ids, status")
          .in("trip_id", slice);
      }
      if (res.error || !Array.isArray(res.data)) continue;
      for (const row of res.data as Array<Record<string, unknown>>) {
        const tid = row.trip_id ? String(row.trip_id) : "";
        const seq = Number(row.sequence);
        const ids = Array.isArray(row.parcel_ids) ? row.parcel_ids.map(String).filter(Boolean) : [];
        if (tid && Number.isFinite(seq) && ids.length > 0) {
          stopParcelIdsByTripSeq.set(`${tid}:${seq}`, ids);
        }
        const stopStatus = String(row.status || "").trim().toLowerCase();
        const hasStopProof = Boolean(
          String(row.proof_url || "").trim() ||
            String(row.signature_url || "").trim() ||
            String(row.receiver_name || "").trim()
        );
        for (const pid of ids) {
          if (tid && !parcelToTripFromStops.has(pid)) {
            parcelToTripFromStops.set(pid, tid);
          }
          if (stopStatus === "completed" && hasStopProof) {
            verifiedParcelIds.add(pid);
          }
          applyOutcome(pid, stopStatus);
        }
      }
    }

    for (const res of eventResults) {
      if (res.error || !Array.isArray(res.data)) continue;
      for (const ev of res.data as Array<Record<string, unknown>>) {
        const tid = ev.trip_id ? String(ev.trip_id) : "";
        const rawRemarks = String(ev.remarks || "");
        const match = rawRemarks.match(/\[stop_meta:(\{.*?\})\]/i);
        if (!match?.[1]) continue;
        let meta: Record<string, unknown> | null = null;
        try {
          meta = JSON.parse(match[1]) as Record<string, unknown>;
        } catch {
          meta = null;
        }
        if (!meta) continue;
        const seq = Number(meta.stop_sequence);
        const stopIds = Number.isFinite(seq) && tid ? stopParcelIdsByTripSeq.get(`${tid}:${seq}`) || [] : [];
        const metaIds = Array.isArray(meta.parcel_ids) ? meta.parcel_ids.map(String).filter(Boolean) : stopIds;
        const hasMetaProof = Boolean(
          String(meta.proof_url || "").trim() || String(meta.signature_url || "").trim()
        );
        if (String(meta.status || "").toLowerCase() === "completed" && hasMetaProof) {
          for (const pid of metaIds) verifiedParcelIds.add(pid);
        }
        const affected = Array.isArray(meta.affected_parcel_ids)
          ? meta.affected_parcel_ids.map(String).filter(Boolean)
          : [];
        const missing = Array.isArray(meta.missing_parcel_ids)
          ? meta.missing_parcel_ids.map(String).filter(Boolean)
          : [];
        const returned = Array.isArray(meta.returned_parcel_ids)
          ? meta.returned_parcel_ids.map(String).filter(Boolean)
          : [];
        const targetStatus = meta.return_state || meta.status || ev.status;
        if (missing.length > 0) {
          for (const pid of missing) parcelOutcomeById.set(pid, "failed");
        }
        if (returned.length > 0) {
          for (const pid of returned) parcelOutcomeById.set(pid, "returned");
        }
        for (const pid of affected.length > 0 ? affected : metaIds) {
          applyOutcome(pid, targetStatus);
        }
      }
    }
  }

  // Lookup maps for resolving driver ownership and deadlines
  const vehicleById = new Map<string, Record<string, unknown>>();
  const registeredVehiclesByCategory: Record<VehicleCategoryKey, number> = {
    motorcycle: 0,
    car: 0,
    van: 0,
    pickup_truck: 0,
    medium_truck: 0,
    heavy_truck: 0,
  };
  for (const v of vehicles) {
    vehicleById.set(String(v.id), v);
    const cat = classifyVehicleCategory(String(v.vehicle_type || ""));
    registeredVehiclesByCategory[cat] = (registeredVehiclesByCategory[cat] || 0) + 1;
  }

  const tripById = new Map<string, OperationalTripInput>();
  const tripsByDriver = new Map<string, OperationalTripInput[]>();
  for (const t of trips) {
    const typed: OperationalTripInput = {
      id: String(t.id),
      driver_id: t.driver_id ? String(t.driver_id) : null,
      vehicle_id: t.vehicle_id ? String(t.vehicle_id) : null,
      route_plan_id: t.route_plan_id ? String(t.route_plan_id) : null,
      status: t.status ? String(t.status) : null,
      from_location: t.from_location ? String(t.from_location) : null,
      to_location: t.to_location ? String(t.to_location) : null,
      distance_km: t.distance_km as number | string | null,
      actual_distance_km: t.actual_distance_km as number | string | null,
      ...(t.load_kg !== undefined ? { load_kg: t.load_kg as number | string | null } : {}),
      estimated_arrival: t.estimated_arrival ? String(t.estimated_arrival) : null,
      actual_arrival: t.actual_arrival ? String(t.actual_arrival) : null,
      completed_at: t.completed_at ? String(t.completed_at) : null,
      eta_at: t.eta_at ? String(t.eta_at) : null,
      created_at: t.created_at ? String(t.created_at) : null,
      updated_at: t.updated_at ? String(t.updated_at) : null,
    };
    tripById.set(typed.id, typed);
    if (typed.driver_id) {
      const list = tripsByDriver.get(typed.driver_id) || [];
      list.push(typed);
      tripsByDriver.set(typed.driver_id, list);
    }
  }

  const routePlanById = new Map<string, Record<string, unknown>>();
  const deadlineByRoutePlanId = new Map<string, string>();
  const parcelToRoutePlan = new Map<string, Record<string, unknown>>();
  for (const rp of routePlans) {
    const rpId = String(rp.id);
    routePlanById.set(rpId, rp);
    if (rp.expected_arrival) deadlineByRoutePlanId.set(rpId, String(rp.expected_arrival));
    const details = (rp.route_details && typeof rp.route_details === "object"
      ? (rp.route_details as Record<string, unknown>)
      : {});
    const includedIds = Array.isArray(details.included_parcel_ids)
      ? details.included_parcel_ids
      : Array.isArray(details.parcel_ids)
        ? details.parcel_ids
        : [];
    for (const pid of includedIds) {
      if (pid && !parcelToRoutePlan.has(String(pid))) {
        parcelToRoutePlan.set(String(pid), rp);
      }
    }
  }

  const bookingById = new Map<string, Record<string, unknown>>();
  const parcelToBooking = new Map<string, Record<string, unknown>>();
  for (const b of bookings) {
    bookingById.set(String(b.id), b);
    for (const pid of extractParcelIdsFromCargoDescription(b.cargo_description)) {
      if (!parcelToBooking.has(pid)) parcelToBooking.set(pid, b);
    }
  }

  const parcelsByDriver = new Map<string, OperationalParcelInput[]>();
  for (const p of parcels) {
    const pid = String(p.id);
    const linkedTripId = p.trip_id
      ? String(p.trip_id)
      : parcelToTripFromStops.get(pid) || null;
    const linkedTrip = linkedTripId ? tripById.get(linkedTripId) : undefined;
    const linkedRp = p.route_plan_id
      ? routePlanById.get(String(p.route_plan_id))
      : parcelToRoutePlan.get(pid);
    const linkedBooking = p.booking_id
      ? bookingById.get(String(p.booking_id))
      : parcelToBooking.get(pid);

    const resolvedDriverId =
      (p.driver_id ? String(p.driver_id) : null) ||
      linkedTrip?.driver_id ||
      (linkedRp?.driver_id ? String(linkedRp.driver_id) : null) ||
      (linkedBooking?.driver_id ? String(linkedBooking.driver_id) : null);

    if (!resolvedDriverId) continue;

    const typedParcel: OperationalParcelInput = {
      id: pid,
      tracking_number: p.tracking_number ? String(p.tracking_number) : pid,
      destination_address: p.destination_address ? String(p.destination_address) : null,
      dropoff_address: p.dropoff_address ? String(p.dropoff_address) : null,
      destination: p.destination ? String(p.destination) : null,
      address: p.address ? String(p.address) : null,
      status: p.status ? String(p.status) : null,
      priority: p.priority ? String(p.priority) : null,
      weight_kg: p.weight_kg as number | string | null,
      driver_id: resolvedDriverId,
      vehicle_id: p.vehicle_id ? String(p.vehicle_id) : null,
      trip_id: linkedTripId,
      route_plan_id: p.route_plan_id ? String(p.route_plan_id) : linkedRp ? String(linkedRp.id) : null,
      booking_id: p.booking_id ? String(p.booking_id) : linkedBooking ? String(linkedBooking.id) : null,
      created_at: p.created_at ? String(p.created_at) : null,
      updated_at: p.updated_at ? String(p.updated_at) : null,
    };

    const list = parcelsByDriver.get(resolvedDriverId) || [];
    list.push(typedParcel);
    parcelsByDriver.set(resolvedDriverId, list);
  }

  // Merge read-only designated delivery areas (predefined zones from Parcel Ops + daily motorcycle area table)
  const mcAreasByDriver = new Map<string, Array<{ areaKey: string; barangay: string; city: string; label: string }>>();
  for (const row of mcAreas) {
    const dId = String(row.driver_id || "");
    if (!dId || mcAreasByDriver.has(dId)) continue;
    const rawAreas = Array.isArray(row.assigned_areas) ? row.assigned_areas : [];
    const normalized = rawAreas
      .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === "object"))
      .map((a) => ({
        areaKey: String(a.areaKey || a.barangay || ""),
        barangay: String(a.barangay || a.label || ""),
        city: String(a.city || "Metro Manila"),
        label: String(a.label || a.barangay || ""),
      }))
      .filter((a) => a.label);
    if (normalized.length > 0) mcAreasByDriver.set(dId, normalized);
  }

  const driverInputs: OperationalDriverInput[] = rawDrivers.map((d) => {
    const driverId = String(d.id);
    const driverTrips = tripsByDriver.get(driverId) || [];
    const designated = designatedVehicles.byDriverId.get(driverId) ?? null;
    const designatedVehicle = designated ? vehicleById.get(designated.vehicleId) ?? null : null;
    const assignedVehicle =
      designatedVehicle ||
      (driverTrips[0]?.vehicle_id ? vehicleById.get(String(driverTrips[0].vehicle_id)) ?? null : null) ||
      vehicles.find(
        (v) =>
          String(v.driver || "").toLowerCase() === String(d.full_name || "").toLowerCase() ||
          String(v.driver || "") === driverId
      ) ||
      null;

    const predefinedZones = (autoAssignConfig.settings?.driverDesignatedZones?.[driverId] || []).map((z) => ({
      areaKey: String(z.areaKey || ""),
      barangay: String(z.barangay || ""),
      city: String(z.city || "Metro Manila"),
      label: String(z.label || z.barangay || ""),
    }));
    const savedMcZones = mcAreasByDriver.get(driverId) || [];
    const mergedAreaMap = new Map<string, { areaKey: string; barangay: string; city: string; label: string }>();
    for (const z of [...predefinedZones, ...savedMcZones]) {
      const k = z.areaKey || z.label.toLowerCase();
      if (k && !mergedAreaMap.has(k)) mergedAreaMap.set(k, z);
    }

    return {
      driverId,
      driverName: String(d.full_name || d.email || "Driver"),
      email: d.email ? String(d.email) : null,
      phone: d.phone ? String(d.phone) : null,
      avatarUrl: d.avatar_url ? String(d.avatar_url) : null,
      employeeId: d.employee_id_number ? String(d.employee_id_number) : null,
      jobPosition: d.job_position ? String(d.job_position) : null,
      dispatchStatus: String(d.dispatch_status || "offline"),
      vehicleId: assignedVehicle ? String(assignedVehicle.id) : null,
      vehiclePlate: assignedVehicle ? String(assignedVehicle.plate_number || assignedVehicle.id) : "Unassigned",
      vehicleType: assignedVehicle ? String(assignedVehicle.vehicle_type || "Unassigned") : "Unassigned",
      capacityKg: assignedVehicle ? Number(assignedVehicle.capacity_kg) || null : null,
      isDesignatedVehicle: Boolean(
        designated && assignedVehicle && String(assignedVehicle.id) === designated.vehicleId
      ),
      designatedAreas: Array.from(mergedAreaMap.values()),
    };
  });

  // Load delivered supply item quantities per trip (non-blocking if table not yet migrated)
  const supplyQuantitiesByTripId = new Map<string, number>();
  if (tripIds.length > 0) {
    const supplyChunks: Array<PromiseLike<{ data: unknown[] | null; error: unknown }>> = [];
    for (let i = 0; i < Math.min(tripIds.length, 600); i += CHUNK_SIZE) {
      const slice = tripIds.slice(i, i + CHUNK_SIZE);
      supplyChunks.push(
        supabase
          .from("trip_supply_items")
          .select("trip_id, quantity, status")
          .in("trip_id", slice)
      );
    }
    const supplyResults = await Promise.all(supplyChunks);
    for (const res of supplyResults) {
      if (res.error || !Array.isArray(res.data)) continue;
      for (const row of res.data as Array<Record<string, unknown>>) {
        const tid = row.trip_id ? String(row.trip_id) : "";
        const qty = Number(row.quantity ?? 0);
        const st = String(row.status || "").toLowerCase();
        if (tid && Number.isFinite(qty) && qty > 0 && st === "delivered") {
          supplyQuantitiesByTripId.set(tid, (supplyQuantitiesByTripId.get(tid) || 0) + qty);
        }
      }
    }
  }

  return evaluateFleetOperationalPerformance({
    anchorDate,
    startDate,
    endDate,
    drivers: driverInputs,
    parcelsByDriver,
    tripsByDriver,
    proofsOfDelivery,
    deadlineByRoutePlanId,
    registeredVehiclesByCategory,
    categoryFilter: options.categoryFilter,
    performanceStatusFilter: options.performanceStatusFilter,
    motorcycleDailyTarget: autoAssignConfig.settings?.dailyParcelTarget ?? 80,
    motorcycleSuggestedLimit: autoAssignConfig.settings?.suggestedDailyParcelLimit ?? 100,
    supplyQuantitiesByTripId,
    verifiedParcelIds,
    parcelOutcomeById,
  });
}
