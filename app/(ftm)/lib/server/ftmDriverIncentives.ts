import "server-only";
import {
  calculateVehicleDriverIncentive,
  classifyVehicleCategory,
  DEFAULT_VEHICLE_INCENTIVE_POLICY,
  extractLegacyMotorcycleConfig,
  normalizeVehicleIncentivePolicy,
  planMultiVehicleWorkload,
  VEHICLE_CATEGORY_ORDER,
  type DriverPerformanceStatus,
  type VehicleCategoryKey,
  type VehicleIncentivePolicyConfig,
} from "../driverIncentives";
import {
  clusterParcelsByBarangay,
  type BarangayCluster,
  type MotorcycleDriverInput,
  type MotorcycleParcelInput,
} from "../motorcycleOperations";
import { getActiveDesignatedVehicles } from "./ftmDesignatedVehicles";

const SETTINGS_CATEGORY = "driver";
const POLICY_KEY = "driver_incentive_policy";
const LEGACY_MC_KEY = "motorcycle_operations";

export function todayManilaDateKey(): string {
  return new Date(Date.now() + 8 * 60 * 60_000).toISOString().slice(0, 10);
}

export function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: string; message?: string };
  return (
    e.code === "42P01" ||
    e.code === "PGRST205" ||
    /does not exist|schema cache/i.test(String(e.message || ""))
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

function isDateMatch(isoValue: unknown, dateKey: string): boolean {
  if (!isoValue) return false;
  const raw = String(isoValue);
  if (raw.startsWith(dateKey)) return true;
  return toManilaDateKey(raw) === dateKey;
}

function enumerateDateKeys(startDate: string, endDate: string): string[] {
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return [endDate];
  const keys: string[] = [];
  const maxDays = 92;
  for (let ms = startMs, i = 0; ms <= endMs && i < maxDays; ms += 86_400_000, i += 1) {
    keys.push(new Date(ms).toISOString().slice(0, 10));
  }
  return keys.length ? keys : [endDate];
}

function inDateKeyRange(isoValue: unknown, startDate: string, endDate: string): boolean {
  const dk = toManilaDateKey(isoValue);
  if (!dk) return false;
  return dk >= startDate && dk <= endDate;
}

function classifyDeliveryCategory(
  parcel: Record<string, unknown>,
  routePlan?: Record<string, unknown> | null
): "business_parcel" | "company_supply" {
  const text = `${parcel.parcel_type ?? ""} ${routePlan?.route_type ?? ""} ${routePlan?.name ?? ""}`.toLowerCase();
  if (/supply|supplies|interdept|warehouse|operational|stock|internal/.test(text)) return "company_supply";
  return "business_parcel";
}

function isMissingColumnOrTableError(error: unknown): boolean {
  if (isMissingTableError(error)) return true;
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: string; message?: string };
  return e.code === "42703" || /column .* does not exist/i.test(String(e.message || ""));
}

function isUnassignedPendingParcel(parcel: Record<string, unknown>): boolean {
  if (!String(parcel.id || "").startsWith("FRT-")) return false;
  const status = String(parcel.status || "").toLowerCase();
  if (/deliver|complete|cancel|return|fail|reject|missing/.test(status)) return false;
  if (parcel.trip_id) return false;
  return true;
}

export async function loadVehicleIncentivePolicy(
  supabase: { from: (table: string) => any }
): Promise<{ policy: VehicleIncentivePolicyConfig; rawDriverSetting: Record<string, unknown> }> {
  try {
    const { data, error } = await supabase
      .from("ftm_system_settings")
      .select("config")
      .eq("category", SETTINGS_CATEGORY)
      .maybeSingle();
    if (error || !data?.config || typeof data.config !== "object") {
      return { policy: DEFAULT_VEHICLE_INCENTIVE_POLICY, rawDriverSetting: {} };
    }
    const rawDriverSetting = data.config as Record<string, unknown>;
    return {
      policy: normalizeVehicleIncentivePolicy(rawDriverSetting[POLICY_KEY], rawDriverSetting[LEGACY_MC_KEY]),
      rawDriverSetting,
    };
  } catch {
    return { policy: DEFAULT_VEHICLE_INCENTIVE_POLICY, rawDriverSetting: {} };
  }
}

export async function saveVehicleIncentivePolicy(
  supabase: { from: (table: string) => any; rpc: (fn: string, args: Record<string, unknown>) => any },
  policy: VehicleIncentivePolicyConfig,
  actorId: string
): Promise<{ policy: VehicleIncentivePolicyConfig; updatedAt: string }> {
  const { rawDriverSetting } = await loadVehicleIncentivePolicy(supabase);
  const nextDriverConfig = {
    ...rawDriverSetting,
    [POLICY_KEY]: policy,
    [LEGACY_MC_KEY]: extractLegacyMotorcycleConfig(policy),
  };

  const { data, error } = await supabase.rpc("ftm_save_system_setting", {
    p_category: SETTINGS_CATEGORY,
    p_config: nextDriverConfig,
    p_actor_id: actorId,
  });
  if (error) {
    throw new Error(error.message || "Unable to save driver incentive policy.");
  }

  try {
    await supabase.from("ftm_driver_incentive_audit_logs").insert({
      action: "policy_updated",
      actor_id: actorId,
      details: {
        currency: policy.currency,
        requireProofOfDelivery: policy.requireProofOfDelivery,
        requireAdminApprovalForPayout: policy.requireAdminApprovalForPayout,
        categories: Object.keys(policy.categories),
      },
    });
  } catch {
    // Non-blocking if audit table migration is pending
  }

  return { policy, updatedAt: data?.updated_at ?? new Date().toISOString() };
}

export async function fetchAreaCentroidRoadMatrix(clusters: BarangayCluster[]): Promise<number[][] | null> {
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
      return json.distances.map((row: unknown[]) =>
        row.map((v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Number((v / 1000).toFixed(2)) : 999))
      );
    } catch {
      // Fallback to next mirror
    }
  }
  return null;
}

