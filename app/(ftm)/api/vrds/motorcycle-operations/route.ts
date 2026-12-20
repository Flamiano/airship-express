import { NextResponse } from "next/server";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import { hasPermission } from "../../../lib/permissions";
import {
  calculateMotorcycleDriverIncentive,
  clusterParcelsByBarangay,
  DEFAULT_MOTORCYCLE_CONFIG,
  normalizeMotorcycleConfig,
  planMotorcycleAreaAssignments,
  validateManualAreaAssignment,
  validateMotorcycleConfig,
  type BarangayCluster,
  type MotorcycleDriverInput,
  type MotorcycleOperationsConfig,
  type MotorcycleParcelInput,
} from "../../../lib/motorcycleOperations";

export const dynamic = "force-dynamic";

const SETTINGS_CATEGORY = "driver";
const SETTINGS_KEY = "motorcycle_operations";

function todayDateKey(): string {
  return new Date(Date.now() + 8 * 60 * 60_000).toISOString().slice(0, 10);
}

function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: string; message?: string };
  return (
    e.code === "42P01" ||
    e.code === "PGRST205" ||
    /does not exist|schema cache/i.test(String(e.message || ""))
  );
}

function isMotorcycleVehicleType(raw: unknown): boolean {
  return /motor|moto|scooter|bike|2[\s-]?wheel/i.test(String(raw || ""));
}

function isDateMatch(isoValue: unknown, dateKey: string): boolean {
  if (!isoValue) return false;
  const raw = String(isoValue);
  if (raw.startsWith(dateKey)) return true;
  const ms = new Date(raw).getTime();
  if (!Number.isFinite(ms)) return false;
  const manilaDate = new Date(ms + 8 * 60 * 60_000).toISOString().slice(0, 10);
  return manilaDate === dateKey;
}

async function loadMotorcycleConfig(
  supabase: { from: (table: string) => any }
): Promise<{ config: MotorcycleOperationsConfig; rawDriverSetting: Record<string, unknown> }> {
  try {
    const { data, error } = await supabase
      .from("ftm_system_settings")
      .select("config")
      .eq("category", SETTINGS_CATEGORY)
      .maybeSingle();
    if (error || !data?.config || typeof data.config !== "object") {
      return { config: DEFAULT_MOTORCYCLE_CONFIG, rawDriverSetting: {} };
    }
    const rawDriverSetting = data.config as Record<string, unknown>;
    return {
      config: normalizeMotorcycleConfig(rawDriverSetting[SETTINGS_KEY]),
      rawDriverSetting,
    };
  } catch {
    return { config: DEFAULT_MOTORCYCLE_CONFIG, rawDriverSetting: {} };
  }
}

