import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  DEFAULT_AUTO_PARCEL_ASSIGNMENT_SETTINGS,
  METRO_MANILA_BARANGAY_PRESETS,
  normalizeAutoAssignmentSettings,
  normalizeDriverDesignatedZones,
  matchParcelToDesignatedZones,
  planAutomaticParcelAssignments,
  type AutoAssignableParcel,
  type AutoParcelAssignmentLastRun,
  type AutoParcelAssignmentSettings,
  type DriverDesignatedZone,
  type DriverZoneCandidate,
  type UnassignedParcelDecision,
} from "../autoParcelAssignment";
import { validateMotorcycleDailyTargets } from "../transportationWorkflows";
import { classifyVehicleCategory, extractLegacyMotorcycleConfig } from "../driverIncentives";
import { solveHeuristic } from "../heuristicSolver";
import {
  DEFAULT_MOTORCYCLE_CONFIG,
  extractBarangayArea,
  MOTORCYCLE_HUB_FALLBACK,
  type MotorcycleOperationsConfig,
} from "../motorcycleOperations";
import type { OptimizeRequest, OptimizeStop } from "../optimize";
import { validateBookingAssignment } from "./ftmBookings";
import { AIRSHIP_COURIER_NAME, getAirshipCouriers } from "./ftmCourier";
import { getActiveDesignatedVehicles } from "./ftmDesignatedVehicles";
import {
  isMissingTableError,
  loadVehicleIncentivePolicy,
  todayManilaDateKey,
} from "./ftmDriverIncentives";
import {
  fetchOsrmCostMatrix,
  fetchOsrmPairwiseRoadDistancesKm,
  fetchOsrmRouteGeometry,
} from "./ftmOsrmClient";
import { validateRouteParcelSelection } from "./ftmParcels";
import { runFtmPythonOptimizer } from "./ftmPythonOptimizer";
import {
  createRoutePlanIdempotencyKey,
  prepareRoutePlanPayload,
  upsertRoutePlan,
} from "./ftmRoutePlans";
import { createFtmOwnedParcelClient } from "./ftmSupabase";

const SETTINGS_CATEGORY = "driver";
const SETTINGS_KEY = "auto_parcel_assignment";
const HUB_LABEL = "Airship Express Hub - Binondo, Manila";
const DEFAULT_MC_FUEL_EFFICIENCY_KM_PER_L = 35;

const ACTIVE_TRIP_STATUSES = new Set([
  "assigned",
  "accepted",
  "pickup assigned",
  "pickup confirmed",
  "driver assigned",
  "vehicle assigned",
  "scheduled",
  "dispatching",
  "dispatched",
  "in transit",
  "in_transit",
  "delivering",
  "en route",
  "active",
  "moving",
  "delayed",
]);