export async function buildFleetIncentiveSnapshot(
  supabase: { from: (table: string) => any },
  options: {
    dateKey?: string;
    startDate?: string;
    endDate?: string;
    scopedDriverId?: string | null;
    categoryFilter?: VehicleCategoryKey | "all";
    deliveryCategory?: "all" | "business_parcel" | "company_supply";
    performanceStatusFilter?: DriverPerformanceStatus | "all";
  } = {}
) {
  const fallbackDate = options.dateKey || todayManilaDateKey();
  const rawStart = options.startDate && /^\d{4}-\d{2}-\d{2}$/.test(options.startDate) ? options.startDate : fallbackDate;
  const rawEnd = options.endDate && /^\d{4}-\d{2}-\d{2}$/.test(options.endDate) ? options.endDate : rawStart;
  const startDate = rawStart <= rawEnd ? rawStart : rawEnd;
  const endDate = rawStart <= rawEnd ? rawEnd : rawStart;
  const dateKey = endDate;
  const dateKeys = enumerateDateKeys(startDate, endDate);
  const scopedDriverId = options.scopedDriverId || null;
  const categoryFilter = options.categoryFilter || "all";
  const deliveryCategory = options.deliveryCategory || "all";
  const performanceStatusFilter = options.performanceStatusFilter || "all";
  const { policy } = await loadVehicleIncentivePolicy(supabase);

  const [
    driversRes,
    vehiclesRes,
    parcelsRes,
    tripsRes,
    routePlansRes,
    mcAssignmentsRes,
    payoutsRes,
    creditsRes,
    auditRes,
    designatedVehicles,
  ] = await Promise.all([
    (() => {
      let q = supabase
        .from("users")
        .select("id, full_name, email, phone, avatar_url, is_active, dispatch_status, employee_id_number, job_position, employment_status")
        .eq("role", "driver")
        .eq("is_active", true);
      if (scopedDriverId) q = q.eq("id", scopedDriverId);
      return q;
    })(),
    supabase
      .from("vehicles")
      .select("id, plate_number, vehicle_type, capacity_kg, status, availability, driver, fuel_efficiency"),
    supabase
      .from("parcels")
      .select("id, tracking_number, parcel_type, recipient_name, destination, destination_address, address, dropoff_address, city, region, dest_lat, dest_lng, weight_kg, status, priority, driver_id, vehicle_id, trip_id, route_plan_id, booking_id, created_at, updated_at")
      .order("created_at", { ascending: false })
      .limit(1000),
    (() => {
      let q = supabase
        .from("trips")
        .select("id, driver_id, vehicle_id, route_plan_id, status, distance_km, actual_distance_km, estimated_duration_min, estimated_departure, actual_departure, estimated_arrival, actual_arrival, completed_at, eta_at, delay_reason, created_at, updated_at")
        .order("created_at", { ascending: false })
        .limit(1000);
      if (scopedDriverId) q = q.eq("driver_id", scopedDriverId);
      return q;
    })(),
    supabase
      .from("route_plans")
      .select("id, name, route_type, vehicle_type, distance_km, optimized_distance_km, distance_saved_km, expected_arrival, scheduled_at, status")
      .order("created_at", { ascending: false })
      .limit(500),
    (() => {
      let q = supabase
        .from("ftm_motorcycle_area_assignments")
        .select("*")
        .gte("assignment_date", startDate)
        .lte("assignment_date", endDate)
        .order("assignment_date", { ascending: false });
      if (scopedDriverId) q = q.eq("driver_id", scopedDriverId);
      return q;
    })(),
    (() => {
      let q = supabase
        .from("ftm_driver_incentive_payouts")
        .select("*")
        .order("payout_date", { ascending: false })
        .limit(200);
      if (scopedDriverId) q = q.eq("driver_id", scopedDriverId);
      return q;
    })(),
    supabase
      .from("ftm_driver_incentive_credits")
      .select("parcel_id, payout_date, driver_id")
      .limit(3000),
    scopedDriverId
      ? Promise.resolve({ data: [], error: null })
      : supabase
          .from("ftm_driver_incentive_audit_logs")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(100),
    getActiveDesignatedVehicles(supabase).catch(() => ({
      links: [],
      byDriverId: new Map(),
      byVehicleId: new Map(),
    })),
  ]);

  const migrationPending = {
    motorcycleAssignments: Boolean(mcAssignmentsRes.error && isMissingTableError(mcAssignmentsRes.error)),
    payoutsAndCredits: Boolean(
      (payoutsRes.error && isMissingTableError(payoutsRes.error)) ||
      (creditsRes.error && isMissingTableError(creditsRes.error)) ||
      (auditRes.error && isMissingTableError(auditRes.error))
    ),
  };

  const drivers = (driversRes.data || []) as Array<Record<string, unknown>>;
  const vehicles = (vehiclesRes.data || []) as Array<Record<string, unknown>>;
  const allParcels = (parcelsRes.data || []) as Array<Record<string, unknown>>;
  const allTrips = (tripsRes.data || []) as Array<Record<string, unknown>>;
  const routePlans = (routePlansRes.data || []) as Array<Record<string, unknown>>;
  const savedMcAssignments = migrationPending.motorcycleAssignments
    ? []
    : ((mcAssignmentsRes.data || []) as Array<Record<string, unknown>>);
  const historicalPayouts = migrationPending.payoutsAndCredits
    ? []
    : ((payoutsRes.data || []) as Array<Record<string, unknown>>);
  const priorCredits = migrationPending.payoutsAndCredits
    ? []
    : ((creditsRes.data || []) as Array<Record<string, unknown>>);
  const auditLogs = migrationPending.payoutsAndCredits
    ? []
    : ((auditRes.data || []) as Array<Record<string, unknown>>);

  // Exclude parcels already credited on dates OUTSIDE the selected range so no parcel is ever double-paid
  const creditedOtherDates = new Set<string>();
  for (const row of priorCredits) {
    const pDate = String(row.payout_date || "");
    if (pDate && (pDate < startDate || pDate > endDate) && row.parcel_id) {
      creditedOtherDates.add(String(row.parcel_id));
    }
  }

  const routePlanById = new Map<string, Record<string, unknown>>();
  for (const rp of routePlans) routePlanById.set(String(rp.id ?? ""), rp);

  const dayTrips = allTrips.filter(
    (t) =>
      inDateKeyRange(t.completed_at, startDate, endDate) ||
      inDateKeyRange(t.actual_arrival, startDate, endDate) ||
      inDateKeyRange(t.created_at, startDate, endDate) ||
      inDateKeyRange(t.updated_at, startDate, endDate)
  );
  const dayTripIds = dayTrips.map((t) => String(t.id));

  let tripStops: Array<Record<string, unknown>> = [];
  let proofsOfDelivery: Array<Record<string, unknown>> = [];
  if (dayTripIds.length > 0) {
    const chunkSize = 200;
    const stopChunks: Promise<any>[] = [];
    const podChunks: Promise<any>[] = [];
    for (let i = 0; i < dayTripIds.length; i += chunkSize) {
      const slice = dayTripIds.slice(i, i + chunkSize);
      stopChunks.push(
        supabase
          .from("trip_stops")
          .select("id, trip_id, sequence, name, parcel_ids, status, completed_at")
          .in("trip_id", slice)
      );
      podChunks.push(
        supabase
          .from("proof_of_delivery")
          .select("trip_id, driver_id, receiver_name, receiver_signature_url, delivery_photo_url, delivered_at")
          .in("trip_id", slice)
      );
    }
    const [stopResults, podResults] = await Promise.all([Promise.all(stopChunks), Promise.all(podChunks)]);
    for (const r of stopResults) {
      if (!r.error && Array.isArray(r.data)) tripStops.push(...r.data);
    }
    for (const r of podResults) {
      if (!r.error && Array.isArray(r.data)) proofsOfDelivery.push(...r.data);
    }
  }

  const vehicleById = new Map<string, Record<string, unknown>>();
  for (const v of vehicles) vehicleById.set(String(v.id), v);

  const mcAssignmentByDriver = new Map<string, Record<string, unknown>>();
  for (const row of savedMcAssignments) {
    const id = String(row.driver_id);
    if (!mcAssignmentByDriver.has(id)) mcAssignmentByDriver.set(id, row);
  }

  const rangePayouts = historicalPayouts.filter((row) => {
    const pd = String(row.payout_date || "");
    return pd >= startDate && pd <= endDate;
  });

  const dayPayoutByDriver = new Map<string, Record<string, unknown>>();
  const payoutsByDriverInRange = new Map<string, Array<Record<string, unknown>>>();
  for (const row of rangePayouts) {
    const id = String(row.driver_id);
    if (String(row.payout_date) === dateKey && !dayPayoutByDriver.has(id)) {
      dayPayoutByDriver.set(id, row);
    }
    const list = payoutsByDriverInRange.get(id) || [];
    list.push(row);
    payoutsByDriverInRange.set(id, list);
  }

  const payoutStatusTotals = {
    pending: { count: 0, amount: 0 },
    approved: { count: 0, amount: 0 },
    released: { count: 0, amount: 0 },
    rejected: { count: 0, amount: 0 },
  };
  for (const row of historicalPayouts) {
    const st = String(row.approval_status || "");
    const amt = Number(row.total_calculated_payout ?? 0);
    if (st === "released") {
      payoutStatusTotals.released.count += 1;
      payoutStatusTotals.released.amount = Number((payoutStatusTotals.released.amount + amt).toFixed(2));
    } else if (st === "approved") {
      payoutStatusTotals.approved.count += 1;
      payoutStatusTotals.approved.amount = Number((payoutStatusTotals.approved.amount + amt).toFixed(2));
    } else if (st === "rejected") {
      payoutStatusTotals.rejected.count += 1;
      payoutStatusTotals.rejected.amount = Number((payoutStatusTotals.rejected.amount + amt).toFixed(2));
    } else {
      payoutStatusTotals.pending.count += 1;
      payoutStatusTotals.pending.amount = Number((payoutStatusTotals.pending.amount + amt).toFixed(2));
    }
  }

  // Pending parcel clustering (for motorcycle 1-2 barangay dispatch + larger vehicle overflow)
  const pendingParcels = scopedDriverId
    ? []
    : (allParcels.filter(isUnassignedPendingParcel) as MotorcycleParcelInput[]);
  const legacyMc = extractLegacyMotorcycleConfig(policy);
  const { clusters, oversizedParcels } = clusterParcelsByBarangay(pendingParcels, legacyMc);
  const roadMatrix = clusters.length >= 2 ? await fetchAreaCentroidRoadMatrix(clusters) : null;

  const motorcycleVehicles = vehicles.filter(
    (v) => classifyVehicleCategory(v.vehicle_type) === "motorcycle"
  );
  const mcDriverInputs: MotorcycleDriverInput[] = drivers.map((d, idx) => {
    const id = String(d.id);
    const saved = mcAssignmentByDriver.get(id);
    const designated = designatedVehicles.byDriverId.get(id) ?? null;
    const designatedVeh = designated ? vehicleById.get(designated.vehicleId) ?? null : null;
    const savedVeh = saved?.vehicle_id ? vehicleById.get(String(saved.vehicle_id)) : null;
    const matched =
      (designatedVeh && classifyVehicleCategory(designatedVeh.vehicle_type) === "motorcycle" ? designatedVeh : null) ||
      (savedVeh && classifyVehicleCategory(savedVeh.vehicle_type) === "motorcycle" ? savedVeh : null) ||
      motorcycleVehicles.find(
        (v) => String(v.driver || "").toLowerCase() === String(d.full_name || "").toLowerCase()
      ) ||
      motorcycleVehicles[idx % Math.max(1, motorcycleVehicles.length)] ||
      null;
    const capKg = matched ? Number(matched.capacity_kg) : legacyMc.maxBatchWeightKg;
    return {
      id,
      fullName: String(d.full_name || d.email || "Driver"),
      vehicleId: matched ? String(matched.id) : null,
      vehiclePlate: matched ? String(matched.plate_number || matched.id) : null,
      capacityKg: Number.isFinite(capKg) && capKg > 0 ? capKg : legacyMc.maxBatchWeightKg,
    };
  });

  const workloadPlan = scopedDriverId
    ? {
        motorcycleClusters: [],
        motorcycleAssignments: [],
        largerVehicleParcelIds: [],
        largerVehicleParcelCount: 0,
        largerVehicleTotalWeightKg: 0,
      }
    : planMultiVehicleWorkload({
        parcels: pendingParcels,
        motorcycleDrivers: mcDriverInputs,
        policy,
        areaRoadDistanceKmMatrix: roadMatrix,
      });

  // Per-driver vehicle-inclusive summaries
  const rawDriverSummaries = drivers.map((d) => {
    const driverId = String(d.id);
    const mcSaved = mcAssignmentByDriver.get(driverId) ?? null;
    const dTripsAll = dayTrips.filter((t) => String(t.driver_id ?? "") === driverId);
    const dTripIdSetAll = new Set(dTripsAll.map((t) => String(t.id)));
    const dParcelsAll = allParcels.filter(
      (p) =>
        String(p.driver_id ?? "") === driverId &&
        (dTripIdSetAll.has(String(p.trip_id ?? "")) ||
          inDateKeyRange(p.updated_at, startDate, endDate) ||
          inDateKeyRange(p.created_at, startDate, endDate))
    );

    const deliveryCategoryCounts = { businessParcel: 0, companySupply: 0 };
    const dParcels = dParcelsAll.filter((p) => {
      const rp = routePlanById.get(String(p.route_plan_id ?? "")) ?? null;
      const cat = classifyDeliveryCategory(p, rp);
      if (cat === "company_supply") deliveryCategoryCounts.companySupply += 1;
      else deliveryCategoryCounts.businessParcel += 1;
      if (deliveryCategory === "all") return true;
      return cat === deliveryCategory;
    });

    const filteredParcelTripIds = new Set(dParcels.map((p) => String(p.trip_id ?? "")).filter(Boolean));
    const dTrips =
      deliveryCategory === "all"
        ? dTripsAll
        : dTripsAll.filter((t) => {
            const rp = routePlanById.get(String(t.route_plan_id ?? "")) ?? null;
            if (filteredParcelTripIds.has(String(t.id))) return true;
            const rt = `${rp?.route_type ?? ""} ${rp?.name ?? ""}`.toLowerCase();
            const isSupply = /supply|supplies|interdept|warehouse|operational|stock|internal/.test(rt);
            return deliveryCategory === "company_supply" ? isSupply : !isSupply;
          });
    const dTripIds = new Set(dTrips.map((t) => String(t.id)));
    const dStops = tripStops.filter((s) => dTripIds.has(String(s.trip_id ?? "")));
    const dPods = proofsOfDelivery.filter(
      (pod) => dTripIds.has(String(pod.trip_id ?? "")) || String(pod.driver_id ?? "") === driverId
    );

    const activeDateKeySet = new Set<string>();
    for (const t of dTrips) {
      const dk = toManilaDateKey(t.completed_at ?? t.actual_arrival ?? t.created_at ?? t.updated_at);
      if (dk && dk >= startDate && dk <= endDate) activeDateKeySet.add(dk);
    }
    for (const p of dParcels) {
      const dk = toManilaDateKey(p.updated_at ?? p.created_at);
      if (dk && dk >= startDate && dk <= endDate) activeDateKeySet.add(dk);
    }
    const activeDaysCount = startDate === endDate ? 1 : Math.max(1, activeDateKeySet.size);

    const driverRangePayouts = payoutsByDriverInRange.get(driverId) || [];
    const deductionsAmount = Number(
      driverRangePayouts.reduce((sum, r) => sum + Number(r.deductions_amount ?? 0), 0).toFixed(2)
    );
    const adjustmentsAmount = Number(
      driverRangePayouts.reduce((sum, r) => sum + Number(r.adjustments_amount ?? 0), 0).toFixed(2)
    );
    const adjustmentReason =
      driverRangePayouts
        .map((r) => (r.adjustment_reason ? String(r.adjustment_reason).trim() : ""))
        .filter(Boolean)
        .join(" | ") || null;

    const designated = designatedVehicles.byDriverId.get(driverId) ?? null;
    const designatedVehRecord = designated ? vehicleById.get(designated.vehicleId) ?? null : null;
    const assignedVehicle: Record<string, unknown> | null =
      designatedVehRecord ||
      (mcSaved?.vehicle_id ? vehicleById.get(String(mcSaved.vehicle_id)) ?? null : null) ||
      (dTrips[0]?.vehicle_id ? vehicleById.get(String(dTrips[0].vehicle_id)) ?? null : null) ||
      vehicles.find(
        (v) =>
          String(v.driver || "").toLowerCase() === String(d.full_name || "").toLowerCase() ||
          String(v.driver || "") === driverId
      ) ||
      null;

    const vehicleType = assignedVehicle ? String(assignedVehicle.vehicle_type || "Delivery Van") : "Delivery Van";
    const vehicleCategory = classifyVehicleCategory(vehicleType);
    const incentive = calculateVehicleDriverIncentive({
      vehicleType,
      trips: dTrips,
      parcels: dParcels,
      tripStops: dStops,
      proofsOfDelivery: dPods,
      routePlans,
      policy,
      alreadyCreditedParcelIds: creditedOtherDates,
      periodDays: activeDaysCount,
      deductionsAmount,
      adjustmentsAmount,
      adjustmentReason,
    });

    const dayPayout = dayPayoutByDriver.get(driverId) ?? driverRangePayouts[0] ?? null;
    return {
      driverId,
      driverName: String(d.full_name || d.email || "Driver"),
      email: d.email ? String(d.email) : null,
      phone: d.phone ? String(d.phone) : null,
      avatarUrl: d.avatar_url ? String(d.avatar_url) : null,
      jobPosition: d.job_position ? String(d.job_position) : null,
      employeeId: d.employee_id_number ? String(d.employee_id_number) : null,
      dispatchStatus: String(d.dispatch_status || "offline"),
      vehicleId: assignedVehicle ? String(assignedVehicle.id) : null,
      vehiclePlate: assignedVehicle ? String(assignedVehicle.plate_number || assignedVehicle.id) : "Unassigned",
      vehicleType,
      vehicleCategory,
      vehicleCategoryLabel: policy.categories[vehicleCategory].label,
      designatedVehicleId: designated?.vehicleId ?? null,
      designatedVehiclePlate: designated?.plateNumber ?? null,
      designatedVehicleType: designated?.vehicleType ?? null,
      isDesignatedVehicle: Boolean(designated && assignedVehicle && String(assignedVehicle.id) === designated.vehicleId),
      capacityKg: assignedVehicle ? Number(assignedVehicle.capacity_kg) || null : null,
      assignedAreas: Array.isArray(mcSaved?.assigned_areas) ? mcSaved.assigned_areas : [],
      plannedBatches: Array.isArray(mcSaved?.planned_batches) ? mcSaved.planned_batches : [],
      estimatedWorkMinutes: Number(mcSaved?.estimated_work_minutes ?? 0),
      activeDaysCount,
      deliveryCategoryCounts,
      categoryRank: 1,
      categoryPeerCount: 1,
      payoutRecordId: dayPayout?.id ? String(dayPayout.id) : null,
      approvalStatus: dayPayout?.approval_status ? String(dayPayout.approval_status) : "live_preview",
      incentive,
    };
  });

  // Fair per-vehicle-category rankings (never compare motorcycle directly with heavy truck)
  const peersByCategory = new Map<VehicleCategoryKey, typeof rawDriverSummaries>();
  for (const row of rawDriverSummaries) {
    const bucket = peersByCategory.get(row.vehicleCategory) || [];
    bucket.push(row);
    peersByCategory.set(row.vehicleCategory, bucket);
  }
  for (const group of peersByCategory.values()) {
    group.sort(
      (a, b) =>
        b.incentive.verifiedCompletedParcels - a.incentive.verifiedCompletedParcels ||
        b.incentive.targetProgressPct - a.incentive.targetProgressPct ||
        (b.incentive.successRatePct ?? -1) - (a.incentive.successRatePct ?? -1) ||
        (b.incentive.onTimeRatePct ?? -1) - (a.incentive.onTimeRatePct ?? -1)
    );
    group.forEach((row, idx) => {
      row.categoryRank = idx + 1;
      row.categoryPeerCount = group.length;
    });
  }
  const allDriverSummaries = rawDriverSummaries;

  const driverSummaries = allDriverSummaries.filter((d) => {
    if (categoryFilter !== "all" && d.vehicleCategory !== categoryFilter) return false;
    if (performanceStatusFilter !== "all" && d.incentive.performanceStatus !== performanceStatusFilter) return false;
    return true;
  });

  const categoryBreakdown = VEHICLE_CATEGORY_ORDER.map((cat) => {
    const rule = policy.categories[cat];
    const catDrivers = allDriverSummaries.filter((d) => d.vehicleCategory === cat);
    const catVehicles = vehicles.filter((v) => classifyVehicleCategory(v.vehicle_type) === cat);
    const withSuccess = catDrivers.map((d) => d.incentive.successRatePct).filter((v): v is number => v !== null);
    const withOnTime = catDrivers.map((d) => d.incentive.onTimeRatePct).filter((v): v is number => v !== null);
    return {
      category: cat,
      label: rule.label,
      coverageMode: rule.coverageMode,
      registeredVehicles: catVehicles.length,
      activeDrivers: catDrivers.length,
      verifiedCompletedParcels: catDrivers.reduce((s, d) => s + d.incentive.verifiedCompletedParcels, 0),
      failedOrReturnedCount: catDrivers.reduce((s, d) => s + d.incentive.failedOrReturnedCount, 0),
      totalEstimatedPayout: Number(
        catDrivers.reduce((s, d) => s + d.incentive.totalEstimatedPayout, 0).toFixed(2)
      ),
      avgTargetAttainmentPct: catDrivers.length
        ? Number((catDrivers.reduce((s, d) => s + d.incentive.targetProgressPct, 0) / catDrivers.length).toFixed(1))
        : 0,
      avgSuccessRatePct: withSuccess.length
        ? Number((withSuccess.reduce((s, v) => s + v, 0) / withSuccess.length).toFixed(1))
        : null,
      avgOnTimeRatePct: withOnTime.length
        ? Number((withOnTime.reduce((s, v) => s + v, 0) / withOnTime.length).toFixed(1))
        : null,
      baseDailyCompensation: rule.baseDailyCompensation,
      dailyParcelTarget: rule.dailyParcelTarget,
      routeDistanceBonusPerKm: rule.routeDistanceBonusPerKm,
    };
  });

  // Daily trends across selected range (capped to most recent 31 days for clean chart readability)
  const trendDateKeys = dateKeys.length > 31 ? dateKeys.slice(-31) : dateKeys;
  const scopedDriverIdSet = new Set(driverSummaries.map((d) => d.driverId));
  const verifiedTripIdSet = new Set(
    proofsOfDelivery
      .filter((pod) =>
        Boolean(
          String(pod.delivery_photo_url ?? "").trim() ||
            String(pod.receiver_signature_url ?? "").trim() ||
            String(pod.delivered_at ?? "").trim()
        )
      )
      .map((pod) => String(pod.trip_id ?? ""))
      .filter(Boolean)
  );
  const dailyTrends = trendDateKeys.map((dk) => {
    const daySavedPayouts = historicalPayouts.filter(
      (r) => String(r.payout_date) === dk && scopedDriverIdSet.has(String(r.driver_id))
    );
    const dkTrips = dayTrips.filter(
      (t) =>
        scopedDriverIdSet.has(String(t.driver_id ?? "")) &&
        (isDateMatch(t.completed_at, dk) || isDateMatch(t.actual_arrival, dk) || isDateMatch(t.created_at, dk))
    );
    const dkTripIds = new Set(dkTrips.map((t) => String(t.id)));
    const dkParcels = allParcels.filter(
      (p) =>
        scopedDriverIdSet.has(String(p.driver_id ?? "")) &&
        (dkTripIds.has(String(p.trip_id ?? "")) || isDateMatch(p.updated_at, dk))
    );
    let verifiedCompleted = 0;
    let failedOrReturned = 0;
    for (const p of dkParcels) {
      const rp = routePlanById.get(String(p.route_plan_id ?? "")) ?? null;
      if (deliveryCategory !== "all" && classifyDeliveryCategory(p, rp) !== deliveryCategory) continue;
      const st = String(p.status || "").toLowerCase();
      if (/return|returning|rto|fail|reject|missing|undeliver/.test(st)) {
        failedOrReturned += 1;
      } else if (/delivered|completed|done|pod_verified/.test(st)) {
        if (!policy.requireProofOfDelivery || verifiedTripIdSet.has(String(p.trip_id ?? ""))) {
          verifiedCompleted += 1;
        }
      }
    }
    const payoutTotal = Number(
      daySavedPayouts.reduce((sum, r) => sum + Number(r.total_calculated_payout ?? 0), 0).toFixed(2)
    );
    const shortLabel = dk.slice(5); // MM-DD
    return {
      date: dk,
      label: shortLabel,
      verifiedCompleted,
      failedOrReturned,
      tripsCount: dkTrips.length,
      payoutTotal,
    };
  });

  const filteredWithSuccess = driverSummaries.map((d) => d.incentive.successRatePct).filter((v): v is number => v !== null);
  const filteredWithOnTime = driverSummaries.map((d) => d.incentive.onTimeRatePct).filter((v): v is number => v !== null);

  const summary = {
    date: dateKey,
    startDate,
    endDate,
    periodDaysCount: dateKeys.length,
    totalDrivers: driverSummaries.length,
    totalFleetDrivers: allDriverSummaries.length,
    totalVehicles: vehicles.length,
    totalVerifiedCompleted: driverSummaries.reduce((s, d) => s + d.incentive.verifiedCompletedParcels, 0),
    totalRemainingParcels: driverSummaries.reduce((s, d) => s + d.incentive.remainingParcels, 0),
    totalFailedOrReturned: driverSummaries.reduce((s, d) => s + d.incentive.failedOrReturnedCount, 0),
    totalExcludedParcels: driverSummaries.reduce((s, d) => s + d.incentive.excludedParcels.total, 0),
    totalDuplicatesPrevented: driverSummaries.reduce((s, d) => s + d.incentive.duplicateCreditsPrevented, 0),
    avgSuccessRatePct: filteredWithSuccess.length
      ? Number((filteredWithSuccess.reduce((s, v) => s + v, 0) / filteredWithSuccess.length).toFixed(1))
      : null,
    avgOnTimeRatePct: filteredWithOnTime.length
      ? Number((filteredWithOnTime.reduce((s, v) => s + v, 0) / filteredWithOnTime.length).toFixed(1))
      : null,
    totalBaseCompensation: Number(
      driverSummaries.reduce((s, d) => s + d.incentive.baseCompensation, 0).toFixed(2)
    ),
    totalAdditionalIncentives: Number(
      driverSummaries.reduce((s, d) => s + d.incentive.totalAdditionalIncentives, 0).toFixed(2)
    ),
    totalDeductions: Number(
      driverSummaries.reduce((s, d) => s + d.incentive.deductionsAmount, 0).toFixed(2)
    ),
    totalAdjustments: Number(
      driverSummaries.reduce((s, d) => s + d.incentive.adjustmentsAmount, 0).toFixed(2)
    ),
    totalEstimatedPayout: Number(
      driverSummaries.reduce((s, d) => s + d.incentive.totalEstimatedPayout, 0).toFixed(2)
    ),
    pendingApprovalCount: payoutStatusTotals.pending.count,
    approvedCount: payoutStatusTotals.approved.count,
    releasedCount: payoutStatusTotals.released.count,
    rejectedCount: payoutStatusTotals.rejected.count,
    payoutStatusTotals,
    barangayClustersCount: clusters.length,
    largerVehicleOverflowCount: workloadPlan.largerVehicleParcelCount,
    largerVehicleOverflowWeightKg: workloadPlan.largerVehicleTotalWeightKg,
    oversizedForMotorcycleCount: oversizedParcels.length,
    roadMatrixSource: roadMatrix ? "osrm" : "haversine-fallback",
  };

  return {
    date: dateKey,
    startDate,
    endDate,
    policy,
    migrationPending,
    summary,
    categoryBreakdown,
    categoryComparison: categoryBreakdown,
    dailyTrends,
    driverSummaries,
    historicalPayouts,
    auditLogs,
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
      capacity_kg: Number(v.capacity_kg) || legacyMc.maxBatchWeightKg,
      availability: String(v.availability || v.status || "Unknown"),
      driver: v.driver ? String(v.driver) : null,
    })),
    recommendedMotorcycleAssignments: workloadPlan.motorcycleAssignments,
    largerVehicleOverflow: {
      parcelIds: workloadPlan.largerVehicleParcelIds,
      parcelCount: workloadPlan.largerVehicleParcelCount,
      totalWeightKg: workloadPlan.largerVehicleTotalWeightKg,
    },
  };
}