async function fetchAreaCentroidRoadMatrix(clusters: BarangayCluster[]): Promise<number[][] | null> {
  if (clusters.length < 2 || clusters.length > 25) return null;
  if (clusters.some((c) => c.lat === null || c.lng === null)) return null;

  const coords = clusters.map((c) => `${c.lng},${c.lat}`).join(";");
  const endpoints = [
    "https://router.project-osrm.org/table/v1/driving/",
    "https://routing.openstreetmap.de/routed-car/table/v1/driving/",
  ];

  for (const endpoint of endpoints) {
    try {
      const url = new URL(`${endpoint}${coords}`);
      url.searchParams.set("annotations", "distance");
      const res = await fetch(url.toString(), {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) continue;
      const json = await res.json();
      if (json?.code !== "Ok" || !Array.isArray(json.distances) || json.distances.length !== clusters.length) {
        continue;
      }
      const kmMatrix = json.distances.map((row: unknown[]) =>
        row.map((v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Number((v / 1000).toFixed(2)) : 999))
      );
      return kmMatrix;
    } catch {
      // Try fallback OSRM mirror
    }
  }
  return null;
}

function isUnassignedPendingParcel(parcel: Record<string, unknown>): boolean {
  if (!String(parcel.id || "").startsWith("FRT-")) return false;
  const status = String(parcel.status || "").toLowerCase();
  if (/deliver|complete|cancel|return|fail|reject|missing/.test(status)) return false;
  if (parcel.trip_id) return false;
  return true;
}

async function buildOperationsSnapshot(
  supabase: { from: (table: string) => any },
  dateKey: string,
  scopedDriverId: string | null
) {
  const { config } = await loadMotorcycleConfig(supabase);

  const [
    driversRes,
    vehiclesRes,
    parcelsRes,
    tripsRes,
    routePlansRes,
    assignmentsRes,
  ] = await Promise.all([
    (() => {
      let q = supabase
        .from("users")
        .select("id, full_name, email, phone, is_active, dispatch_status, employee_id_number")
        .eq("role", "driver")
        .eq("is_active", true);
      if (scopedDriverId) q = q.eq("id", scopedDriverId);
      return q;
    })(),
    supabase
      .from("vehicles")
      .select("id, plate_number, vehicle_type, capacity_kg, status, availability, driver, fuel_efficiency"),
    (() => {
      const q = supabase
        .from("parcels")
        .select("id, tracking_number, recipient_name, destination, destination_address, address, dropoff_address, city, region, dest_lat, dest_lng, weight_kg, status, priority, driver_id, vehicle_id, trip_id, route_plan_id, created_at, updated_at");
      const filtered = typeof q.ilike === "function" ? q.ilike("id", "FRT-%") : q;
      return filtered.order("created_at", { ascending: false }).limit(500);
    })(),
    (() => {
      let q = supabase
        .from("trips")
        .select("id, driver_id, vehicle_id, route_plan_id, status, distance_km, actual_distance_km, estimated_duration_min, estimated_arrival, actual_arrival, completed_at, eta_at, created_at, updated_at")
        .order("created_at", { ascending: false })
        .limit(500);
      if (scopedDriverId) q = q.eq("driver_id", scopedDriverId);
      return q;
    })(),
    supabase
      .from("route_plans")
      .select("id, name, vehicle_type, distance_km, optimized_distance_km, distance_saved_km, expected_arrival, scheduled_at, status")
      .order("created_at", { ascending: false })
      .limit(300),
    (() => {
      let q = supabase
        .from("ftm_motorcycle_area_assignments")
        .select("*")
        .eq("assignment_date", dateKey)
        .order("updated_at", { ascending: false });
      if (scopedDriverId) q = q.eq("driver_id", scopedDriverId);
      return q;
    })(),
  ]);

  const drivers = (driversRes.data || []) as Array<Record<string, unknown>>;
  const vehicles = (vehiclesRes.data || []) as Array<Record<string, unknown>>;
  const allParcels = (parcelsRes.data || []) as Array<Record<string, unknown>>;
  const allTrips = (tripsRes.data || []) as Array<Record<string, unknown>>;
  const routePlans = (routePlansRes.data || []) as Array<Record<string, unknown>>;
  const assignmentsMigrationPending = Boolean(assignmentsRes.error && isMissingTableError(assignmentsRes.error));
  const savedAssignments = assignmentsMigrationPending ? [] : ((assignmentsRes.data || []) as Array<Record<string, unknown>>);

  const dayTrips = allTrips.filter(
    (t) =>
      isDateMatch(t.completed_at, dateKey) ||
      isDateMatch(t.actual_arrival, dateKey) ||
      isDateMatch(t.created_at, dateKey) ||
      isDateMatch(t.updated_at, dateKey)
  );
  const tripIds = dayTrips.map((t) => String(t.id));

  let tripStops: Array<Record<string, unknown>> = [];
  let proofsOfDelivery: Array<Record<string, unknown>> = [];
  if (tripIds.length > 0) {
    const [stopsRes, podRes] = await Promise.all([
      supabase
        .from("trip_stops")
        .select("id, trip_id, sequence, name, parcel_ids, status, completed_at")
        .in("trip_id", tripIds),
      supabase
        .from("proof_of_delivery")
        .select("trip_id, driver_id, receiver_name, receiver_signature_url, delivery_photo_url, delivered_at")
        .in("trip_id", tripIds),
    ]);
    if (!stopsRes.error) tripStops = (stopsRes.data || []) as Array<Record<string, unknown>>;
    if (!podRes.error) proofsOfDelivery = (podRes.data || []) as Array<Record<string, unknown>>;
  }

  const motorcycleVehicles = vehicles.filter((v) => isMotorcycleVehicleType(v.vehicle_type));
  const vehicleById = new Map<string, Record<string, unknown>>();
  for (const v of vehicles) vehicleById.set(String(v.id), v);

  // Eligible unassigned parcels for barangay clustering (dispatchers/admins only)
  const pendingParcels = scopedDriverId
    ? []
    : (allParcels.filter(isUnassignedPendingParcel) as MotorcycleParcelInput[]);
  const { clusters, oversizedParcels } = clusterParcelsByBarangay(pendingParcels, config);
  const roadMatrix = clusters.length >= 2 ? await fetchAreaCentroidRoadMatrix(clusters) : null;

  const assignmentByDriver = new Map<string, Record<string, unknown>>();
  for (const row of savedAssignments) {
    assignmentByDriver.set(String(row.driver_id), row);
  }

  // Build motorcycle driver input list (drivers paired with motorcycle vehicles or existing assignment)
  const driverInputs: MotorcycleDriverInput[] = drivers.map((d, idx) => {
    const driverId = String(d.id);
    const saved = assignmentByDriver.get(driverId);
    const savedVeh = saved?.vehicle_id ? vehicleById.get(String(saved.vehicle_id)) : null;
    const matchedMoto =
      savedVeh && isMotorcycleVehicleType(savedVeh.vehicle_type)
        ? savedVeh
        : motorcycleVehicles.find(
            (v) =>
              String(v.driver || "").toLowerCase() === String(d.full_name || "").toLowerCase() ||
              String(v.driver || "") === driverId
          ) ?? motorcycleVehicles[idx % Math.max(1, motorcycleVehicles.length)] ?? null;
    const capKg = matchedMoto ? Number(matchedMoto.capacity_kg) : config.maxBatchWeightKg;
    return {
      id: driverId,
      fullName: String(d.full_name || d.email || "Driver"),
      vehicleId: matchedMoto ? String(matchedMoto.id) : null,
      vehiclePlate: matchedMoto ? String(matchedMoto.plate_number || matchedMoto.id) : null,
      capacityKg: Number.isFinite(capKg) && capKg > 0 ? capKg : config.maxBatchWeightKg,
    };
  });

  const { assignments: recommendedAssignments, unassignedClusters } = scopedDriverId
    ? { assignments: [], unassignedClusters: [] }
    : planMotorcycleAreaAssignments({
        clusters,
        drivers: driverInputs,
        config,
        areaRoadDistanceKmMatrix: roadMatrix,
      });

  // Compute per-driver daily workload, verified POD completed count, route efficiency & incentives
  const driverSummaries = drivers.map((d) => {
    const driverId = String(d.id);
    const saved = assignmentByDriver.get(driverId) ?? null;
    const dTrips = dayTrips.filter((t) => String(t.driver_id ?? "") === driverId);
    const dTripIds = new Set(dTrips.map((t) => String(t.id)));
    const dParcels = allParcels.filter(
      (p) =>
        String(p.driver_id ?? "") === driverId &&
        (dTripIds.has(String(p.trip_id ?? "")) || isDateMatch(p.updated_at, dateKey) || isDateMatch(p.created_at, dateKey))
    );
    const dStops = tripStops.filter((s) => dTripIds.has(String(s.trip_id ?? "")));
    const dPods = proofsOfDelivery.filter(
      (pod) => dTripIds.has(String(pod.trip_id ?? "")) || String(pod.driver_id ?? "") === driverId
    );
    const dVehicleId = saved?.vehicle_id ? String(saved.vehicle_id) : dTrips[0]?.vehicle_id ? String(dTrips[0].vehicle_id) : null;
    const dVehicle = dVehicleId ? vehicleById.get(dVehicleId) : null;

    const incentive = calculateMotorcycleDriverIncentive({
      trips: dTrips,
      parcels: dParcels,
      tripStops: dStops,
      proofsOfDelivery: dPods,
      routePlans,
      config,
    });

    const assignedAreas = Array.isArray(saved?.assigned_areas) ? saved.assigned_areas : [];
    const plannedBatches = Array.isArray(saved?.planned_batches) ? saved.planned_batches : [];

    return {
      driverId,
      driverName: String(d.full_name || d.email || "Driver"),
      employeeId: d.employee_id_number ? String(d.employee_id_number) : null,
      dispatchStatus: String(d.dispatch_status || "offline"),
      vehicleId: dVehicleId,
      vehiclePlate: dVehicle ? String(dVehicle.plate_number || dVehicle.id) : null,
      vehicleType: dVehicle ? String(dVehicle.vehicle_type || "Motorcycle") : "Motorcycle",
      isMotorcycleAssigned: dVehicle ? isMotorcycleVehicleType(dVehicle.vehicle_type) : assignedAreas.length > 0,
      assignedAreas,
      plannedBatches,
      savedAssignmentId: saved?.id ? String(saved.id) : null,
      assignmentStatus: saved?.status ? String(saved.status) : null,
      estimatedWorkMinutes: Number(saved?.estimated_work_minutes ?? 0),
      totalAssignedParcels: Math.max(Number(saved?.total_assigned_parcels ?? 0), incentive.totalAssignedParcels),
      incentive,
    };
  });

  const summary = {
    date: dateKey,
    totalBarangayClusters: clusters.length,
    eligiblePendingParcels: pendingParcels.length - oversizedParcels.length,
    oversizedParcelsCount: oversizedParcels.length,
    motorcycleVehiclesCount: motorcycleVehicles.length,
    activeDriversCount: drivers.length,
    assignedDriversCount: savedAssignments.length,
    totalVerifiedCompleted: driverSummaries.reduce((s, d) => s + d.incentive.verifiedCompletedParcels, 0),
    totalRemainingParcels: driverSummaries.reduce((s, d) => s + d.incentive.remainingParcels, 0),
    totalExcludedParcels: driverSummaries.reduce((s, d) => s + d.incentive.excludedParcels.total, 0),
    totalEstimatedPayout: Number(
      driverSummaries.reduce((s, d) => s + d.incentive.totalEstimatedPayout, 0).toFixed(2)
    ),
    totalAdditionalIncentives: Number(
      driverSummaries.reduce((s, d) => s + d.incentive.totalAdditionalIncentives, 0).toFixed(2)
    ),
    roadMatrixSource: roadMatrix ? "osrm" : "haversine-fallback",
  };

  return {
    date: dateKey,
    config,
    assignmentsMigrationPending,
    summary,
    barangayClusters: clusters.map(({ parcels: _omit, ...rest }) => rest),
    oversizedParcels: oversizedParcels.map(({ parcel, reasons, weightKg, maxDimensionCm }) => ({
      id: parcel.id,
      tracking_number: parcel.tracking_number || parcel.trackingNumber || parcel.id,
      recipient_name: parcel.recipient_name || null,
      city: parcel.city || null,
      weightKg,
      maxDimensionCm,
      reasons,
    })),
    motorcycleVehicles: motorcycleVehicles.map((v) => ({
      id: String(v.id),
      plate_number: String(v.plate_number || v.id),
      vehicle_type: String(v.vehicle_type || "Motorcycle"),
      capacity_kg: Number(v.capacity_kg) || config.maxBatchWeightKg,
      availability: String(v.availability || v.status || "Unknown"),
      driver: v.driver ? String(v.driver) : null,
      fuel_efficiency: v.fuel_efficiency != null ? Number(v.fuel_efficiency) : null,
    })),
    recommendedAssignments,
    unassignedClusters: unassignedClusters.map(({ parcels: _omit, ...rest }) => rest),
    savedAssignments,
    driverSummaries,
  };
}

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;

  const isDriver = context.user.role === "driver";
  if (!isDriver && !hasPermission(context.user.role, "vrds", "view")) {
    return NextResponse.json({ error: "Permission denied: vrds.view" }, { status: 403 });
  }

  const url = new URL(request.url);
  const rawDate = url.searchParams.get("date");
  const dateKey = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : todayDateKey();

  try {
    const snapshot = await buildOperationsSnapshot(
      context.serviceClient,
      dateKey,
      isDriver ? context.user.id : null
    );
    return NextResponse.json(snapshot);
  } catch (error) {
    return NextResponse.json(
      { error: "Unable to load motorcycle operations.", details: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;

  if (!hasPermission(context.user.role, "vrds", "create")) {
    return NextResponse.json({ error: "Permission denied: vrds.create" }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }

  const action = String(body.action || "assign_areas");
  const dateKey =
    typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
      ? body.date
      : todayDateKey();
  const supabase = context.serviceClient;
  const { config } = await loadMotorcycleConfig(supabase);

  const [parcelsRes, vehiclesRes] = await Promise.all([
    supabase
      .from("parcels")
      .select("id, tracking_number, recipient_name, destination, destination_address, address, dropoff_address, city, region, dest_lat, dest_lng, weight_kg, status, priority, driver_id, vehicle_id, trip_id")
      .limit(500),
    supabase
      .from("vehicles")
      .select("id, plate_number, vehicle_type, capacity_kg, status, availability, driver"),
  ]);

  const pendingParcels = ((parcelsRes.data || []) as Array<Record<string, unknown>>).filter(
    isUnassignedPendingParcel
  ) as MotorcycleParcelInput[];
  const { clusters } = clusterParcelsByBarangay(pendingParcels, config);
  const roadMatrix = clusters.length >= 2 ? await fetchAreaCentroidRoadMatrix(clusters) : null;
  const vehicles = (vehiclesRes.data || []) as Array<Record<string, unknown>>;

  if (action === "auto_assign_day") {
    const { data: driverRows, error: driverError } = await supabase
      .from("users")
      .select("id, full_name, email")
      .eq("role", "driver")
      .eq("is_active", true);
    if (driverError) {
      return NextResponse.json({ error: "Unable to load drivers.", details: driverError.message }, { status: 500 });
    }
    const motorcycleVehicles = vehicles.filter((v) => isMotorcycleVehicleType(v.vehicle_type));
    const driverInputs: MotorcycleDriverInput[] = (driverRows || []).map((d: any, idx: number) => {
      const matchedVeh =
        motorcycleVehicles.find(
          (v) => String(v.driver || "").toLowerCase() === String(d.full_name || "").toLowerCase()
        ) ?? motorcycleVehicles[idx % Math.max(1, motorcycleVehicles.length)] ?? null;
      return {
        id: String(d.id),
        fullName: String(d.full_name || d.email || "Driver"),
        vehicleId: matchedVeh ? String(matchedVeh.id) : null,
        vehiclePlate: matchedVeh ? String(matchedVeh.plate_number || matchedVeh.id) : null,
        capacityKg: matchedVeh && Number(matchedVeh.capacity_kg) > 0 ? Number(matchedVeh.capacity_kg) : config.maxBatchWeightKg,
      };
    });

    const { assignments, unassignedClusters } = planMotorcycleAreaAssignments({
      clusters,
      drivers: driverInputs,
      config,
      areaRoadDistanceKmMatrix: roadMatrix,
    });

    if (assignments.length === 0) {
      return NextResponse.json({
        saved: [],
        assignments,
        unassignedClusters: unassignedClusters.map(({ parcels: _omit, ...rest }) => rest),
        message: "No eligible barangay clusters or active drivers available for auto-assignment.",
      });
    }

    const rowsToUpsert = assignments.map((a) => ({
      assignment_date: dateKey,
      driver_id: a.driverId,
      vehicle_id: a.vehicleId,
      assigned_areas: a.assignedAreas,
      planned_batches: a.plannedBatches,
      total_assigned_parcels: a.totalAssignedParcels,
      total_assigned_weight_kg: a.totalAssignedWeightKg,
      estimated_work_minutes: a.estimatedWorkMinutes,
      status: "active",
      assigned_by: context.user.id,
      notes: a.roadDistanceBetweenAreasKm != null
        ? `Auto-paired adjacent barangays (${a.roadDistanceBetweenAreasKm} km apart)`
        : "Auto-assigned concentrated barangay cluster",
      updated_at: new Date().toISOString(),
    }));

    const { data: saved, error: upsertError } = await supabase
      .from("ftm_motorcycle_area_assignments")
      .upsert(rowsToUpsert, { onConflict: "assignment_date,driver_id" })
      .select("*");

    if (upsertError) {
      const missing = isMissingTableError(upsertError);
      return NextResponse.json(
        {
          error: missing
            ? "Database migration 20261219_motorcycle_barangay_assignments_and_incentives.sql must be applied before saving assignments."
            : "Unable to save motorcycle assignments.",
          details: upsertError.message,
          recommendedAssignments: assignments,
        },
        { status: missing ? 503 : 500 }
      );
    }

    return NextResponse.json({
      saved: saved || [],
      assignments,
      unassignedClusters: unassignedClusters.map(({ parcels: _omit, ...rest }) => rest),
      roadMatrixSource: roadMatrix ? "osrm" : "haversine-fallback",
    });
  }

  if (action === "assign_areas") {
    const driverId = String(body.driverId || "").trim();
    const vehicleId = body.vehicleId ? String(body.vehicleId).trim() : null;
    const areaKeys = Array.isArray(body.areaKeys)
      ? Array.from(new Set(body.areaKeys.map((k) => String(k).trim()).filter(Boolean)))
      : [];
    const notes = body.notes ? String(body.notes).slice(0, 500) : null;

    if (!driverId) {
      return NextResponse.json({ error: "driverId is required." }, { status: 400 });
    }
    const selectedIndices = areaKeys
      .map((key) => clusters.findIndex((c) => c.areaKey === key))
      .filter((i) => i >= 0);
    const selectedClusters = selectedIndices.map((i) => clusters[i]);

    const vehicle = vehicleId ? vehicles.find((v) => String(v.id) === vehicleId) : null;
    if (vehicle && !isMotorcycleVehicleType(vehicle.vehicle_type)) {
      return NextResponse.json({ error: "Selected vehicle must be a motorcycle type." }, { status: 400 });
    }
    const roadDistKm =
      selectedIndices.length === 2 &&
      roadMatrix &&
      typeof roadMatrix[selectedIndices[0]]?.[selectedIndices[1]] === "number"
        ? roadMatrix[selectedIndices[0]][selectedIndices[1]]
        : null;

    const validation = validateManualAreaAssignment({
      selectedClusters,
      driverCapacityKg: vehicle ? Number(vehicle.capacity_kg) || config.maxBatchWeightKg : config.maxBatchWeightKg,
      config,
      roadDistanceKmBetweenAreas: roadDistKm,
    });
    if (!validation.valid) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }

    const row = {
      assignment_date: dateKey,
      driver_id: driverId,
      vehicle_id: vehicleId,
      assigned_areas: selectedClusters.map((c) => ({
        areaKey: c.areaKey,
        barangay: c.barangay,
        city: c.city,
        label: c.label,
        lat: c.lat,
        lng: c.lng,
        parcelCount: c.parcelCount,
        totalWeightKg: c.totalWeightKg,
      })),
      planned_batches: validation.plannedBatches,
      total_assigned_parcels: validation.totalAssignedParcels,
      total_assigned_weight_kg: validation.totalAssignedWeightKg,
      estimated_work_minutes: validation.estimatedWorkMinutes,
      status: "active",
      assigned_by: context.user.id,
      notes,
      updated_at: new Date().toISOString(),
    };

    const { data: saved, error: upsertError } = await supabase
      .from("ftm_motorcycle_area_assignments")
      .upsert(row, { onConflict: "assignment_date,driver_id" })
      .select("*")
      .single();

    if (upsertError) {
      const missing = isMissingTableError(upsertError);
      return NextResponse.json(
        {
          error: missing
            ? "Database migration 20261219_motorcycle_barangay_assignments_and_incentives.sql must be applied before saving assignments."
            : "Unable to save motorcycle assignment.",
          details: upsertError.message,
        },
        { status: missing ? 503 : 500 }
      );
    }

    return NextResponse.json({ assignment: saved });
  }

  return NextResponse.json({ error: `Unsupported action: ${action}` }, { status: 400 });
}

export async function PATCH(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;

  if (context.user.role !== "admin") {
    return NextResponse.json(
      { error: "Administrator access is required to modify motorcycle rules and incentive tiers." },
      { status: 403 }
    );
  }

  let body: { config?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }

  const parsed = validateMotorcycleConfig(body.config);
  if (!parsed.valid) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const { rawDriverSetting } = await loadMotorcycleConfig(context.serviceClient);
  const nextDriverConfig = {
    ...rawDriverSetting,
    [SETTINGS_KEY]: parsed.config,
  };

  const { data, error } = await context.serviceClient.rpc("ftm_save_system_setting", {
    p_category: SETTINGS_CATEGORY,
    p_config: nextDriverConfig,
    p_actor_id: context.user.id,
  });

  if (error) {
    return NextResponse.json(
      { error: "Unable to save motorcycle operations policy.", details: error.message },
      { status: 500 }
    );
  }

  return NextResponse.json({
    config: parsed.config,
    updatedAt: data?.updated_at ?? new Date().toISOString(),
  });
}