function normalizeStatusKey(value: unknown): string {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function isUnavailableVehicle(vehicle: Record<string, unknown>): boolean {
  const tokens = [vehicle.status, vehicle.availability, vehicle.assignment_status]
    .filter((v) => v != null)
    .map(normalizeStatusKey);
  return tokens.some((s) =>
    [
      "maintenance",
      "undermaintenance",
      "underrepair",
      "outofservice",
      "unavailable",
      "inactive",
      "breakdown",
      "unsafe",
      "urgentinspectionrequired",
    ].includes(s)
  );
}

function isActiveTripRow(trip: Record<string, unknown>): boolean {
  if (trip.is_active_trip === false) return false;
  const raw = String(trip.status || "").trim().toLowerCase();
  if (/deliver|complete|cancel|return|fail|closed/.test(raw)) return false;
  const norm = normalizeStatusKey(raw);
  if (norm === "delayed") return Number(trip.progress || 0) < 100;
  return [...ACTIVE_TRIP_STATUSES].some((s) => normalizeStatusKey(s) === norm);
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

function toAutoAssignableParcel(row: Record<string, unknown>): AutoAssignableParcel {
  const destAddr = String(
    row.destination_address || row.dropoff_address || row.destination || row.address || ""
  ).trim();
  const city = row.city ? String(row.city).trim() : null;
  const lat = isValidCoord(row.dest_lat ?? row.lat, row.dest_lng ?? row.lng)
    ? Number(row.dest_lat ?? row.lat)
    : null;
  const lng = isValidCoord(row.dest_lat ?? row.lat, row.dest_lng ?? row.lng)
    ? Number(row.dest_lng ?? row.lng)
    : null;
  const rawWeight = Number(row.weight_kg ?? row.weightKg ?? 0);
  const weightKg = Number.isFinite(rawWeight) && rawWeight > 0 ? Number(rawWeight.toFixed(2)) : 0;

  return {
    id: String(row.id),
    trackingNumber: String(row.tracking_number || row.trackingNumber || row.id),
    destinationAddress: destAddr,
    city,
    lat,
    lng,
    weightKg,
    dimensions: row.dimensions_cm ? String(row.dimensions_cm) : row.dimensions ? String(row.dimensions) : null,
    priority: String(row.priority || "Normal"),
    status: String(row.status || "picked_up"),
    createdAt: row.created_at ? String(row.created_at) : null,
    bookingId: row.booking_id ? String(row.booking_id) : null,
    routePlanId: row.route_plan_id ? String(row.route_plan_id) : null,
    tripId: row.trip_id ? String(row.trip_id) : null,
    driverId: row.driver_id ? String(row.driver_id) : null,
    driverName: row.driver_name ? String(row.driver_name) : null,
    vehicleId: row.vehicle_id ? String(row.vehicle_id) : null,
    recipientName: row.recipient_name ? String(row.recipient_name) : null,
    recipientPhone: row.recipient_phone ? String(row.recipient_phone) : null,
  };
}

function getMotorcycleConfigFromPolicy(
  policy: Awaited<ReturnType<typeof loadVehicleIncentivePolicy>>["policy"]
): MotorcycleOperationsConfig {
  return extractLegacyMotorcycleConfig(policy);
}

function resolveZoneCoordinatesForParcel(parcel: AutoAssignableParcel): { lat: number; lng: number } | null {
  if (isValidCoord(parcel.lat, parcel.lng)) {
    return { lat: Number(parcel.lat), lng: Number(parcel.lng) };
  }
  const area = extractBarangayArea(parcel.destinationAddress || "", parcel.city, null, null);
  const exactPreset = METRO_MANILA_BARANGAY_PRESETS.find((p) => p.areaKey === area.areaKey);
  if (exactPreset && exactPreset.lat !== null && exactPreset.lng !== null) {
    return { lat: exactPreset.lat, lng: exactPreset.lng };
  }
  const cityPreset = METRO_MANILA_BARANGAY_PRESETS.find(
    (p) => p.city.toLowerCase() === area.city.toLowerCase()
  );
  if (cityPreset && cityPreset.lat !== null && cityPreset.lng !== null) {
    return { lat: cityPreset.lat, lng: cityPreset.lng };
  }
  return null;
}

export async function loadAutoParcelAssignmentSettings(
  supabase: SupabaseClient
): Promise<{ settings: AutoParcelAssignmentSettings; rawDriverConfig: Record<string, unknown> }> {
  try {
    const { data, error } = await supabase
      .from("ftm_system_settings")
      .select("config")
      .eq("category", SETTINGS_CATEGORY)
      .maybeSingle();
    if (error || !data?.config || typeof data.config !== "object") {
      return { settings: { ...DEFAULT_AUTO_PARCEL_ASSIGNMENT_SETTINGS }, rawDriverConfig: {} };
    }
    const rawDriverConfig = data.config as Record<string, unknown>;
    return {
      settings: normalizeAutoAssignmentSettings(rawDriverConfig[SETTINGS_KEY]),
      rawDriverConfig,
    };
  } catch {
    return { settings: { ...DEFAULT_AUTO_PARCEL_ASSIGNMENT_SETTINGS }, rawDriverConfig: {} };
  }
}

export async function saveAutoParcelAssignmentSettings(
  supabase: SupabaseClient,
  patch: Partial<{
    enabled: boolean;
    maxDistanceKmFromZoneCentroid: number;
    respectPriorityOrder: boolean;
    autoSyncOnFreightImport: boolean;
    dailyParcelTarget: number;
    suggestedDailyParcelLimit: number;
    maxVeryHighDailyParcels: number;
    allowAutomaticReplenishment: boolean;
    driverId: string;
    designatedZones: unknown;
    lastRun: AutoParcelAssignmentLastRun | null;
  }>,
  actorId: string | null
): Promise<AutoParcelAssignmentSettings> {
  const [{ settings: current, rawDriverConfig }, { policy }] = await Promise.all([
    loadAutoParcelAssignmentSettings(supabase),
    loadVehicleIncentivePolicy(supabase),
  ]);
  const mcConfig = getMotorcycleConfigFromPolicy(policy);
  const maxAreas = mcConfig.maxAreasPerDriverPerDay || 2;
  const maxNearbyKm = Math.max(5.5, mcConfig.maxAreaRadiusKm * 1.75);

  const nextDriverZones: Record<string, DriverDesignatedZone[]> = {
    ...current.driverDesignatedZones,
  };

  if (patch.driverId !== undefined) {
    const targetDriverId = String(patch.driverId || "").trim();
    if (!targetDriverId) throw new Error("driverId is required when updating designated zones.");
    const checked = normalizeDriverDesignatedZones(patch.designatedZones ?? [], maxAreas, maxNearbyKm);
    if (!checked.valid) {
      throw Object.assign(new Error(checked.error), { status: 400 });
    }
    if (checked.zones.length === 0) {
      delete nextDriverZones[targetDriverId];
    } else {
      nextDriverZones[targetDriverId] = checked.zones;
    }

    // Best-effort mirror to ftm_motorcycle_area_assignments if migrated
    try {
      const designated = await getActiveDesignatedVehicles(supabase).catch(() => ({
        byDriverId: new Map(),
      }));
      const dv = designated.byDriverId.get(targetDriverId);
      const { error: mirrorErr } = await supabase.from("ftm_motorcycle_area_assignments").upsert(
        {
          assignment_date: todayManilaDateKey(),
          driver_id: targetDriverId,
          vehicle_id: dv?.vehicleId ?? null,
          assigned_areas: checked.zones.map((z) => ({
            areaKey: z.areaKey,
            barangay: z.barangay,
            city: z.city,
            label: z.label,
            lat: z.lat,
            lng: z.lng,
          })),
          notes: "Predefined motorcycle driver designated zone(s)",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "assignment_date,driver_id" }
      );
      if (mirrorErr && !isMissingTableError(mirrorErr)) {
        console.warn("[ftmAutoParcelAssignment] Zone mirror warning:", mirrorErr.message);
      }
    } catch {
      // Non-blocking
    }
  }

  const maxDistRaw =
    patch.maxDistanceKmFromZoneCentroid !== undefined
      ? Number(patch.maxDistanceKmFromZoneCentroid)
      : current.maxDistanceKmFromZoneCentroid;
  const maxDistanceKmFromZoneCentroid =
    Number.isFinite(maxDistRaw) && maxDistRaw >= 0.5 && maxDistRaw <= 15
      ? Number(maxDistRaw.toFixed(2))
      : current.maxDistanceKmFromZoneCentroid;

  let dailyParcelTarget = current.dailyParcelTarget;
  let suggestedDailyParcelLimit = current.suggestedDailyParcelLimit;
  let maxVeryHighDailyParcels = current.maxVeryHighDailyParcels;
  if (
    patch.dailyParcelTarget !== undefined ||
    patch.suggestedDailyParcelLimit !== undefined ||
    patch.maxVeryHighDailyParcels !== undefined
  ) {
    const check = validateMotorcycleDailyTargets({
      dailyParcelTarget: patch.dailyParcelTarget ?? current.dailyParcelTarget,
      suggestedDailyParcelLimit: patch.suggestedDailyParcelLimit ?? current.suggestedDailyParcelLimit,
      maxVeryHighDailyParcels: patch.maxVeryHighDailyParcels ?? current.maxVeryHighDailyParcels,
    });
    if (!check.valid) {
      throw Object.assign(new Error(check.error), { status: 400 });
    }
    dailyParcelTarget = check.normalized.dailyParcelTarget;
    suggestedDailyParcelLimit = check.normalized.suggestedDailyParcelLimit;
    maxVeryHighDailyParcels = check.normalized.maxVeryHighDailyParcels;
  }

  const updated: AutoParcelAssignmentSettings = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
    maxDistanceKmFromZoneCentroid,
    respectPriorityOrder:
      patch.respectPriorityOrder !== undefined
        ? Boolean(patch.respectPriorityOrder)
        : current.respectPriorityOrder,
    autoSyncOnFreightImport:
      patch.autoSyncOnFreightImport !== undefined
        ? Boolean(patch.autoSyncOnFreightImport)
        : current.autoSyncOnFreightImport,
    dailyParcelTarget,
    suggestedDailyParcelLimit,
    maxVeryHighDailyParcels,
    allowAutomaticReplenishment:
      patch.allowAutomaticReplenishment !== undefined
        ? Boolean(patch.allowAutomaticReplenishment)
        : current.allowAutomaticReplenishment,
    driverDesignatedZones: nextDriverZones,
    updatedAt: new Date().toISOString(),
    updatedBy: actorId,
    lastRun: patch.lastRun !== undefined ? patch.lastRun : current.lastRun ?? null,
  };

  const nextConfig = {
    ...rawDriverConfig,
    [SETTINGS_KEY]: updated,
  };

  if (actorId) {
    const rpcRes = await supabase.rpc("ftm_save_system_setting", {
      p_category: SETTINGS_CATEGORY,
      p_config: nextConfig,
      p_actor_id: actorId,
    });
    if (rpcRes.error) {
      const { error: upsertErr } = await supabase.from("ftm_system_settings").upsert(
        {
          category: SETTINGS_CATEGORY,
          config: nextConfig,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "category" }
      );
      if (upsertErr) {
        throw new Error(upsertErr.message || rpcRes.error.message || "Unable to save auto-assignment settings.");
      }
    }
  } else {
    const { error: upsertErr } = await supabase.from("ftm_system_settings").upsert(
      {
        category: SETTINGS_CATEGORY,
        config: nextConfig,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "category" }
    );
    if (upsertErr) {
      throw new Error(upsertErr.message || "Unable to save auto-assignment settings.");
    }
  }

  return updated;
}

export type AutoAssignedParcelMeta = {
  parcelId: string;
  trackingNumber: string;
  assignmentStatus: "auto_assigned" | "assigned" | "unassigned";
  autoAssigned: boolean;
  solverEngine: string | null;
  driverId: string | null;
  driverName: string | null;
  vehicleId: string | null;
  vehiclePlate: string | null;
  vehicleType: string | null;
  vehicleCategory: string | null;
  designatedZones: DriverDesignatedZone[];
  bookingId: string | null;
  routePlanId: string | null;
  tripId: string | null;
  distanceSavedKm: number | null;
  fuelSavedLiters: number | null;
  unassignedReasonCode?: UnassignedParcelDecision["reasonCode"] | null;
  unassignedReason?: string | null;
  zoneOverrideReason?: string | null;
};

export type AutoParcelAssignmentSnapshot = {
  enabled: boolean;
  settings: AutoParcelAssignmentSettings;
  motorcycleConfig: {
    maxAreasPerDriverPerDay: number;
    maxBatchWeightKg: number;
    maxPackageDimensionCm: number;
    maxWorkingHoursPerDay: number;
    maxAreaRadiusKm: number;
  };
  driverProfiles: Array<
    DriverZoneCandidate & {
      email: string | null;
      vehiclePlate: string | null;
      vehicleType: string | null;
      vehicleCategory: string | null;
    }
  >;
  motorcycleDriverProfiles: DriverZoneCandidate[];
  parcelAssignments: Record<string, AutoAssignedParcelMeta>;
  unassignedQueue: UnassignedParcelDecision[];
  availableZones: DriverDesignatedZone[];
  summary: {
    totalFreightParcels: number;
    autoAssignedCount: number;
    manualAssignedCount: number;
    unassignedQueueCount: number;
    configuredMotorcycleDrivers: number;
    availableMotorcycleDrivers: number;
  };
  lastRun: AutoParcelAssignmentLastRun | null;
};

async function loadAssignmentContext(supabase: SupabaseClient) {
  const parcelDb = createFtmOwnedParcelClient() || supabase;
  const todayKey = todayManilaDateKey();

  const [
    { settings },
    { policy },
    designated,
    driversRes,
    vehiclesRes,
    tripsRes,
    parcelsRes,
    routePlansRes,
    bookingsRes,
    couriers,
  ] = await Promise.all([
    loadAutoParcelAssignmentSettings(supabase),
    loadVehicleIncentivePolicy(supabase),
    getActiveDesignatedVehicles(supabase).catch(() => ({
      links: [],
      byDriverId: new Map(),
      byVehicleId: new Map(),
    })),
    supabase.from("users").select("id, full_name, email, role, is_active, courier_id").eq("role", "driver"),
    supabase.from("vehicles").select("*"),
    supabase.from("trips").select("*"),
    parcelDb.from("parcels").select("*").ilike("id", "FRT-%").order("created_at", { ascending: false }).limit(500),
    supabase.from("route_plans").select("*").order("created_at", { ascending: false }).limit(300),
    supabase.from("bookings").select("id, route_plan_id, driver_id, driver_name, vehicle_id, vehicle_plate, cargo_description, special_instructions, status").limit(300),
    getAirshipCouriers(supabase).catch(() => []),
  ]);

  const mcConfig = getMotorcycleConfigFromPolicy(policy);
  const courierIds = new Set(couriers.map((c) => c.id));
  const defaultCourierId = couriers[0]?.id || null;

  const vehiclesById = new Map<string, Record<string, unknown>>();
  for (const v of vehiclesRes.data || []) {
    vehiclesById.set(String(v.id), v as Record<string, unknown>);
  }

  const activeTripByDriver = new Map<string, Record<string, unknown>>();
  const activeTripByVehicle = new Map<string, Record<string, unknown>>();
  for (const t of tripsRes.data || []) {
    const trip = t as Record<string, unknown>;
    if (!isActiveTripRow(trip)) continue;
    if (trip.driver_id) activeTripByDriver.set(String(trip.driver_id), trip);
    if (trip.vehicle_id) activeTripByVehicle.set(String(trip.vehicle_id), trip);
  }

  const routePlanById = new Map<string, Record<string, unknown>>();
  const parcelToRoutePlan = new Map<string, Record<string, unknown>>();
  const parcelToDriverFromPlan = new Map<string, { driverId: string | null; vehicleId: string | null; routePlanId: string }>();

  for (const rp of routePlansRes.data || []) {
    const plan = rp as Record<string, unknown>;
    const rpId = String(plan.id);
    routePlanById.set(rpId, plan);
    const status = String(plan.status || "").toLowerCase();
    if (["cancelled", "canceled", "failed"].includes(status)) continue;
    const details = (plan.route_details && typeof plan.route_details === "object"
      ? plan.route_details
      : {}) as Record<string, unknown>;
    const includedIds = Array.isArray(details.included_parcel_ids)
      ? details.included_parcel_ids.map(String)
      : Array.isArray(details.parcel_ids)
        ? details.parcel_ids.map(String)
        : [];
    for (const pid of includedIds) {
      if (!parcelToRoutePlan.has(pid)) {
        parcelToRoutePlan.set(pid, plan);
        parcelToDriverFromPlan.set(pid, {
          driverId: plan.driver_id ? String(plan.driver_id) : null,
          vehicleId: plan.vehicle_id ? String(plan.vehicle_id) : null,
          routePlanId: rpId,
        });
      }
    }
  }

  const bookingById = new Map<string, Record<string, unknown>>();
  const bookingByRoutePlanId = new Map<string, Record<string, unknown>>();
  for (const b of bookingsRes.data || []) {
    const booking = b as Record<string, unknown>;
    bookingById.set(String(booking.id), booking);
    if (booking.route_plan_id) bookingByRoutePlanId.set(String(booking.route_plan_id), booking);
  }

  const parcelRows = (parcelsRes.data || []) as Array<Record<string, unknown>>;
  const todayCompletedByDriver = new Map<string, number>();
  const todayAssignedByDriver = new Map<string, number>();

  for (const p of parcelRows) {
    const dId = p.driver_id ? String(p.driver_id) : parcelToDriverFromPlan.get(String(p.id))?.driverId || null;
    if (!dId) continue;
    const status = String(p.status || "").toLowerCase();
    const updatedKey = toManilaDateKey(p.updated_at || p.created_at);
    if (status === "delivered" && updatedKey === todayKey) {
      todayCompletedByDriver.set(dId, (todayCompletedByDriver.get(dId) || 0) + 1);
    } else if (!["delivered", "cancelled", "canceled", "returned"].includes(status)) {
      todayAssignedByDriver.set(dId, (todayAssignedByDriver.get(dId) || 0) + 1);
    }
  }

  const driverCandidates: Array<
    DriverZoneCandidate & {
      email: string | null;
      vehiclePlate: string | null;
      vehicleType: string | null;
      vehicleCategory: string | null;
    }
  > = [];

  for (const rawDriver of driversRes.data || []) {
    const d = rawDriver as Record<string, unknown>;
    const driverId = String(d.id);
    if (courierIds.size > 0 && d.courier_id && !courierIds.has(String(d.courier_id))) {
      continue;
    }
    const dvLink = designated.byDriverId.get(driverId);
    const vehicleRow = dvLink ? vehiclesById.get(dvLink.vehicleId) : null;
    const vehicleCategory = vehicleRow
      ? classifyVehicleCategory(String(vehicleRow.vehicle_type || ""))
      : null;
    const vActiveTrip = vehicleRow ? activeTripByVehicle.get(String(vehicleRow.id)) : null;
    const dActiveTrip = activeTripByDriver.get(driverId);
    const activeTrip = dActiveTrip || vActiveTrip || null;
    const designatedZones = settings.driverDesignatedZones[driverId] || [];

    const assignedCount = todayAssignedByDriver.get(driverId) || 0;
    const completedCount = todayCompletedByDriver.get(driverId) || 0;

    driverCandidates.push({
      driverId,
      driverName: String(d.full_name || d.email || driverId),
      email: d.email ? String(d.email) : null,
      courierId: d.courier_id ? String(d.courier_id) : defaultCourierId,
      isActive: d.is_active !== false,
      hasActiveTrip: Boolean(activeTrip),
      activeTripId: activeTrip ? String(activeTrip.id) : null,
      designatedVehicle: vehicleRow
        ? {
            id: String(vehicleRow.id),
            plateNumber: String(vehicleRow.plate_number || vehicleRow.id),
            vehicleType: String(vehicleRow.vehicle_type || "Vehicle"),
            vehicleCategory: vehicleCategory || "motorcycle",
            capacityKg: Number(vehicleRow.capacity_kg || (vehicleCategory === "motorcycle" ? mcConfig.maxBatchWeightKg : 500)),
            fuelEfficiencyKmPerL:
              Number.isFinite(Number(vehicleRow.fuel_efficiency)) && Number(vehicleRow.fuel_efficiency) > 0
                ? Number(vehicleRow.fuel_efficiency)
                : vehicleCategory === "motorcycle"
                  ? DEFAULT_MC_FUEL_EFFICIENCY_KM_PER_L
                  : null,
            isAvailable: !isUnavailableVehicle(vehicleRow) && !vActiveTrip,
          }
        : null,
      designatedZones,
      todayCompletedParcels: completedCount,
      todayAssignedParcels: assignedCount,
      todayEstimatedMinutes: (completedCount + assignedCount) * mcConfig.estimatedMinutesPerStop,
      vehiclePlate: vehicleRow ? String(vehicleRow.plate_number || vehicleRow.id) : null,
      vehicleType: vehicleRow ? String(vehicleRow.vehicle_type || "Vehicle") : null,
      vehicleCategory,
    });
  }

  return {
    parcelDb,
    settings,
    mcConfig,
    defaultCourierId,
    driverCandidates,
    vehiclesById,
    designated,
    parcelRows,
    routePlanById,
    parcelToRoutePlan,
    bookingById,
    bookingByRoutePlanId,
    activeTripByDriver,
    activeTripByVehicle,
  };
}

export async function getAutoParcelAssignmentSnapshot(
  supabase: SupabaseClient
): Promise<AutoParcelAssignmentSnapshot> {
  const ctx = await loadAssignmentContext(supabase);

  const driverById = new Map(ctx.driverCandidates.map((d) => [d.driverId, d]));
  const parcels: AutoAssignableParcel[] = ctx.parcelRows.map((row) => {
    const base = toAutoAssignableParcel(row);
    const rp = base.routePlanId
      ? ctx.routePlanById.get(base.routePlanId)
      : ctx.parcelToRoutePlan.get(base.id);
    if (rp && !base.routePlanId) base.routePlanId = String(rp.id);
    if (rp && !base.driverId && rp.driver_id) base.driverId = String(rp.driver_id);
    if (rp && !base.vehicleId && rp.vehicle_id) base.vehicleId = String(rp.vehicle_id);
    if (rp && !base.tripId && rp.trip_id) base.tripId = String(rp.trip_id);
    const booking = base.bookingId
      ? ctx.bookingById.get(base.bookingId)
      : base.routePlanId
        ? ctx.bookingByRoutePlanId.get(base.routePlanId)
        : undefined;
    if (booking && !base.bookingId) base.bookingId = String(booking.id);
    if (booking && !base.driverId && booking.driver_id) base.driverId = String(booking.driver_id);
    if (booking && !base.vehicleId && booking.vehicle_id) base.vehicleId = String(booking.vehicle_id);
    return base;
  });

  // Preview matching on currently unassigned, non-terminal parcels
  const activeParcels = parcels.filter(
    (p) => !["delivered", "cancelled", "canceled", "returned"].includes(String(p.status || "").toLowerCase())
  );
  const dryRun = planAutomaticParcelAssignments(
    activeParcels,
    ctx.driverCandidates,
    ctx.settings,
    ctx.mcConfig
  );
  const unassignedByParcelId = new Map(dryRun.unassigned.map((u) => [u.parcelId, u]));

  const parcelAssignments: Record<string, AutoAssignedParcelMeta> = {};
  let autoAssignedCount = 0;
  let manualAssignedCount = 0;

  for (const p of parcels) {
    const rp = p.routePlanId ? ctx.routePlanById.get(p.routePlanId) : ctx.parcelToRoutePlan.get(p.id);
    const rpDetails = (rp?.route_details && typeof rp.route_details === "object"
      ? rp.route_details
      : {}) as Record<string, unknown>;
    const rpOpt = (rp?.optimization_result && typeof rp.optimization_result === "object"
      ? rp.optimization_result
      : {}) as Record<string, unknown>;
    const isAutoAssigned = Boolean(rpDetails.auto_assigned);
    const isAssigned = Boolean(p.driverId || p.bookingId || p.tripId || p.routePlanId);
    const driver = p.driverId ? driverById.get(p.driverId) : undefined;
    const vehicleRow = p.vehicleId
      ? ctx.vehiclesById.get(p.vehicleId)
      : driver?.designatedVehicle
        ? ctx.vehiclesById.get(driver.designatedVehicle.id)
        : undefined;
    const vehicleCategory = vehicleRow
      ? classifyVehicleCategory(String(vehicleRow.vehicle_type || ""))
      : driver?.vehicleCategory ?? null;
    const unassignedDecision = !isAssigned ? unassignedByParcelId.get(p.id) : undefined;

    if (isAssigned) {
      if (isAutoAssigned) autoAssignedCount += 1;
      else manualAssignedCount += 1;
    }

    parcelAssignments[p.id] = {
      parcelId: p.id,
      trackingNumber: p.trackingNumber,
      assignmentStatus: isAutoAssigned ? "auto_assigned" : isAssigned ? "assigned" : "unassigned",
      autoAssigned: isAutoAssigned,
      solverEngine: rpOpt.engine ? String(rpOpt.engine) : rp?.generated_by ? String(rp.generated_by) : null,
      driverId: p.driverId || null,
      driverName: p.driverName || driver?.driverName || null,
      vehicleId: p.vehicleId || driver?.designatedVehicle?.id || null,
      vehiclePlate: vehicleRow ? String(vehicleRow.plate_number || vehicleRow.id) : driver?.vehiclePlate || null,
      vehicleType: vehicleRow ? String(vehicleRow.vehicle_type || "Vehicle") : driver?.vehicleType || null,
      vehicleCategory,
      designatedZones: driver?.designatedZones || [],
      bookingId: p.bookingId || null,
      routePlanId: p.routePlanId || null,
      tripId: p.tripId || null,
      distanceSavedKm: rp?.distance_saved_km != null ? Number(rp.distance_saved_km) : null,
      fuelSavedLiters: rp?.fuel_saved_liters != null ? Number(rp.fuel_saved_liters) : null,
      unassignedReasonCode: unassignedDecision?.reasonCode || null,
      unassignedReason: unassignedDecision?.reason || null,
      zoneOverrideReason: rpDetails.zone_override_reason ? String(rpDetails.zone_override_reason) : null,
    };
  }

  // Build available zone suggestions from presets + live Freight parcel barangays
  const zoneMap = new Map<string, DriverDesignatedZone>();
  for (const preset of METRO_MANILA_BARANGAY_PRESETS) {
    zoneMap.set(preset.areaKey, preset);
  }
  for (const p of parcels) {
    const area = extractBarangayArea(p.destinationAddress || "", p.city, p.lat, p.lng);
    if (!area.areaKey) continue;
    const existing = zoneMap.get(area.areaKey);
    if (!existing) {
      zoneMap.set(area.areaKey, {
        areaKey: area.areaKey,
        barangay: area.barangay,
        city: area.city,
        label: area.label,
        lat: p.lat,
        lng: p.lng,
      });
    } else if (existing.lat === null && p.lat !== null && p.lng !== null) {
      existing.lat = p.lat;
      existing.lng = p.lng;
    }
  }

  const motorcycleDriverProfiles = ctx.driverCandidates.filter(
    (d) => d.designatedVehicle?.vehicleCategory === "motorcycle"
  );

  return {
    enabled: ctx.settings.enabled,
    settings: ctx.settings,
    motorcycleConfig: {
      maxAreasPerDriverPerDay: ctx.mcConfig.maxAreasPerDriverPerDay,
      maxBatchWeightKg: ctx.mcConfig.maxBatchWeightKg,
      maxPackageDimensionCm: ctx.mcConfig.maxPackageDimensionCm,
      maxWorkingHoursPerDay: ctx.mcConfig.maxWorkingHoursPerDay,
      maxAreaRadiusKm: ctx.mcConfig.maxAreaRadiusKm,
    },
    driverProfiles: ctx.driverCandidates,
    motorcycleDriverProfiles,
    parcelAssignments,
    unassignedQueue: dryRun.unassigned,
    availableZones: Array.from(zoneMap.values()).sort((a, b) => a.label.localeCompare(b.label)),
    summary: {
      totalFreightParcels: activeParcels.length,
      autoAssignedCount,
      manualAssignedCount,
      unassignedQueueCount: dryRun.unassigned.length,
      configuredMotorcycleDrivers: motorcycleDriverProfiles.filter((d) => d.designatedZones.length > 0).length,
      availableMotorcycleDrivers: motorcycleDriverProfiles.filter(
        (d) => d.isActive && !d.hasActiveTrip && d.designatedVehicle?.isAvailable && d.designatedZones.length > 0
      ).length,
    },
    lastRun: ctx.settings.lastRun ?? null,
  };
}

async function optimizeBatchWithOrTools(
  parcels: AutoAssignableParcel[],
  vehicleCapacityKg: number,
  fuelEfficiencyKmPerL: number
): Promise<{
  orderedParcels: AutoAssignableParcel[];
  engine: "or-tools" | "heuristic-fallback";
  distanceSource: "osrm-road-distance" | "estimated";
  baselineDistanceKm: number;
  optimizedDistanceKm: number;
  baselineDurationMin: number;
  optimizedDurationMin: number;
  distanceSavedKm: number;
  baselineFuelLiters: number;
  optimizedFuelLiters: number;
  fuelSavedLiters: number;
  polyline: Array<{ lat: number; lng: number }> | null;
  solverWarning: string | null;
}> {
  const hub = { ...MOTORCYCLE_HUB_FALLBACK };
  const stopsWithCoords = parcels.map((p) => {
    const resolved = resolveZoneCoordinatesForParcel(p) || hub;
    return {
      parcel: p,
      lat: resolved.lat,
      lng: resolved.lng,
    };
  });

  const stopPoints = stopsWithCoords.map((s) => ({ lat: s.lat, lng: s.lng }));
  const osrmMatrix =
    stopPoints.length >= 1
      ? await fetchOsrmCostMatrix(hub, hub, stopPoints)
      : null;

  const optimizerStops: OptimizeStop[] = stopsWithCoords.map((s) => ({
    id: s.parcel.id,
    lat: s.lat,
    lng: s.lng,
    name: s.parcel.destinationAddress || s.parcel.trackingNumber,
    label: s.parcel.trackingNumber,
    kind: "delivery",
    weightKg: s.parcel.weightKg,
    serviceTimeMinutes: 6,
  }));

  const payload: OptimizeRequest = {
    origin: hub,
    originLabel: HUB_LABEL,
    destination: hub,
    stops: optimizerStops,
    vehicleCount: 1,
    vehicleCapacityKg: vehicleCapacityKg > 0 ? vehicleCapacityKg : 25,
    availableVehicles: [
      {
        id: "motorcycle-1",
        capacityKg: vehicleCapacityKg > 0 ? vehicleCapacityKg : 25,
        fuelEfficiencyKmPerL,
      },
    ],
    fuelEfficiencyKmPerL,
    optimizationMode: "fuel",
    ...(osrmMatrix
      ? {
          distanceMatrix: osrmMatrix.distanceMatrix,
          durationMatrix: osrmMatrix.durationMatrix,
        }
      : {}),
  };

  let engine: "or-tools" | "heuristic-fallback" = "or-tools";
  let orderedIds: string[] = parcels.map((p) => p.id);
  let optimizedDistanceKm = 0;
  let optimizedDurationMin = 0;
  let solverWarning: string | null = null;

  if (stopsWithCoords.length <= 1) {
    orderedIds = parcels.map((p) => p.id);
    if (osrmMatrix) {
      optimizedDistanceKm = Number(
        (
          ((osrmMatrix.distanceMatrix[0]?.[1] ?? 0) + (osrmMatrix.distanceMatrix[1]?.[2] ?? 0)) *
          1.609344
        ).toFixed(2)
      );
      optimizedDurationMin = Number(
        ((osrmMatrix.durationMatrix[0]?.[1] ?? 0) + (osrmMatrix.durationMatrix[1]?.[2] ?? 0)).toFixed(1)
      );
    }
  } else {
    try {
      const solved = await runFtmPythonOptimizer(payload);
      orderedIds = solved.orderedStopIds;
      optimizedDistanceKm = Number((solved.distanceMi * 1.609344).toFixed(2));
      optimizedDurationMin = Number(solved.etaMinutes.toFixed(1));
      engine = "or-tools";
    } catch (err) {
      solverWarning = err instanceof Error ? err.message : String(err);
      console.warn("[ftmAutoParcelAssignment] Python OR-Tools unavailable; using honest heuristic fallback:", solverWarning);
      const fallback = solveHeuristic(hub, hub, optimizerStops, {
        vehicleCount: 1,
        vehicleCapacityKg: payload.vehicleCapacityKg,
        fuelEfficiencyKmPerL,
        optimizationMode: "fuel",
        ...(osrmMatrix ? { distanceMatrix: osrmMatrix.distanceMatrix, durationMatrix: osrmMatrix.durationMatrix } : {}),
      });
      orderedIds = fallback.orderedStopIds;
      optimizedDistanceKm = Number((fallback.distanceMi * 1.609344).toFixed(2));
      optimizedDurationMin = Number(fallback.etaMinutes.toFixed(1));
      engine = "heuristic-fallback";
    }
  }

  const parcelById = new Map(parcels.map((p) => [p.id, p]));
  const orderedParcels = orderedIds
    .map((id) => parcelById.get(id))
    .filter((p): p is AutoAssignableParcel => Boolean(p));
  for (const p of parcels) {
    if (!orderedParcels.some((op) => op.id === p.id)) orderedParcels.push(p);
  }

  let baselineDistanceKm = optimizedDistanceKm;
  let baselineDurationMin = optimizedDurationMin;
  if (osrmMatrix && stopsWithCoords.length >= 1) {
    const seq = [0, ...stopsWithCoords.map((_, idx) => idx + 1), stopsWithCoords.length + 1];
    let bMi = 0;
    let bMin = 0;
    for (let i = 0; i < seq.length - 1; i += 1) {
      bMi += osrmMatrix.distanceMatrix[seq[i]!]?.[seq[i + 1]!] ?? 0;
      bMin += osrmMatrix.durationMatrix[seq[i]!]?.[seq[i + 1]!] ?? 0;
    }
    baselineDistanceKm = Number((bMi * 1.609344).toFixed(2));
    baselineDurationMin = Number(bMin.toFixed(1));
  }

  const orderedPoints = orderedParcels.map((p) => resolveZoneCoordinatesForParcel(p) || hub);
  const geometry = await fetchOsrmRouteGeometry(hub, hub, orderedPoints).catch(() => null);
  if (geometry && (!optimizedDistanceKm || optimizedDistanceKm <= 0)) {
    const legKm = geometry.legPolylines.reduce((sum, leg) => sum + (leg.distanceKm || 0), 0);
    const legMin = geometry.legPolylines.reduce((sum, leg) => sum + (leg.etaMinutes || 0), 0);
    if (legKm > 0) optimizedDistanceKm = Number(legKm.toFixed(2));
    if (legMin > 0) optimizedDurationMin = Number(legMin.toFixed(1));
  }

  const distanceSavedKm = Number(Math.max(0, baselineDistanceKm - optimizedDistanceKm).toFixed(2));
  const eff = fuelEfficiencyKmPerL > 0 ? fuelEfficiencyKmPerL : DEFAULT_MC_FUEL_EFFICIENCY_KM_PER_L;
  const baselineFuelLiters = Number((baselineDistanceKm / eff).toFixed(3));
  const optimizedFuelLiters = Number((optimizedDistanceKm / eff).toFixed(3));
  const fuelSavedLiters = Number(Math.max(0, baselineFuelLiters - optimizedFuelLiters).toFixed(3));

  return {
    orderedParcels,
    engine,
    distanceSource: osrmMatrix ? "osrm-road-distance" : "estimated",
    baselineDistanceKm,
    optimizedDistanceKm,
    baselineDurationMin,
    optimizedDurationMin,
    distanceSavedKm,
    baselineFuelLiters,
    optimizedFuelLiters,
    fuelSavedLiters,
    polyline: geometry?.polyline ?? null,
    solverWarning,
  };
}

async function updateParcelsSafely(
  parcelDb: SupabaseClient,
  parcelIds: string[],
  updates: {
    status: string;
    booking_id: string | null;
    trip_id: string | null;
    route_plan_id: string | null;
    driver_id: string | null;
    driver_name: string | null;
    vehicle_id: string | null;
  }
) {
  let result = await parcelDb.from("parcels").update(updates).in("id", parcelIds);
  if (result.error && /column .* does not exist|schema cache/i.test(result.error.message)) {
    const slim: Record<string, unknown> = { status: updates.status };
    if (!/booking_id/i.test(result.error.message)) slim.booking_id = updates.booking_id;
    if (!/trip_id/i.test(result.error.message)) slim.trip_id = updates.trip_id;
    if (!/route_plan_id/i.test(result.error.message)) slim.route_plan_id = updates.route_plan_id;
    result = await parcelDb.from("parcels").update(slim).in("id", parcelIds);
  }
  if (result.error && /invalid input value|status.*constraint|check constraint/i.test(result.error.message)) {
    const fallbackStatus = updates.status === "booked" ? "picked_up" : updates.status;
    result = await parcelDb
      .from("parcels")
      .update({ ...updates, status: fallbackStatus })
      .in("id", parcelIds);
  }
  if (result.error) {
    console.warn("[ftmAutoParcelAssignment] Parcel update warning:", result.error.message);
  }
}

async function createRouteBookingTripAndAssign(
  supabase: SupabaseClient,
  parcelDb: SupabaseClient,
  params: {
    driverId: string;
    driverName: string;
    vehicleId: string;
    vehiclePlate: string;
    vehicleType: string;
    vehicleCapacityKg: number;
    fuelEfficiencyKmPerL: number;
    courierId: string;
    designatedZones: DriverDesignatedZone[];
    orderedParcels: AutoAssignableParcel[];
    autoAssigned: boolean;
    triggeredBy: string;
    actorId: string | null;
    zoneOverrideReason?: string | null;
    optimization: Awaited<ReturnType<typeof optimizeBatchWithOrTools>>;
  }
): Promise<{
  routePlanId: string;
  bookingId: string;
  tripId: string;
  parcelIds: string[];
}> {
  const hub = { ...MOTORCYCLE_HUB_FALLBACK };
  const parcelIds = params.orderedParcels.map((p) => p.id);
  const totalWeightKg = Number(
    params.orderedParcels.reduce((sum, p) => sum + (Number(p.weightKg) || 0), 0).toFixed(2)
  );
  const stops = params.orderedParcels.map((p, idx) => {
    const coords = resolveZoneCoordinatesForParcel(p) || hub;
    return {
      id: p.id,
      sequence: idx + 1,
      parcelId: p.id,
      trackingNumber: p.trackingNumber,
      name: p.destinationAddress || p.trackingNumber,
      address: p.destinationAddress || p.trackingNumber,
      lat: coords.lat,
      lng: coords.lng,
      weightKg: p.weightKg,
      priority: p.priority,
      recipientName: p.recipientName || null,
      recipientPhone: p.recipientPhone || null,
    };
  });
  const finalStop = stops[stops.length - 1]!;
  const areaLabels = Array.from(
    new Set(
      params.orderedParcels.map((p) => extractBarangayArea(p.destinationAddress || "", p.city, p.lat, p.lng).label)
    )
  );
  const batchSuffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const idempotencyKey = createRoutePlanIdempotencyKey(
    AIRSHIP_COURIER_NAME,
    stops,
    [...parcelIds, batchSuffix]
  );

  const routePayload = prepareRoutePlanPayload(
    {
      name: params.autoAssigned
        ? `Auto-Assigned: ${params.driverName} (${areaLabels.slice(0, 2).join(", ")})`
        : `Reassigned: ${params.driverName} (${finalStop.trackingNumber})`,
      route_type: "Business Parcel",
      vehicle_type: params.vehicleType,
      courier: AIRSHIP_COURIER_NAME,
      courier_id: params.courierId,
      pickup_location: HUB_LABEL,
      pickup_latitude: hub.lat,
      pickup_longitude: hub.lng,
      vehicle_id: params.vehicleId,
      driver_id: params.driverId,
      vehicle_info: {
        id: params.vehicleId,
        plate: params.vehiclePlate,
        vehicleType: params.vehicleType,
        capacityKg: params.vehicleCapacityKg,
        fuelEfficiencyKmPerL: params.fuelEfficiencyKmPerL,
        courierId: params.courierId,
      },
      driver_info: {
        id: params.driverId,
        name: params.driverName,
        courierId: params.courierId,
        designatedZones: params.designatedZones,
      },
      status: "assigned",
      created_by: params.actorId,
      route_details: {
        workflow_mode: "motorcycle_last_mile",
        auto_assigned: params.autoAssigned,
        auto_assignment_triggered_by: params.triggeredBy,
        designated_zones: params.designatedZones,
        designated_barangays: params.designatedZones,
        matched_areas: areaLabels,
        included_parcel_ids: parcelIds,
        transport_purpose: "business_parcel",
        priority: params.orderedParcels[0]?.priority || "Normal",
        zone_override_reason: params.zoneOverrideReason || null,
        origin: { name: HUB_LABEL, address: HUB_LABEL, lat: hub.lat, lng: hub.lng },
        stops,
      },
      route_geojson: params.optimization.polyline
        ? {
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                properties: {
                  engine: params.optimization.engine,
                  distanceSource: params.optimization.distanceSource,
                  distanceSavedKm: params.optimization.distanceSavedKm,
                },
                geometry: {
                  type: "LineString",
                  coordinates: params.optimization.polyline.map((pt) => [pt.lng, pt.lat]),
                },
              },
            ],
          }
        : undefined,
    },
    {
      idempotency_key: idempotencyKey,
      order: parcelIds,
      stop_sequence: {
        baseline: params.orderedParcels.map((p) => p.id),
        optimized: [
          { kind: "hub", name: HUB_LABEL, address: HUB_LABEL, lat: hub.lat, lng: hub.lng },
          ...stops,
        ],
        optimizedStopIds: parcelIds,
      },
      route_geometry: params.optimization.polyline
        ? {
            type: "LineString",
            coordinates: params.optimization.polyline.map((pt) => [pt.lng, pt.lat]),
          }
        : null,
      baseline_distance_km: params.optimization.baselineDistanceKm,
      baseline_duration_min: params.optimization.baselineDurationMin,
      optimized_distance_km: params.optimization.optimizedDistanceKm,
      optimized_duration_min: params.optimization.optimizedDurationMin,
      distance_km: params.optimization.optimizedDistanceKm,
      duration_min: params.optimization.optimizedDurationMin,
      distance_saved_km: params.optimization.distanceSavedKm,
      fuel_efficiency_km_per_l: params.fuelEfficiencyKmPerL,
      baseline_fuel_liters: params.optimization.baselineFuelLiters,
      optimized_fuel_liters: params.optimization.optimizedFuelLiters,
      fuel_saved_liters: params.optimization.fuelSavedLiters,
      solver:
        params.optimization.engine === "or-tools"
          ? "OR-Tools (Auto-Assign)"
          : "Heuristic Fallback (Auto-Assign)",
      optimization_result: {
        engine: params.optimization.engine,
        distanceSource: params.optimization.distanceSource,
        orderedStopIds: parcelIds,
        baselineDistanceKm: params.optimization.baselineDistanceKm,
        optimizedDistanceKm: params.optimization.optimizedDistanceKm,
        distanceSavedKm: params.optimization.distanceSavedKm,
        fuelSavedLiters: params.optimization.fuelSavedLiters,
        solverWarning: params.optimization.solverWarning,
      },
    },
    stops
  );

  const rpRes = await upsertRoutePlan(supabase, routePayload);
  if (rpRes.error || !rpRes.data?.id) {
    throw new Error(`Unable to save route plan: ${rpRes.error?.message || "No ID returned"}`);
  }
  const routePlanId = String(rpRes.data.id);
  const bookingId = `BK-${routePlanId}`;
  const tripId = `TRIP-${bookingId}`;
  const nowIso = new Date().toISOString();

  const overrideNote = params.zoneOverrideReason
    ? `ZONE_OVERRIDE: ${params.zoneOverrideReason}`
    : null;

  const { error: bookingErr } = await supabase.from("bookings").insert({
    id: bookingId,
    route_plan_id: routePlanId,
    booking_type: "Business Parcel",
    courier: AIRSHIP_COURIER_NAME,
    courier_id: params.courierId,
    pickup_location: HUB_LABEL,
    pickup_latitude: hub.lat,
    pickup_longitude: hub.lng,
    dropoff_location: finalStop.address,
    dropoff_latitude: finalStop.lat,
    dropoff_longitude: finalStop.lng,
    delivery_destinations: stops,
    status: "Pending",
    cargo_weight: totalWeightKg,
    quantity: parcelIds.length,
    priority: params.orderedParcels[0]?.priority || "Normal",
    cargo_description: `${parcelIds.length} parcel(s) for ${AIRSHIP_COURIER_NAME}; parcel_ids=${parcelIds.join(",")}`,
    special_instructions: overrideNote,
    notes: overrideNote || (params.autoAssigned ? `Auto-assigned to ${params.driverName} (${params.vehiclePlate})` : `Manually reassigned to ${params.driverName}`),
    created_at: nowIso,
    updated_at: nowIso,
  });
  if (bookingErr) {
    throw new Error(`Unable to create booking ${bookingId}: ${bookingErr.message}`);
  }

  const rpcAssign = await supabase.rpc("assign_ftm_booking_resources", {
    p_booking_id: bookingId,
    p_driver_id: params.driverId,
    p_vehicle_id: params.vehicleId,
    p_driver_name: params.driverName,
    p_vehicle_plate: params.vehiclePlate,
    p_actor_id: params.actorId,
  });
  if (rpcAssign.error) {
    // Clean up pending booking & route plan so we don't leave orphan records
    await supabase.from("bookings").delete().eq("id", bookingId);
    await supabase.from("route_plans").delete().eq("id", routePlanId);
    throw new Error(rpcAssign.error.message || "Unable to assign booking resources.");
  }

  const tripPayload: Record<string, unknown> = {
    id: tripId,
    booking_id: bookingId,
    route_plan_id: routePlanId,
    courier_id: params.courierId,
    driver_id: params.driverId,
    driver_name: params.driverName,
    vehicle_id: params.vehicleId,
    vehicle_plate: params.vehiclePlate,
    from_location: HUB_LABEL,
    to_location: finalStop.address,
    from_latitude: hub.lat,
    from_longitude: hub.lng,
    to_latitude: finalStop.lat,
    to_longitude: finalStop.lng,
    load_kg: totalWeightKg,
    distance_km: params.optimization.optimizedDistanceKm,
    duration_minutes: Math.round(params.optimization.optimizedDurationMin || 0),
    status: "Assigned",
    progress: 0,
    pickup_status: "pending",
    updated_at: nowIso,
  };
  let tripRes = await supabase.from("trips").upsert(tripPayload, { onConflict: "id" }).select("id").single();
  if (tripRes.error && /column .* does not exist|schema cache/i.test(tripRes.error.message)) {
    const legacy = { ...tripPayload };
    delete legacy.from_location;
    delete legacy.to_location;
    delete legacy.from_latitude;
    delete legacy.from_longitude;
    delete legacy.to_latitude;
    delete legacy.to_longitude;
    delete legacy.load_kg;
    delete legacy.distance_km;
    delete legacy.duration_minutes;
    tripRes = await supabase.from("trips").upsert(legacy, { onConflict: "id" }).select("id").single();
  }
  const actualTripId = tripRes.data?.id ? String(tripRes.data.id) : tripId;

  // Insert ordered trip_stops (pickup hub + OR-Tools ordered parcel deliveries)
  const tripStopRowsExtended = [
    {
      trip_id: actualTripId,
      route_plan_id: routePlanId,
      sequence: 1,
      name: HUB_LABEL,
      stop_type: "pickup",
      address: HUB_LABEL,
      parcel_ids: parcelIds,
      latitude: hub.lat,
      longitude: hub.lng,
      status: "pending",
    },
    ...stops.map((s, idx) => ({
      trip_id: actualTripId,
      route_plan_id: routePlanId,
      sequence: idx + 2,
      name: `${s.trackingNumber} — ${s.address}`,
      stop_type: "dropoff",
      address: s.address,
      parcel_ids: s.parcelId ? [s.parcelId] : [],
      latitude: s.lat,
      longitude: s.lng,
      status: "pending",
    })),
  ];
  const stopUpsertRes = await supabase
    .from("trip_stops")
    .upsert(tripStopRowsExtended, { onConflict: "trip_id,sequence" });
  if (stopUpsertRes.error && /column .* does not exist|schema cache/i.test(stopUpsertRes.error.message)) {
    const tripStopRowsBase = tripStopRowsExtended.map(({ stop_type: _st, address: _ad, ...rest }) => rest);
    await supabase.from("trip_stops").upsert(tripStopRowsBase, { onConflict: "trip_id,sequence" });
  }
  await supabase.from("route_plans").update({ trip_id: actualTripId, updated_at: nowIso }).eq("id", routePlanId);

  await updateParcelsSafely(parcelDb, parcelIds, {
    status: "booked",
    booking_id: bookingId,
    trip_id: actualTripId,
    route_plan_id: routePlanId,
    driver_id: params.driverId,
    driver_name: params.driverName,
    vehicle_id: params.vehicleId,
  });

  await supabase.from("notifications").insert({
    user_id: params.driverId,
    title: params.autoAssigned ? "Auto-assigned parcel delivery batch" : "Parcel delivery assigned to you",
    message: `${parcelIds.length} parcel(s) in ${areaLabels.slice(0, 2).join(", ")} assigned to ${params.vehiclePlate} (${params.optimization.engine === "or-tools" ? "OR-Tools optimized" : "route ordered"}). Trip: ${actualTripId}.`,
    is_read: false,
  });

  return {
    routePlanId,
    bookingId,
    tripId: actualTripId,
    parcelIds,
  };
}