export async function recordDriverPayoutSnapshot(
  supabase: { from: (table: string) => any },
  params: {
    dateKey?: string;
    driverId: string;
    actorId?: string | null;
    triggerSource?: string;
    forceRecalculateApproved?: boolean;
  }
): Promise<{ skipped?: boolean; migrationPending?: boolean; payout?: Record<string, unknown>; reason?: string }> {
  const dateKey = params.dateKey || todayManilaDateKey();
  const snapshot = await buildFleetIncentiveSnapshot(supabase, {
    dateKey,
    scopedDriverId: params.driverId,
  });
  if (snapshot.migrationPending.payoutsAndCredits) {
    return { skipped: true, migrationPending: true, reason: "Incentive payout migration pending." };
  }
  const driverRow = snapshot.driverSummaries.find((d) => d.driverId === params.driverId);
  if (!driverRow) return { skipped: true, reason: "Driver not found or inactive." };

  const { data: existing, error: existingError } = await supabase
    .from("ftm_driver_incentive_payouts")
    .select("*")
    .eq("payout_date", dateKey)
    .eq("driver_id", params.driverId)
    .maybeSingle();

  if (existingError && isMissingTableError(existingError)) {
    return { skipped: true, migrationPending: true, reason: "Incentive payout migration pending." };
  }

  if (existing && (existing.approval_status === "approved" || existing.approval_status === "released") && !params.forceRecalculateApproved) {
    return {
      skipped: true,
      payout: existing,
      reason: `Already ${existing.approval_status}; admin override required to recalculate.`,
    };
  }

  const inc = driverRow.incentive;
  const approvalStatus = snapshot.policy.requireAdminApprovalForPayout ? "pending_approval" : "calculated";
  const basePayload: Record<string, unknown> = {
    payout_date: dateKey,
    driver_id: params.driverId,
    vehicle_id: driverRow.vehicleId,
    vehicle_type: driverRow.vehicleType,
    vehicle_category: driverRow.vehicleCategory,
    assigned_areas: driverRow.assignedAreas,
    verified_completed_parcels: inc.verifiedCompletedParcels,
    daily_parcel_target: inc.dailyParcelTarget,
    excluded_parcels_count: inc.excludedParcels.total,
    base_compensation: inc.baseCompensation,
    per_parcel_incentive: inc.perParcelIncentiveAmount,
    tier_bonus: inc.tierBonusAmount,
    on_time_bonus: inc.onTimeBonusAmount,
    route_distance_bonus: inc.routeDistanceBonusAmount,
    total_additional_incentives: inc.totalAdditionalIncentives,
    total_calculated_payout: inc.totalEstimatedPayout,
    active_tier_label: inc.activeTier?.label ?? null,
    credited_parcel_ids: inc.creditedParcelIds,
    calculation_breakdown: inc,
    approval_status: approvalStatus,
    updated_at: new Date().toISOString(),
  };

  const payload = existing
    ? {
        ...basePayload,
        deductions_amount: Number(existing.deductions_amount ?? 0),
        adjustments_amount: Number(existing.adjustments_amount ?? 0),
        adjustment_reason: existing.adjustment_reason ?? null,
      }
    : basePayload;

  let { data: saved, error: saveError } = await supabase
    .from("ftm_driver_incentive_payouts")
    .upsert(payload, { onConflict: "payout_date,driver_id" })
    .select("*")
    .single();

  if (saveError && isMissingColumnOrTableError(saveError) && !isMissingTableError(saveError)) {
    const retry = await supabase
      .from("ftm_driver_incentive_payouts")
      .upsert(basePayload, { onConflict: "payout_date,driver_id" })
      .select("*")
      .single();
    saved = retry.data;
    saveError = retry.error;
  }

  if (saveError) {
    if (isMissingTableError(saveError)) {
      return { skipped: true, migrationPending: true, reason: "Incentive payout migration pending." };
    }
    throw new Error(saveError.message || "Unable to save payout snapshot.");
  }

  // Insert database-level duplicate-credit locks for each newly credited parcel
  if (inc.creditedParcelIds.length > 0) {
    const creditRows = inc.creditedParcelIds.map((parcelId) => ({
      parcel_id: parcelId,
      payout_id: saved.id,
      driver_id: params.driverId,
      payout_date: dateKey,
    }));
    await supabase
      .from("ftm_driver_incentive_credits")
      .upsert(creditRows, { onConflict: "parcel_id", ignoreDuplicates: true });
  }

  await supabase.from("ftm_driver_incentive_audit_logs").insert({
    payout_id: saved.id,
    driver_id: params.driverId,
    action: existing ? "recalculated" : "calculated",
    actor_id: params.actorId ?? null,
    previous_total: existing ? Number(existing.total_calculated_payout) : null,
    new_total: inc.totalEstimatedPayout,
    details: {
      triggerSource: params.triggerSource || "manual",
      vehicleCategory: driverRow.vehicleCategory,
      verifiedCompletedParcels: inc.verifiedCompletedParcels,
      duplicateCreditsPrevented: inc.duplicateCreditsPrevented,
    },
  });

  if (inc.duplicateCreditsPrevented > 0) {
    await supabase.from("ftm_driver_incentive_audit_logs").insert({
      payout_id: saved.id,
      driver_id: params.driverId,
      action: "duplicate_credit_blocked",
      actor_id: params.actorId ?? null,
      details: { count: inc.duplicateCreditsPrevented, date: dateKey },
    });
  }

  return { payout: saved };
}