export async function runAutomaticParcelAssignment(
  supabase: SupabaseClient,
  options: {
    parcelIds?: string[];
    actorId?: string | null;
    actorName?: string | null;
    triggeredBy?: string;
    respectEnabledFlag?: boolean;
  } = {}
): Promise<{
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  assignedBatches: Array<{
    driverId: string;
    driverName: string;
    vehiclePlate: string;
    matchedAreas: string[];
    parcelIds: string[];
    totalWeightKg: number;
    routePlanId: string;
    bookingId: string;
    tripId: string;
    solverEngine: "or-tools" | "heuristic-fallback";
    distanceSource: string;
    optimizedDistanceKm: number;
    distanceSavedKm: number;
    fuelSavedLiters: number;
  }>;
  assignedParcelCount: number;
  unassigned: UnassignedParcelDecision[];
  skippedAlreadyAssignedCount: number;
  solverEnginesUsed: string[];
  errors: string[];
}> {
  const ctx = await loadAssignmentContext(supabase);
  if (options.respectEnabledFlag && !ctx.settings.enabled) {
    return {
      ok: true,
      skipped: true,
      reason: "Automatic parcel assignment is currently turned OFF.",
      assignedBatches: [],
      assignedParcelCount: 0,
      unassigned: [],
      skippedAlreadyAssignedCount: 0,
      solverEnginesUsed: [],
      errors: [],
    };
  }

  const filterSet = options.parcelIds?.length ? new Set(options.parcelIds.map(String)) : null;
  const candidateParcels = ctx.parcelRows
    .map(toAutoAssignableParcel)
    .filter((p) => (!filterSet ? true : filterSet.has(p.id)));

  // Optional OSRM pairwise road distance lookup between parcels and zone centroids
  const hub = { ...MOTORCYCLE_HUB_FALLBACK };
  const roadDistanceMap = new Map<string, number>();
  const uniqueZones = new Map<string, DriverDesignatedZone>();
  for (const d of ctx.driverCandidates) {
    for (const z of d.designatedZones) {
      if (z.lat !== null && z.lng !== null) uniqueZones.set(z.areaKey, z);
    }
  }
  const zoneList = Array.from(uniqueZones.values()).slice(0, 15);
  const coordParcels = candidateParcels
    .filter((p) => !p.bookingId && !p.routePlanId && !p.tripId && !p.driverId && isValidCoord(p.lat, p.lng))
    .slice(0, Math.max(0, 60 - zoneList.length));
  if (zoneList.length > 0 && coordParcels.length > 0) {
    const pts = [
      ...zoneList.map((z) => ({ lat: z.lat!, lng: z.lng! })),
      ...coordParcels.map((p) => ({ lat: p.lat!, lng: p.lng! })),
    ];
    const matrix = await fetchOsrmPairwiseRoadDistancesKm(pts).catch(() => null);
    if (matrix) {
      for (let zi = 0; zi < zoneList.length; zi += 1) {
        const z = zoneList[zi]!;
        for (let pi = 0; pi < coordParcels.length; pi += 1) {
          const p = coordParcels[pi]!;
          const dist = matrix[zi]?.[zoneList.length + pi];
          if (typeof dist === "number" && Number.isFinite(dist)) {
            roadDistanceMap.set(`${p.id}::${z.areaKey}`, dist);
          }
        }
      }
    }
  }

  const planResult = planAutomaticParcelAssignments(
    candidateParcels,
    ctx.driverCandidates,
    ctx.settings,
    ctx.mcConfig,
    (parcel, zone) => roadDistanceMap.get(`${parcel.id}::${zone.areaKey}`) ?? null
  );

  const assignedBatches: Array<{
    driverId: string;
    driverName: string;
    vehiclePlate: string;
    matchedAreas: string[];
    parcelIds: string[];
    totalWeightKg: number;
    routePlanId: string;
    bookingId: string;
    tripId: string;
    solverEngine: "or-tools" | "heuristic-fallback";
    distanceSource: string;
    optimizedDistanceKm: number;
    distanceSavedKm: number;
    fuelSavedLiters: number;
  }> = [];
  const errors: string[] = [];
  const solverEnginesUsed = new Set<string>();
  const unassigned = [...planResult.unassigned];
  let assignedParcelCount = 0;

  for (const plan of planResult.plans) {
    const parcelIds = plan.parcels.map((p) => p.id);
    if (!parcelIds.length) continue;

    // Duplicate-assignment guard
    const selectionCheck = await validateRouteParcelSelection(supabase, ctx.parcelDb, parcelIds, null);
    if (!selectionCheck.valid) {
      errors.push(`${plan.driverName}: ${selectionCheck.error}`);
      continue;
    }

    const driver = ctx.driverCandidates.find((d) => d.driverId === plan.driverId);
    const vehicle = driver?.designatedVehicle;
    const courierId = driver?.courierId || ctx.defaultCourierId;
    if (!driver || !vehicle || !courierId) {
      errors.push(`${plan.driverName}: Missing courier or designated motorcycle.`);
      continue;
    }

    // Active-trip & ownership validation
    try {
      await validateBookingAssignment(
        supabase,
        {
          courier_id: courierId,
          courier: AIRSHIP_COURIER_NAME,
          cargo_weight: plan.totalWeightKg,
          dropoff_location: plan.parcels[0]?.destinationAddress || "",
          dropoff_latitude: plan.parcels[0]?.lat ?? hub.lat,
          dropoff_longitude: plan.parcels[0]?.lng ?? hub.lng,
          delivery_destinations: plan.parcels.map((p) => ({
            address: p.destinationAddress,
            lat: p.lat,
            lng: p.lng,
          })),
        },
        driver.driverId,
        vehicle.id,
        courierId
      );
    } catch (valErr) {
      const msg = valErr instanceof Error ? valErr.message : String(valErr);
      errors.push(`${plan.driverName}: ${msg}`);
      for (const p of plan.parcels) {
        const area = extractBarangayArea(p.destinationAddress || "", p.city, p.lat, p.lng);
        unassigned.push({
          parcelId: p.id,
          trackingNumber: p.trackingNumber,
          areaKey: area.areaKey,
          areaLabel: area.label,
          priority: p.priority,
          reasonCode: "drivers_busy_active_trip",
          reason: msg,
        });
      }
      continue;
    }

    try {
      const optimization = await optimizeBatchWithOrTools(
        plan.parcels,
        vehicle.capacityKg,
        vehicle.fuelEfficiencyKmPerL ?? DEFAULT_MC_FUEL_EFFICIENCY_KM_PER_L
      );
      solverEnginesUsed.add(optimization.engine);

      const created = await createRouteBookingTripAndAssign(supabase, ctx.parcelDb, {
        driverId: driver.driverId,
        driverName: driver.driverName,
        vehicleId: vehicle.id,
        vehiclePlate: vehicle.plateNumber,
        vehicleType: vehicle.vehicleType,
        vehicleCapacityKg: vehicle.capacityKg,
        fuelEfficiencyKmPerL: vehicle.fuelEfficiencyKmPerL ?? DEFAULT_MC_FUEL_EFFICIENCY_KM_PER_L,
        courierId,
        designatedZones: plan.designatedZones,
        orderedParcels: optimization.orderedParcels,
        autoAssigned: true,
        triggeredBy: options.triggeredBy || "manual_run",
        actorId: options.actorId ?? null,
        optimization,
      });

      assignedParcelCount += created.parcelIds.length;
      assignedBatches.push({
        driverId: driver.driverId,
        driverName: driver.driverName,
        vehiclePlate: vehicle.plateNumber,
        matchedAreas: plan.matchedAreas,
        parcelIds: created.parcelIds,
        totalWeightKg: plan.totalWeightKg,
        routePlanId: created.routePlanId,
        bookingId: created.bookingId,
        tripId: created.tripId,
        solverEngine: optimization.engine,
        distanceSource: optimization.distanceSource,
        optimizedDistanceKm: optimization.optimizedDistanceKm,
        distanceSavedKm: optimization.distanceSavedKm,
        fuelSavedLiters: optimization.fuelSavedLiters,
      });
    } catch (batchErr) {
      const msg = batchErr instanceof Error ? batchErr.message : String(batchErr);
      errors.push(`${plan.driverName}: ${msg}`);
    }
  }

  const lastRun: AutoParcelAssignmentLastRun = {
    ranAt: new Date().toISOString(),
    triggeredBy: options.triggeredBy || "manual_run",
    actorName: options.actorName ?? null,
    assignedBatchCount: assignedBatches.length,
    assignedParcelCount,
    unassignedCount: unassigned.length,
    skippedAlreadyAssignedCount: planResult.skippedAlreadyAssignedCount,
    solverEnginesUsed: Array.from(solverEnginesUsed),
    errors,
  };

  await saveAutoParcelAssignmentSettings(supabase, { lastRun }, options.actorId ?? null).catch((err) => {
    console.warn("[ftmAutoParcelAssignment] Unable to persist lastRun summary:", err);
  });

  return {
    ok: true,
    assignedBatches,
    assignedParcelCount,
    unassigned,
    skippedAlreadyAssignedCount: planResult.skippedAlreadyAssignedCount,
    solverEnginesUsed: Array.from(solverEnginesUsed),
    errors,
  };
}