export async function reviewDriverPayout(
  supabase: { from: (table: string) => any },
  params: {
    payoutId: string;
    decision: "approved" | "rejected";
    remarks?: string | null;
    actorId: string;
  }
) {
  const { data: existing, error: findErr } = await supabase
    .from("ftm_driver_incentive_payouts")
    .select("*")
    .eq("id", params.payoutId)
    .maybeSingle();
  if (findErr) {
    if (isMissingTableError(findErr)) {
      throw Object.assign(new Error("Incentive payout migration pending."), { status: 503 });
    }
    throw new Error(findErr.message);
  }
  if (!existing) throw Object.assign(new Error("Payout record not found."), { status: 404 });

  const { data: updated, error: updateErr } = await supabase
    .from("ftm_driver_incentive_payouts")
    .update({
      approval_status: params.decision,
      approved_by: params.actorId,
      approved_at: new Date().toISOString(),
      approval_remarks: params.remarks ? String(params.remarks).slice(0, 500) : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", params.payoutId)
    .select("*")
    .single();
  if (updateErr) throw new Error(updateErr.message);

  await supabase.from("ftm_driver_incentive_audit_logs").insert({
    payout_id: params.payoutId,
    driver_id: existing.driver_id,
    action: params.decision,
    actor_id: params.actorId,
    previous_total: Number(existing.total_calculated_payout),
    new_total: Number(updated.total_calculated_payout),
    details: { remarks: params.remarks || null, previousStatus: existing.approval_status },
  });

  return updated;
}

export async function releaseDriverPayout(
  supabase: { from: (table: string) => any },
  params: {
    payoutId: string;
    remarks?: string | null;
    actorId: string;
  }
) {
  const { data: existing, error: findErr } = await supabase
    .from("ftm_driver_incentive_payouts")
    .select("*")
    .eq("id", params.payoutId)
    .maybeSingle();
  if (findErr) {
    if (isMissingTableError(findErr)) {
      throw Object.assign(new Error("Incentive payout migration pending."), { status: 503 });
    }
    throw new Error(findErr.message);
  }
  if (!existing) throw Object.assign(new Error("Payout record not found."), { status: 404 });
  if (existing.approval_status !== "approved") {
    throw Object.assign(
      new Error("Only approved payout records can be marked as released."),
      { status: 400 }
    );
  }

  const nowIso = new Date().toISOString();
  const nextRemarks = params.remarks
    ? [existing.approval_remarks, `Released: ${String(params.remarks).trim()}`].filter(Boolean).join(" | ").slice(0, 500)
    : existing.approval_remarks ?? null;

  const { data: updated, error: updateErr } = await supabase
    .from("ftm_driver_incentive_payouts")
    .update({
      approval_status: "released",
      released_by: params.actorId,
      released_at: nowIso,
      approval_remarks: nextRemarks,
      updated_at: nowIso,
    })
    .eq("id", params.payoutId)
    .select("*")
    .single();
  if (updateErr) {
    if (isMissingColumnOrTableError(updateErr)) {
      throw Object.assign(
        new Error("Run the updated 20261219_vehicle_inclusive_driver_incentives.sql migration in Supabase Studio to enable payout release tracking."),
        { status: 503 }
      );
    }
    throw new Error(updateErr.message);
  }

  await supabase.from("ftm_driver_incentive_audit_logs").insert({
    payout_id: params.payoutId,
    driver_id: existing.driver_id,
    action: "released",
    actor_id: params.actorId,
    previous_total: Number(existing.total_calculated_payout),
    new_total: Number(updated.total_calculated_payout),
    details: { remarks: params.remarks || null, previousStatus: existing.approval_status },
  });

  return updated;
}

export async function applyDriverPayoutAdjustment(
  supabase: { from: (table: string) => any },
  params: {
    payoutId: string;
    deductionsAmount: number;
    adjustmentsAmount: number;
    reason: string;
    actorId: string;
  }
) {
  const cleanReason = String(params.reason || "").trim().slice(0, 500);
  if (!cleanReason) {
    throw Object.assign(new Error("A reason is required for deductions or adjustments."), { status: 400 });
  }
  const deductions = Number(params.deductionsAmount);
  const adjustments = Number(params.adjustmentsAmount);
  if (!Number.isFinite(deductions) || deductions < 0) {
    throw Object.assign(new Error("Deductions amount must be a non-negative number."), { status: 400 });
  }
  if (!Number.isFinite(adjustments)) {
    throw Object.assign(new Error("Adjustments amount must be a valid finite number."), { status: 400 });
  }

  const { data: existing, error: findErr } = await supabase
    .from("ftm_driver_incentive_payouts")
    .select("*")
    .eq("id", params.payoutId)
    .maybeSingle();
  if (findErr) {
    if (isMissingTableError(findErr)) {
      throw Object.assign(new Error("Incentive payout migration pending."), { status: 503 });
    }
    throw new Error(findErr.message);
  }
  if (!existing) throw Object.assign(new Error("Payout record not found."), { status: 404 });
  if (existing.approval_status === "released") {
    throw Object.assign(new Error("Released payouts cannot be adjusted."), { status: 400 });
  }

  const baseComp = Number(existing.base_compensation ?? 0);
  const addIncentives = Number(existing.total_additional_incentives ?? 0);
  const newTotal = Number(Math.max(0, baseComp + addIncentives + adjustments - deductions).toFixed(2));
  const nowIso = new Date().toISOString();

  const { data: updated, error: updateErr } = await supabase
    .from("ftm_driver_incentive_payouts")
    .update({
      deductions_amount: Number(deductions.toFixed(2)),
      adjustments_amount: Number(adjustments.toFixed(2)),
      adjustment_reason: cleanReason,
      total_calculated_payout: newTotal,
      updated_at: nowIso,
    })
    .eq("id", params.payoutId)
    .select("*")
    .single();
  if (updateErr) {
    if (isMissingColumnOrTableError(updateErr)) {
      throw Object.assign(
        new Error("Run the updated 20261219_vehicle_inclusive_driver_incentives.sql migration in Supabase Studio to enable deductions and adjustments."),
        { status: 503 }
      );
    }
    throw new Error(updateErr.message);
  }

  await supabase.from("ftm_driver_incentive_audit_logs").insert({
    payout_id: params.payoutId,
    driver_id: existing.driver_id,
    action: "adjustment_applied",
    actor_id: params.actorId,
    previous_total: Number(existing.total_calculated_payout),
    new_total: newTotal,
    details: {
      deductionsAmount: Number(deductions.toFixed(2)),
      adjustmentsAmount: Number(adjustments.toFixed(2)),
      reason: cleanReason,
    },
  });

  return updated;
}