export async function reassignParcelToDriver(
  supabase: SupabaseClient,
  input: {
    parcelId: string;
    targetDriverId: string;
    targetVehicleId?: string | null;
    allowZoneOverride?: boolean;
    reason?: string | null;
  },
  actor: { id: string; name: string | null; role: string }
): Promise<{
  ok: true;
  parcelId: string;
  driverId: string;
  driverName: string;
  vehicleId: string;
  vehiclePlate: string;
  routePlanId: string;
  bookingId: string;
  tripId: string;
  solverEngine: string;
  zoneOverrideUsed: boolean;
}> {
  const parcelId = String(input.parcelId || "").trim();
  const targetDriverId = String(input.targetDriverId || "").trim();
  if (!parcelId || !targetDriverId) {
    throw Object.assign(new Error("parcelId and targetDriverId are required."), { status: 400 });
  }

  const ctx = await loadAssignmentContext(supabase);
  const rawParcel = ctx.parcelRows.find((p) => String(p.id) === parcelId);
  if (!rawParcel) {
    throw Object.assign(new Error("Parcel not found."), { status: 404 });
  }
  const parcel = toAutoAssignableParcel(rawParcel);
  const statusNorm = String(parcel.status || "").toLowerCase();
  if (["delivered", "cancelled", "canceled", "returned", "in_transit"].includes(statusNorm)) {
    throw Object.assign(
      new Error(`Cannot reassign parcel ${parcel.trackingNumber} while status is "${parcel.status}".`),
      { status: 409 }
    );
  }

  const targetDriver = ctx.driverCandidates.find((d) => d.driverId === targetDriverId);
  if (!targetDriver || !targetDriver.isActive) {
    throw Object.assign(new Error("Target driver not found or inactive."), { status: 404 });
  }

  const designatedVehicle = targetDriver.designatedVehicle;
  const requestedVehicleId = input.targetVehicleId ? String(input.targetVehicleId).trim() : null;
  let vehicleId = requestedVehicleId || designatedVehicle?.id || "";
  if (!vehicleId) {
    throw Object.assign(
      new Error(`${targetDriver.driverName} does not have a designated vehicle yet. Link a vehicle in Vehicle & Barangay Rules first.`),
      { status: 409 }
    );
  }

  // Enforce designated vehicle ownership
  const vehicleOwner = ctx.designated.byVehicleId.get(vehicleId);
  if (vehicleOwner && vehicleOwner.driverId !== targetDriverId) {
    throw Object.assign(
      new Error(`Vehicle is permanently designated to ${vehicleOwner.driverName}. Select that driver or ask an Administrator to update the designation.`),
      { status: 409 }
    );
  }

  const vehicleRow = ctx.vehiclesById.get(vehicleId);
  if (!vehicleRow) {
    throw Object.assign(new Error("Target vehicle not found."), { status: 404 });
  }
  const vehicleCategory = classifyVehicleCategory(String(vehicleRow.vehicle_type || ""));
  const vehiclePlate = String(vehicleRow.plate_number || vehicleId);
  const vehicleType = String(vehicleRow.vehicle_type || "Vehicle");
  const vehicleCapacityKg = Number(vehicleRow.capacity_kg || (vehicleCategory === "motorcycle" ? ctx.mcConfig.maxBatchWeightKg : 500));
  const fuelEfficiency =
    Number.isFinite(Number(vehicleRow.fuel_efficiency)) && Number(vehicleRow.fuel_efficiency) > 0
      ? Number(vehicleRow.fuel_efficiency)
      : vehicleCategory === "motorcycle"
        ? DEFAULT_MC_FUEL_EFFICIENCY_KM_PER_L
        : 10;

  if (vehicleCategory === "motorcycle" && parcel.weightKg > Math.min(vehicleCapacityKg, ctx.mcConfig.maxBatchWeightKg)) {
    throw Object.assign(
      new Error(`Parcel weight (${parcel.weightKg} kg) exceeds motorcycle capacity (${Math.min(vehicleCapacityKg, ctx.mcConfig.maxBatchWeightKg)} kg). Assign a larger vehicle.`),
      { status: 409 }
    );
  }

  // Enforce motorcycle designated barangay check unless explicitly overridden by authorized dispatcher
  let zoneOverrideUsed = false;
  let zoneOverrideReason: string | null = null;
  if (vehicleCategory === "motorcycle" && targetDriver.designatedZones.length > 0) {
    const match = matchParcelToDesignatedZones(
      parcel,
      targetDriver.designatedZones,
      ctx.settings.maxDistanceKmFromZoneCentroid
    );
    if (!match.matched) {
      if (!input.allowZoneOverride) {
        const zoneNames = targetDriver.designatedZones.map((z) => z.label).join(", ");
        throw Object.assign(
          new Error(
            `${targetDriver.driverName}'s designated zones are ${zoneNames}. Confirm "Override designated barangay" with a reason to assign outside their zone.`
          ),
          { status: 409 }
        );
      }
      zoneOverrideUsed = true;
      zoneOverrideReason = String(input.reason || `Authorized override by ${actor.name || actor.role}`).trim();
    }
  }

  if (targetDriver.hasActiveTrip) {
    throw Object.assign(
      new Error(`${targetDriver.driverName} is currently assigned to active trip ${targetDriver.activeTripId}. Complete or cancel that trip before reassigning.`),
      { status: 409 }
    );
  }
  if (isUnavailableVehicle(vehicleRow) || ctx.activeTripByVehicle.has(vehicleId)) {
    throw Object.assign(
      new Error(`Vehicle ${vehiclePlate} is currently unavailable or on an active trip.`),
      { status: 409 }
    );
  }

  const courierId = targetDriver.courierId || ctx.defaultCourierId;
  if (!courierId) {
    throw Object.assign(new Error("Airship Express courier record not found."), { status: 500 });
  }

  // Detach parcel cleanly from previous unstarted route/booking/trip if present
  const oldTripId = parcel.tripId || null;
  const oldBookingId = parcel.bookingId || null;
  const oldRoutePlanId = parcel.routePlanId || null;
  await updateParcelsSafely(ctx.parcelDb, [parcelId], {
    status: "picked_up",
    booking_id: null,
    trip_id: null,
    route_plan_id: null,
    driver_id: null,
    driver_name: null,
    vehicle_id: null,
  });

  if (oldRoutePlanId) {
    const oldRp = ctx.routePlanById.get(oldRoutePlanId);
    const oldDetails = (oldRp?.route_details && typeof oldRp.route_details === "object"
      ? { ...(oldRp.route_details as Record<string, unknown>) }
      : {}) as Record<string, unknown>;
    const oldIds = Array.isArray(oldDetails.included_parcel_ids)
      ? oldDetails.included_parcel_ids.map(String).filter((id) => id !== parcelId)
      : [];
    if (oldIds.length === 0) {
      if (oldTripId) {
        await supabase.from("trips").update({ status: "Cancelled", updated_at: new Date().toISOString() }).eq("id", oldTripId);
      }
      if (oldBookingId) {
        await supabase.from("bookings").update({ status: "Cancelled", updated_at: new Date().toISOString() }).eq("id", oldBookingId);
      }
      await supabase.from("route_plans").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", oldRoutePlanId);
    } else {
      oldDetails.included_parcel_ids = oldIds;
      await supabase.from("route_plans").update({ route_details: oldDetails, updated_at: new Date().toISOString() }).eq("id", oldRoutePlanId);
    }
  }

  const optimization = await optimizeBatchWithOrTools([parcel], vehicleCapacityKg, fuelEfficiency);
  const created = await createRouteBookingTripAndAssign(supabase, ctx.parcelDb, {
    driverId: targetDriverId,
    driverName: targetDriver.driverName,
    vehicleId,
    vehiclePlate,
    vehicleType,
    vehicleCapacityKg,
    fuelEfficiencyKmPerL: fuelEfficiency,
    courierId,
    designatedZones: targetDriver.designatedZones,
    orderedParcels: optimization.orderedParcels,
    autoAssigned: false,
    triggeredBy: "manual_reassign",
    actorId: actor.id,
    zoneOverrideReason,
    optimization,
  });

  return {
    ok: true,
    parcelId,
    driverId: targetDriverId,
    driverName: targetDriver.driverName,
    vehicleId,
    vehiclePlate,
    routePlanId: created.routePlanId,
    bookingId: created.bookingId,
    tripId: created.tripId,
    solverEngine: optimization.engine,
    zoneOverrideUsed,
  };
}

/**
 * Automatically assigns the next safe batch of unassigned parcels within a
 * motorcycle rider's designated barangays once their current trip completes,
 * provided Auto-Assign & Replenishment are ON and working hours/capacity remain.
 */
export async function triggerReplenishmentForCompletedDriver(
  supabase: SupabaseClient,
  driverId: string
): Promise<{ triggered: boolean; assignedParcelCount: number; reason?: string }> {
  const { settings } = await loadAutoParcelAssignmentSettings(supabase);
  if (!settings.enabled || !settings.allowAutomaticReplenishment) {
    return { triggered: false, assignedParcelCount: 0, reason: "Auto-replenishment is disabled." };
  }
  const zones = settings.driverDesignatedZones[String(driverId)] || [];
  if (zones.length === 0) {
    return { triggered: false, assignedParcelCount: 0, reason: "Driver has no predefined designated barangays." };
  }
  const res = await runAutomaticParcelAssignment(supabase, {
    triggeredBy: `batch_replenishment:${driverId}`,
    respectEnabledFlag: true,
  });
  return {
    triggered: true,
    assignedParcelCount: res.assignedParcelCount,
    reason: res.assignedParcelCount > 0 ? undefined : "No eligible parcels waiting for replenishment.",
  };
}
