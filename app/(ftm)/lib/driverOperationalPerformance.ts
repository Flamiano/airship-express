/**
 * Pure operational driver performance calculation engine for all fleet vehicle types.
 *
 * Strictly operational:
 * - Tracks delivery execution, verification, timeliness, and workload only.
 * - Counts completed deliveries ONLY when verified via proof of delivery (POD).
 * - Deduplicates parcels and trips by ID to prevent double counting.
 * - Distinguishes verified completed, unverified completed, pending, in-transit,
 *   returned, failed, and cancelled parcels accurately.
 * - Evaluates drivers fairly within their vehicle category and workload context.
 */

import {
  classifyVehicleCategory,
  VEHICLE_CATEGORY_ORDER,
  type VehicleCategoryKey,
} from "./driverIncentives";
import {
  classifyMotorcycleWorkloadTier,
  DEFAULT_MOTORCYCLE_DAILY_TARGET,
  DEFAULT_MOTORCYCLE_SUGGESTED_LIMIT,
  determineWorkflowForVehicle,
  type TransportationWorkflowMode,
} from "./transportationWorkflows";

export type ParcelOperationalBucket =
  | "verified_completed"
  | "unverified_completed"
  | "in_transit"
  | "pending"
  | "returned"
  | "failed"
  | "cancelled";

export type OperationalPerformanceStatus =
  | "Top Performer"
  | "On Track"
  | "Needs Review"
  | "At Risk";

export const VEHICLE_CATEGORY_LABELS: Record<VehicleCategoryKey, string> = {
  motorcycle: "Motorcycle",
  car: "Car / Sedan / MPV",
  van: "Van / L300",
  pickup_truck: "Pickup / Light Truck",
  medium_truck: "Medium Truck",
  heavy_truck: "Heavy Truck",
};

export type OperationalParcelInput = {
  id: string;
  tracking_number?: string | null;
  destination_address?: string | null;
  dropoff_address?: string | null;
  destination?: string | null;
  address?: string | null;
  status?: string | null;
  priority?: string | null;
  weight_kg?: number | string | null;
  driver_id?: string | null;
  vehicle_id?: string | null;
  trip_id?: string | null;
  route_plan_id?: string | null;
  booking_id?: string | null;
  proof_of_delivery_url?: string | null;
  pod_photo_url?: string | null;
  delivery_photo_url?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type OperationalTripInput = {
  id: string;
  driver_id?: string | null;
  vehicle_id?: string | null;
  route_plan_id?: string | null;
  status?: string | null;
  from_location?: string | null;
  to_location?: string | null;
  distance_km?: number | string | null;
  actual_distance_km?: number | string | null;
  estimated_arrival?: string | null;
  actual_arrival?: string | null;
  completed_at?: string | null;
  eta_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type OperationalPodInput = {
  trip_id?: string | null;
  parcel_id?: string | null;
  driver_id?: string | null;
  receiver_name?: string | null;
  receiver_signature_url?: string | null;
  delivery_photo_url?: string | null;
  delivered_at?: string | null;
};

export type OperationalDriverInput = {
  driverId: string;
  driverName: string;
  email: string | null;
  phone: string | null;
  avatarUrl: string | null;
  employeeId: string | null;
  jobPosition: string | null;
  dispatchStatus: string;
  vehicleId: string | null;
  vehiclePlate: string;
  vehicleType: string;
  capacityKg: number | null;
  isDesignatedVehicle: boolean;
  designatedAreas: Array<{ areaKey: string; barangay: string; city: string; label: string }>;
};

export type PeriodPerformanceMetrics = {
  totalAssignedParcels: number;
  verifiedCompletedDeliveries: number;
  unverifiedCompletedCount: number;
  pendingDeliveries: number;
  inTransitDeliveries: number;
  returnedParcels: number;
  failedDeliveries: number;
  cancelledDeliveries: number;
  completedTrips: number;
  activeTrips: number;
  deliverySuccessRatePct: number | null;
  onTimeDeliveryRatePct: number | null;
  duplicateParcelsExcluded: number;
};

export type DriverWorkloadSummary = {
  activeParcels: number;
  activeTrips: number;
  activeWeightKg: number;
  completedParcels: number;
  completedTrips: number;
  completedWeightKg: number;
};

export type DriverParcelDetailRow = {
  id: string;
  trackingNumber: string;
  destinationAddress: string;
  status: string;
  operationalBucket: ParcelOperationalBucket;
  podVerified: boolean;
  weightKg: number;
  priority: string;
  tripId: string | null;
  updatedAt: string | null;
};

export type DriverTripDetailRow = {
  id: string;
  status: string;
  fromLocation: string | null;
  toLocation: string | null;
  distanceKm: number;
  onTime: boolean | null;
  podVerified: boolean;
  completedAt: string | null;
  createdAt: string | null;
};

export type MotorcyclePerformanceMetrics = {
  dailyDeliveryTarget: number;
  suggestedDailyLimit: number;
  todayVerifiedDeliveries: number;
  dailyTargetProgressPct: number;
  workloadTierLabel: string;
  workloadTierKey: string;
};

export type TruckBulkPerformanceMetrics = {
  completedTrips: number;
  pendingTrips: number;
  activeTrips: number;
  transportedCargoKg: number;
  deliveredSupplyQuantity: number;
  completedShipments: number;
  returnedCargoCount: number;
  deliverySuccessRatePct: number | null;
};

export type DriverOperationalSummary = {
  driverId: string;
  driverName: string;
  email: string | null;
  phone: string | null;
  avatarUrl: string | null;
  employeeId: string | null;
  jobPosition: string | null;
  dispatchStatus: string;
  vehicleId: string | null;
  vehiclePlate: string;
  vehicleType: string;
  vehicleCategory: VehicleCategoryKey;
  vehicleCategoryLabel: string;
  workflowMode: TransportationWorkflowMode;
  capacityKg: number | null;
  isDesignatedVehicle: boolean;
  designatedAreas: Array<{ areaKey: string; barangay: string; city: string; label: string }>;
  totalAssignedParcels: number;
  verifiedCompletedDeliveries: number;
  unverifiedCompletedCount: number;
  pendingDeliveries: number;
  inTransitDeliveries: number;
  returnedParcels: number;
  failedDeliveries: number;
  cancelledDeliveries: number;
  duplicateParcelsExcluded: number;
  onTimeDeliveryRatePct: number | null;
  deliverySuccessRatePct: number | null;
  totalCompletedTrips: number;
  activeTripsCount: number;
  totalTripsCount: number;
  totalDistanceKm: number;
  workload: DriverWorkloadSummary;
  motorcycleMetrics: MotorcyclePerformanceMetrics;
  truckMetrics: TruckBulkPerformanceMetrics;
  periodBreakdown: {
    daily: PeriodPerformanceMetrics;
    weekly: PeriodPerformanceMetrics;
    monthly: PeriodPerformanceMetrics;
  };
  performanceScore: number;
  performanceStatus: OperationalPerformanceStatus;
  categoryRank: number;
  categoryPeerCount: number;
  overallRank: number;
  recentParcels: DriverParcelDetailRow[];
  recentTrips: DriverTripDetailRow[];
};

export type OperationalTrendPoint = {
  key: string;
  label: string;
  verifiedCompleted: number;
  pending: number;
  inTransit: number;
  returned: number;
  failed: number;
  cancelled: number;
  completedTrips: number;
  successRatePct: number | null;
};

export type VehicleCategoryOperationalStat = {
  category: VehicleCategoryKey;
  label: string;
  registeredVehicles: number;
  activeDrivers: number;
  totalAssignedParcels: number;
  verifiedCompletedDeliveries: number;
  pendingDeliveries: number;
  inTransitDeliveries: number;
  returnedParcels: number;
  failedDeliveries: number;
  cancelledDeliveries: number;
  totalCompletedTrips: number;
  activeWorkloadParcels: number;
  avgSuccessRatePct: number | null;
  avgOnTimeRatePct: number | null;
  topDriverName: string | null;
};

export type DriverOperationalPerformanceSnapshot = {
  anchorDate: string;
  startDate: string;
  endDate: string;
  kpis: {
    totalDrivers: number;
    totalAssignedParcels: number;
    verifiedCompletedDeliveries: number;
    unverifiedCompletedCount: number;
    pendingDeliveries: number;
    inTransitDeliveries: number;
    returnedParcels: number;
    failedDeliveries: number;
    cancelledDeliveries: number;
    duplicateParcelsExcluded: number;
    totalCompletedTrips: number;
    activeTripsCount: number;
    activeWorkloadParcels: number;
    completedWorkloadParcels: number;
    totalDistanceKm: number;
    avgDeliverySuccessRatePct: number | null;
    avgOnTimeDeliveryRatePct: number | null;
  };
  statusDistribution: Array<{ key: string; label: string; count: number; color: string }>;
  periodComparison: {
    daily: PeriodPerformanceMetrics;
    weekly: PeriodPerformanceMetrics;
    monthly: PeriodPerformanceMetrics;
  };
  trends: {
    daily: OperationalTrendPoint[];
    weekly: OperationalTrendPoint[];
    monthly: OperationalTrendPoint[];
  };
  vehicleCategoryStats: VehicleCategoryOperationalStat[];
  drivers: DriverOperationalSummary[];
  totalDriverCount: number;
};

const ON_TIME_GRACE_MS = 10 * 60_000;

function toManilaDateKey(isoValue: unknown): string | null {
  if (!isoValue) return null;
  const raw = String(isoValue).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const ms = new Date(raw).getTime();
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + 8 * 60 * 60_000).toISOString().slice(0, 10);
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const ms = Date.parse(`${dateKey}T00:00:00Z`);
  if (!Number.isFinite(ms)) return dateKey;
  return new Date(ms + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

function enumerateDateKeys(startDate: string, endDate: string, maxDays = 62): string[] {
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return [endDate];
  const keys: string[] = [];
  for (let ms = startMs, i = 0; ms <= endMs && i < maxDays; ms += 86_400_000, i += 1) {
    keys.push(new Date(ms).toISOString().slice(0, 10));
  }
  return keys.length ? keys : [endDate];
}

function formatShortDayLabel(dateKey: string): string {
  const ms = Date.parse(`${dateKey}T00:00:00Z`);
  if (!Number.isFinite(ms)) return dateKey;
  return new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function formatShortMonthLabel(monthKey: string): string {
  const ms = Date.parse(`${monthKey}-01T00:00:00Z`);
  if (!Number.isFinite(ms)) return monthKey;
  return new Date(ms).toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
}

function avgNullable(values: Array<number | null>): number | null {
  const valid = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (!valid.length) return null;
  return Number((valid.reduce((sum, v) => sum + v, 0) / valid.length).toFixed(1));
}

function isCompletedTripStatus(status: unknown): boolean {
  const s = String(status || "").trim().toLowerCase();
  return /\b(completed|complete|delivered)\b/.test(s) && !/cancel|fail|return|void/.test(s);
}

function isActiveTripStatus(status: unknown): boolean {
  const s = String(status || "").trim().toLowerCase();
  if (/deliver|complete|cancel|return|fail|closed|void/.test(s)) return false;
  return /\b(assigned|accepted|scheduled|pending|dispatch|picked|pickup|in transit|in_transit|en route|delivering|active|moving|delayed)\b/.test(
    s.replace(/_/g, " ")
  );
}

function normalizeParcelStatusToken(status: unknown): string {
  return String(status || "")
    .trim()
    .toLowerCase()
    .replace(/[\s\-]+/g, "_");
}

function getParcelWeightKg(parcel: OperationalParcelInput): number {
  const n = Number(parcel.weight_kg ?? 0);
  return Number.isFinite(n) && n > 0 ? Number(n.toFixed(2)) : 0;
}

function getParcelDateKey(parcel: OperationalParcelInput): string | null {
  return toManilaDateKey(parcel.updated_at ?? parcel.created_at);
}

function getTripDateKey(trip: OperationalTripInput): string | null {
  return toManilaDateKey(trip.completed_at ?? trip.actual_arrival ?? trip.updated_at ?? trip.created_at);
}

function getTripDistanceKm(trip: OperationalTripInput): number {
  const actual = Number(trip.actual_distance_km ?? trip.distance_km ?? 0);
  return Number.isFinite(actual) && actual > 0 ? Number(actual.toFixed(2)) : 0;
}

function getTripOnTime(
  trip: OperationalTripInput,
  deadlineByRoutePlanId: Map<string, string>
): boolean | null {
  if (!isCompletedTripStatus(trip.status)) return null;
  const completedRaw = trip.completed_at ?? trip.actual_arrival ?? trip.updated_at;
  const deadlineRaw =
    trip.eta_at ??
    trip.estimated_arrival ??
    (trip.route_plan_id ? deadlineByRoutePlanId.get(String(trip.route_plan_id)) ?? null : null);
  if (!completedRaw || !deadlineRaw) return null;
  const completedMs = new Date(String(completedRaw)).getTime();
  const deadlineMs = new Date(String(deadlineRaw)).getTime();
  if (!Number.isFinite(completedMs) || !Number.isFinite(deadlineMs)) return null;
  return completedMs <= deadlineMs + ON_TIME_GRACE_MS;
}

export function isPodVerifiedRecord(pod: OperationalPodInput | null | undefined): boolean {
  if (!pod || typeof pod !== "object") return false;
  return Boolean(
    String(pod.delivery_photo_url || "").trim() ||
      String(pod.receiver_signature_url || "").trim() ||
      String(pod.delivered_at || "").trim() ||
      String(pod.receiver_name || "").trim()
  );
}

export function buildPodVerificationSets(proofs: OperationalPodInput[]): {
  verifiedTripIds: Set<string>;
  verifiedParcelIds: Set<string>;
} {
  const verifiedTripIds = new Set<string>();
  const verifiedParcelIds = new Set<string>();
  for (const pod of proofs) {
    if (!isPodVerifiedRecord(pod)) continue;
    if (pod.trip_id) verifiedTripIds.add(String(pod.trip_id));
    if (pod.parcel_id) verifiedParcelIds.add(String(pod.parcel_id));
  }
  return { verifiedTripIds, verifiedParcelIds };
}

export type ParcelEventOutcome = "returned" | "failed" | "cancelled";

export function classifyParcelOperationalBucket(
  parcel: OperationalParcelInput,
  verifiedTripIds: Set<string>,
  verifiedParcelIds: Set<string>,
  parcelOutcomeById?: Map<string, ParcelEventOutcome>
): { bucket: ParcelOperationalBucket; podVerified: boolean } {
  const status = normalizeParcelStatusToken(parcel.status);
  const id = String(parcel.id || "");
  const tripId = parcel.trip_id ? String(parcel.trip_id) : "";
  const hasInlinePod = Boolean(
    String(parcel.proof_of_delivery_url || "").trim() ||
      String(parcel.pod_photo_url || "").trim() ||
      String(parcel.delivery_photo_url || "").trim()
  );
  const podVerified = hasInlinePod || verifiedParcelIds.has(id) || (tripId ? verifiedTripIds.has(tripId) : false);
  const eventOutcome = parcelOutcomeById?.get(id) || null;

  if (/^(cancelled|canceled|void)$/.test(status)) {
    return { bucket: "cancelled", podVerified: false };
  }
  if (/^(returned|return_to_origin|returned_to_origin|returning|rts)$/.test(status)) {
    return { bucket: "returned", podVerified: false };
  }
  if (/^(failed|failed_delivery|rejected|undelivered|missing|lost)$/.test(status)) {
    return { bucket: "failed", podVerified: false };
  }
  if (/^(delivered|completed|complete)$/.test(status)) {
    return {
      bucket: podVerified ? "verified_completed" : "unverified_completed",
      podVerified,
    };
  }
  // If parcels.status fell back to 'delayed' (or remains non-terminal) while trip_stops/trip_events
  // recorded an authoritative failure, return, or cancellation, honor the event outcome.
  if (eventOutcome === "cancelled") {
    return { bucket: "cancelled", podVerified: false };
  }
  if (eventOutcome === "returned") {
    return { bucket: "returned", podVerified: false };
  }
  if (eventOutcome === "failed") {
    return { bucket: "failed", podVerified: false };
  }
  if (/^(in_transit|out_for_delivery|en_route|delivering|active|moving|delayed)$/.test(status)) {
    return { bucket: "in_transit", podVerified: false };
  }
  return { bucket: "pending", podVerified: false };
}

export function computePeriodMetrics(
  parcels: OperationalParcelInput[],
  trips: OperationalTripInput[],
  verifiedTripIds: Set<string>,
  verifiedParcelIds: Set<string>,
  deadlineByRoutePlanId: Map<string, string>,
  parcelOutcomeById?: Map<string, ParcelEventOutcome>
): PeriodPerformanceMetrics {
  const seenParcels = new Set<string>();
  let duplicateParcelsExcluded = 0;

  let verifiedCompletedDeliveries = 0;
  let unverifiedCompletedCount = 0;
  let pendingDeliveries = 0;
  let inTransitDeliveries = 0;
  let returnedParcels = 0;
  let failedDeliveries = 0;
  let cancelledDeliveries = 0;

  for (const parcel of parcels) {
    const pid = String(parcel.id || "").trim();
    if (!pid) continue;
    if (seenParcels.has(pid)) {
      duplicateParcelsExcluded += 1;
      continue;
    }
    seenParcels.add(pid);

    const { bucket } = classifyParcelOperationalBucket(
      parcel,
      verifiedTripIds,
      verifiedParcelIds,
      parcelOutcomeById
    );
    switch (bucket) {
      case "verified_completed":
        verifiedCompletedDeliveries += 1;
        break;
      case "unverified_completed":
        unverifiedCompletedCount += 1;
        break;
      case "pending":
        pendingDeliveries += 1;
        break;
      case "in_transit":
        inTransitDeliveries += 1;
        break;
      case "returned":
        returnedParcels += 1;
        break;
      case "failed":
        failedDeliveries += 1;
        break;
      case "cancelled":
        cancelledDeliveries += 1;
        break;
    }
  }

  const seenTrips = new Set<string>();
  let completedTrips = 0;
  let activeTrips = 0;
  let onTimeChecked = 0;
  let onTimePassed = 0;

  for (const trip of trips) {
    const tid = String(trip.id || "").trim();
    if (!tid || seenTrips.has(tid)) continue;
    seenTrips.add(tid);

    if (isCompletedTripStatus(trip.status)) {
      completedTrips += 1;
      const onTime = getTripOnTime(trip, deadlineByRoutePlanId);
      if (onTime !== null) {
        onTimeChecked += 1;
        if (onTime) onTimePassed += 1;
      }
    } else if (isActiveTripStatus(trip.status)) {
      activeTrips += 1;
    }
  }

  const totalAssignedParcels = seenParcels.size;
  const resolved =
    verifiedCompletedDeliveries +
    unverifiedCompletedCount +
    returnedParcels +
    failedDeliveries +
    cancelledDeliveries;

  const deliverySuccessRatePct =
    resolved > 0 ? Number(((verifiedCompletedDeliveries / resolved) * 100).toFixed(1)) : null;
  const onTimeDeliveryRatePct =
    onTimeChecked > 0 ? Number(((onTimePassed / onTimeChecked) * 100).toFixed(1)) : null;

  return {
    totalAssignedParcels,
    verifiedCompletedDeliveries,
    unverifiedCompletedCount,
    pendingDeliveries,
    inTransitDeliveries,
    returnedParcels,
    failedDeliveries,
    cancelledDeliveries,
    completedTrips,
    activeTrips,
    deliverySuccessRatePct,
    onTimeDeliveryRatePct,
    duplicateParcelsExcluded,
  };
}

export function computeOperationalScoreAndStatus(
  metrics: PeriodPerformanceMetrics
): { score: number; status: OperationalPerformanceStatus } {
  const exceptions = metrics.returnedParcels + metrics.failedDeliveries + metrics.cancelledDeliveries;
  const resolved =
    metrics.verifiedCompletedDeliveries + metrics.unverifiedCompletedCount + exceptions;

  if (resolved === 0) {
    const score = metrics.pendingDeliveries + metrics.inTransitDeliveries > 0 ? 75 : 70;
    return { score, status: "On Track" };
  }

  const successComponent = metrics.deliverySuccessRatePct ?? 0;
  const onTimeComponent = metrics.onTimeDeliveryRatePct ?? successComponent;
  const exceptionRate = resolved > 0 ? (exceptions / resolved) * 100 : 0;
  const cleanlinessComponent = Math.max(0, 100 - exceptionRate);

  const score = Number(
    Math.min(
      100,
      Math.max(0, successComponent * 0.55 + onTimeComponent * 0.3 + cleanlinessComponent * 0.15)
    ).toFixed(1)
  );

  let status: OperationalPerformanceStatus;
  if (score >= 85 && metrics.verifiedCompletedDeliveries >= 1) {
    status = "Top Performer";
  } else if (score >= 70) {
    status = "On Track";
  } else if (score >= 50) {
    status = "Needs Review";
  } else {
    status = "At Risk";
  }

  return { score, status };
}

function buildTrendSeries(
  buckets: Array<{ key: string; label: string; parcels: OperationalParcelInput[]; trips: OperationalTripInput[] }>,
  verifiedTripIds: Set<string>,
  verifiedParcelIds: Set<string>,
  deadlineByRoutePlanId: Map<string, string>,
  parcelOutcomeById?: Map<string, ParcelEventOutcome>
): OperationalTrendPoint[] {
  return buckets.map((b) => {
    const m = computePeriodMetrics(
      b.parcels,
      b.trips,
      verifiedTripIds,
      verifiedParcelIds,
      deadlineByRoutePlanId,
      parcelOutcomeById
    );
    return {
      key: b.key,
      label: b.label,
      verifiedCompleted: m.verifiedCompletedDeliveries,
      pending: m.pendingDeliveries,
      inTransit: m.inTransitDeliveries,
      returned: m.returnedParcels,
      failed: m.failedDeliveries,
      cancelled: m.cancelledDeliveries,
      completedTrips: m.completedTrips,
      successRatePct: m.deliverySuccessRatePct,
    };
  });
}

function filterByDateRange<T>(rows: T[], getDate: (row: T) => string | null, startDate: string, endDate: string): T[] {
  return rows.filter((r) => {
    const dk = getDate(r);
    return Boolean(dk && dk >= startDate && dk <= endDate);
  });
}

export function evaluateFleetOperationalPerformance(input: {
  anchorDate: string;
  startDate: string;
  endDate: string;
  drivers: OperationalDriverInput[];
  parcelsByDriver: Map<string, OperationalParcelInput[]>;
  tripsByDriver: Map<string, OperationalTripInput[]>;
  proofsOfDelivery: OperationalPodInput[];
  deadlineByRoutePlanId: Map<string, string>;
  registeredVehiclesByCategory: Record<VehicleCategoryKey, number>;
  categoryFilter?: VehicleCategoryKey | "all";
  performanceStatusFilter?: OperationalPerformanceStatus | "all";
  motorcycleDailyTarget?: number;
  motorcycleSuggestedLimit?: number;
  supplyQuantitiesByTripId?: Map<string, number>;
  verifiedParcelIds?: Set<string>;
  parcelOutcomeById?: Map<string, ParcelEventOutcome>;
}): DriverOperationalPerformanceSnapshot {
  const {
    anchorDate,
    startDate,
    endDate,
    drivers,
    parcelsByDriver,
    tripsByDriver,
    proofsOfDelivery,
    deadlineByRoutePlanId,
    registeredVehiclesByCategory,
    categoryFilter = "all",
    performanceStatusFilter = "all",
    motorcycleDailyTarget = DEFAULT_MOTORCYCLE_DAILY_TARGET,
    motorcycleSuggestedLimit = DEFAULT_MOTORCYCLE_SUGGESTED_LIMIT,
    supplyQuantitiesByTripId = new Map<string, number>(),
    verifiedParcelIds: extraVerifiedParcelIds,
    parcelOutcomeById,
  } = input;

  const { verifiedTripIds, verifiedParcelIds } = buildPodVerificationSets(proofsOfDelivery);
  if (extraVerifiedParcelIds) {
    for (const pid of extraVerifiedParcelIds) {
      if (pid) verifiedParcelIds.add(String(pid));
    }
  }

  const dailyStart = endDate;
  const weeklyStart = shiftDateKey(endDate, -6);
  const monthlyStart = shiftDateKey(endDate, -29);

  const allSummaries: DriverOperationalSummary[] = drivers.map((driver) => {
    const allDriverParcels = parcelsByDriver.get(driver.driverId) || [];
    const allDriverTrips = tripsByDriver.get(driver.driverId) || [];

    const rangeParcels = filterByDateRange(allDriverParcels, getParcelDateKey, startDate, endDate);
    const rangeTrips = filterByDateRange(allDriverTrips, getTripDateKey, startDate, endDate);

    const rangeMetrics = computePeriodMetrics(
      rangeParcels,
      rangeTrips,
      verifiedTripIds,
      verifiedParcelIds,
      deadlineByRoutePlanId,
      parcelOutcomeById
    );
    const dailyMetrics = computePeriodMetrics(
      filterByDateRange(allDriverParcels, getParcelDateKey, dailyStart, endDate),
      filterByDateRange(allDriverTrips, getTripDateKey, dailyStart, endDate),
      verifiedTripIds,
      verifiedParcelIds,
      deadlineByRoutePlanId,
      parcelOutcomeById
    );
    const weeklyMetrics = computePeriodMetrics(
      filterByDateRange(allDriverParcels, getParcelDateKey, weeklyStart, endDate),
      filterByDateRange(allDriverTrips, getTripDateKey, weeklyStart, endDate),
      verifiedTripIds,
      verifiedParcelIds,
      deadlineByRoutePlanId,
      parcelOutcomeById
    );
    const monthlyMetrics = computePeriodMetrics(
      filterByDateRange(allDriverParcels, getParcelDateKey, monthlyStart, endDate),
      filterByDateRange(allDriverTrips, getTripDateKey, monthlyStart, endDate),
      verifiedTripIds,
      verifiedParcelIds,
      deadlineByRoutePlanId,
      parcelOutcomeById
    );

    const seenParcelIds = new Set<string>();
    let activeWeightKg = 0;
    let completedWeightKg = 0;
    const recentParcels: DriverParcelDetailRow[] = [];

    for (const p of rangeParcels) {
      const pid = String(p.id || "").trim();
      if (!pid || seenParcelIds.has(pid)) continue;
      seenParcelIds.add(pid);
      const { bucket, podVerified } = classifyParcelOperationalBucket(
        p,
        verifiedTripIds,
        verifiedParcelIds,
        parcelOutcomeById
      );
      const weightKg = getParcelWeightKg(p);
      if (bucket === "pending" || bucket === "in_transit") activeWeightKg += weightKg;
      if (bucket === "verified_completed") completedWeightKg += weightKg;
      if (recentParcels.length < 30) {
        recentParcels.push({
          id: pid,
          trackingNumber: String(p.tracking_number || pid),
          destinationAddress: String(p.destination_address || p.dropoff_address || p.destination || p.address || "—"),
          status: String(p.status || "pending"),
          operationalBucket: bucket,
          podVerified,
          weightKg,
          priority: String(p.priority || "Normal"),
          tripId: p.trip_id ? String(p.trip_id) : null,
          updatedAt: p.updated_at ? String(p.updated_at) : p.created_at ? String(p.created_at) : null,
        });
      }
    }

    const seenTripIds = new Set<string>();
    let totalDistanceKm = 0;
    let pendingTripsCount = 0;
    let activeTransitTripsCount = 0;
    let transportedCargoKg = 0;
    let deliveredSupplyQuantity = 0;
    let returnedTripsOrCargo = 0;
    let podVerifiedTripsCount = 0;
    const recentTrips: DriverTripDetailRow[] = [];

    for (const t of rangeTrips) {
      const tid = String(t.id || "").trim();
      if (!tid || seenTripIds.has(tid)) continue;
      seenTripIds.add(tid);
      const dist = getTripDistanceKm(t);
      totalDistanceKm += dist;
      const tStatus = String(t.status || "").toLowerCase();
      const hasPod = verifiedTripIds.has(tid);
      const tripLoad = Number((t as Record<string, unknown>).load_kg ?? 0);
      if (isCompletedTripStatus(t.status)) {
        if (hasPod) podVerifiedTripsCount += 1;
        if (Number.isFinite(tripLoad) && tripLoad > 0) transportedCargoKg += tripLoad;
        if (hasPod) deliveredSupplyQuantity += supplyQuantitiesByTripId.get(tid) ?? 0;
      } else if (/return/.test(tStatus)) {
        returnedTripsOrCargo += 1;
      } else if (/assigned|accepted|scheduled|pending/.test(tStatus)) {
        pendingTripsCount += 1;
      } else if (isActiveTripStatus(t.status)) {
        activeTransitTripsCount += 1;
      }
      if (recentTrips.length < 25) {
        recentTrips.push({
          id: tid,
          status: String(t.status || "Pending"),
          fromLocation: t.from_location ? String(t.from_location) : null,
          toLocation: t.to_location ? String(t.to_location) : null,
          distanceKm: dist,
          onTime: getTripOnTime(t, deadlineByRoutePlanId),
          podVerified: hasPod,
          completedAt: t.completed_at ? String(t.completed_at) : t.actual_arrival ? String(t.actual_arrival) : null,
          createdAt: t.created_at ? String(t.created_at) : null,
        });
      }
    }

    const { score, status } = computeOperationalScoreAndStatus(rangeMetrics);
    const vehicleCategory = classifyVehicleCategory(driver.vehicleType);
    const workflowMode = determineWorkflowForVehicle(driver.vehicleType);

    const todayVerified = dailyMetrics.verifiedCompletedDeliveries;
    const workloadTier = classifyMotorcycleWorkloadTier(todayVerified || dailyMetrics.totalAssignedParcels);
    const dailyTargetProgressPct =
      motorcycleDailyTarget > 0
        ? Number(Math.min(100, (todayVerified / motorcycleDailyTarget) * 100).toFixed(1))
        : 0;

    const totalTruckCargoKg = Number(
      (transportedCargoKg > 0 ? transportedCargoKg : completedWeightKg).toFixed(2)
    );
    const returnedCargoCount = rangeMetrics.returnedParcels + returnedTripsOrCargo;
    const truckResolvedTrips = podVerifiedTripsCount + returnedTripsOrCargo;
    const truckSuccessRate =
      truckResolvedTrips > 0
        ? Number(((podVerifiedTripsCount / truckResolvedTrips) * 100).toFixed(1))
        : rangeMetrics.deliverySuccessRatePct;

    return {
      driverId: driver.driverId,
      driverName: driver.driverName,
      email: driver.email,
      phone: driver.phone,
      avatarUrl: driver.avatarUrl,
      employeeId: driver.employeeId,
      jobPosition: driver.jobPosition,
      dispatchStatus: driver.dispatchStatus,
      vehicleId: driver.vehicleId,
      vehiclePlate: driver.vehiclePlate,
      vehicleType: driver.vehicleType,
      vehicleCategory,
      vehicleCategoryLabel: VEHICLE_CATEGORY_LABELS[vehicleCategory],
      workflowMode,
      capacityKg: driver.capacityKg,
      isDesignatedVehicle: driver.isDesignatedVehicle,
      designatedAreas: driver.designatedAreas,
      totalAssignedParcels: rangeMetrics.totalAssignedParcels,
      verifiedCompletedDeliveries: rangeMetrics.verifiedCompletedDeliveries,
      unverifiedCompletedCount: rangeMetrics.unverifiedCompletedCount,
      pendingDeliveries: rangeMetrics.pendingDeliveries,
      inTransitDeliveries: rangeMetrics.inTransitDeliveries,
      returnedParcels: rangeMetrics.returnedParcels,
      failedDeliveries: rangeMetrics.failedDeliveries,
      cancelledDeliveries: rangeMetrics.cancelledDeliveries,
      duplicateParcelsExcluded: rangeMetrics.duplicateParcelsExcluded,
      onTimeDeliveryRatePct: rangeMetrics.onTimeDeliveryRatePct,
      deliverySuccessRatePct: rangeMetrics.deliverySuccessRatePct,
      totalCompletedTrips: rangeMetrics.completedTrips,
      activeTripsCount: rangeMetrics.activeTrips,
      totalTripsCount: seenTripIds.size,
      totalDistanceKm: Number(totalDistanceKm.toFixed(2)),
      workload: {
        activeParcels: rangeMetrics.pendingDeliveries + rangeMetrics.inTransitDeliveries,
        activeTrips: rangeMetrics.activeTrips,
        activeWeightKg: Number(activeWeightKg.toFixed(2)),
        completedParcels: rangeMetrics.verifiedCompletedDeliveries,
        completedTrips: rangeMetrics.completedTrips,
        completedWeightKg: Number(completedWeightKg.toFixed(2)),
      },
      motorcycleMetrics: {
        dailyDeliveryTarget: motorcycleDailyTarget,
        suggestedDailyLimit: motorcycleSuggestedLimit,
        todayVerifiedDeliveries: todayVerified,
        dailyTargetProgressPct,
        workloadTierLabel: workloadTier.label,
        workloadTierKey: workloadTier.key,
      },
      truckMetrics: {
        completedTrips: podVerifiedTripsCount > 0 ? podVerifiedTripsCount : rangeMetrics.completedTrips,
        pendingTrips: pendingTripsCount,
        activeTrips: activeTransitTripsCount,
        transportedCargoKg: totalTruckCargoKg,
        deliveredSupplyQuantity,
        completedShipments: rangeMetrics.verifiedCompletedDeliveries + (podVerifiedTripsCount > 0 ? 0 : 0),
        returnedCargoCount,
        deliverySuccessRatePct: truckSuccessRate,
      },
      periodBreakdown: {
        daily: dailyMetrics,
        weekly: weeklyMetrics,
        monthly: monthlyMetrics,
      },
      performanceScore: score,
      performanceStatus: status,
      categoryRank: 1,
      categoryPeerCount: 1,
      overallRank: 1,
      recentParcels,
      recentTrips,
    };
  });

  // Fair per-vehicle-category rankings
  const byCategory = new Map<VehicleCategoryKey, DriverOperationalSummary[]>();
  for (const d of allSummaries) {
    const arr = byCategory.get(d.vehicleCategory) || [];
    arr.push(d);
    byCategory.set(d.vehicleCategory, arr);
  }
  const sortRank = (a: DriverOperationalSummary, b: DriverOperationalSummary) =>
    b.performanceScore - a.performanceScore ||
    (b.deliverySuccessRatePct ?? -1) - (a.deliverySuccessRatePct ?? -1) ||
    (b.onTimeDeliveryRatePct ?? -1) - (a.onTimeDeliveryRatePct ?? -1) ||
    b.verifiedCompletedDeliveries - a.verifiedCompletedDeliveries ||
    a.driverName.localeCompare(b.driverName);

  for (const list of byCategory.values()) {
    list.sort(sortRank);
    list.forEach((d, idx) => {
      d.categoryRank = idx + 1;
      d.categoryPeerCount = list.length;
    });
  }

  const overallSorted = [...allSummaries].sort(sortRank);
  overallSorted.forEach((d, idx) => {
    d.overallRank = idx + 1;
  });

  const filteredDrivers = overallSorted.filter((d) => {
    if (categoryFilter !== "all" && d.vehicleCategory !== categoryFilter) return false;
    if (performanceStatusFilter !== "all" && d.performanceStatus !== performanceStatusFilter) return false;
    return true;
  });

  const scopedDriverIds = new Set(filteredDrivers.map((d) => d.driverId));
  const scopedAllParcels: OperationalParcelInput[] = [];
  const scopedAllTrips: OperationalTripInput[] = [];
  for (const id of scopedDriverIds) {
    scopedAllParcels.push(...(parcelsByDriver.get(id) || []));
    scopedAllTrips.push(...(tripsByDriver.get(id) || []));
  }

  const fleetRange = computePeriodMetrics(
    filterByDateRange(scopedAllParcels, getParcelDateKey, startDate, endDate),
    filterByDateRange(scopedAllTrips, getTripDateKey, startDate, endDate),
    verifiedTripIds,
    verifiedParcelIds,
    deadlineByRoutePlanId,
    parcelOutcomeById
  );
  const fleetDaily = computePeriodMetrics(
    filterByDateRange(scopedAllParcels, getParcelDateKey, dailyStart, endDate),
    filterByDateRange(scopedAllTrips, getTripDateKey, dailyStart, endDate),
    verifiedTripIds,
    verifiedParcelIds,
    deadlineByRoutePlanId,
    parcelOutcomeById
  );
  const fleetWeekly = computePeriodMetrics(
    filterByDateRange(scopedAllParcels, getParcelDateKey, weeklyStart, endDate),
    filterByDateRange(scopedAllTrips, getTripDateKey, weeklyStart, endDate),
    verifiedTripIds,
    verifiedParcelIds,
    deadlineByRoutePlanId,
    parcelOutcomeById
  );
  const fleetMonthly = computePeriodMetrics(
    filterByDateRange(scopedAllParcels, getParcelDateKey, monthlyStart, endDate),
    filterByDateRange(scopedAllTrips, getTripDateKey, monthlyStart, endDate),
    verifiedTripIds,
    verifiedParcelIds,
    deadlineByRoutePlanId,
    parcelOutcomeById
  );

  // Build daily, weekly (4 weeks), and monthly (6 months) trend charts
  const dailyTrendStart = startDate === endDate ? shiftDateKey(endDate, -13) : startDate;
  const dailyBuckets = enumerateDateKeys(dailyTrendStart, endDate, 31).map((dk) => ({
    key: dk,
    label: formatShortDayLabel(dk),
    parcels: filterByDateRange(scopedAllParcels, getParcelDateKey, dk, dk),
    trips: filterByDateRange(scopedAllTrips, getTripDateKey, dk, dk),
  }));

  const weeklyBuckets = [3, 2, 1, 0].map((weeksAgo) => {
    const wEnd = shiftDateKey(endDate, -weeksAgo * 7);
    const wStart = shiftDateKey(wEnd, -6);
    return {
      key: `${wStart}_${wEnd}`,
      label: `${formatShortDayLabel(wStart)}–${formatShortDayLabel(wEnd)}`,
      parcels: filterByDateRange(scopedAllParcels, getParcelDateKey, wStart, wEnd),
      trips: filterByDateRange(scopedAllTrips, getTripDateKey, wStart, wEnd),
    };
  });

  const endMonthDate = new Date(`${endDate.slice(0, 7)}-01T00:00:00Z`);
  const monthlyBuckets = [5, 4, 3, 2, 1, 0].map((monthsAgo) => {
    const d = new Date(Date.UTC(endMonthDate.getUTCFullYear(), endMonthDate.getUTCMonth() - monthsAgo, 1));
    const mKey = d.toISOString().slice(0, 7);
    return {
      key: mKey,
      label: formatShortMonthLabel(mKey),
      parcels: scopedAllParcels.filter((p) => (getParcelDateKey(p) || "").startsWith(mKey)),
      trips: scopedAllTrips.filter((t) => (getTripDateKey(t) || "").startsWith(mKey)),
    };
  });

  const vehicleCategoryStats: VehicleCategoryOperationalStat[] = VEHICLE_CATEGORY_ORDER.map((cat) => {
    const peers = allSummaries.filter((d) => d.vehicleCategory === cat).sort(sortRank);
    return {
      category: cat,
      label: VEHICLE_CATEGORY_LABELS[cat],
      registeredVehicles: registeredVehiclesByCategory[cat] || 0,
      activeDrivers: peers.length,
      totalAssignedParcels: peers.reduce((s, d) => s + d.totalAssignedParcels, 0),
      verifiedCompletedDeliveries: peers.reduce((s, d) => s + d.verifiedCompletedDeliveries, 0),
      pendingDeliveries: peers.reduce((s, d) => s + d.pendingDeliveries, 0),
      inTransitDeliveries: peers.reduce((s, d) => s + d.inTransitDeliveries, 0),
      returnedParcels: peers.reduce((s, d) => s + d.returnedParcels, 0),
      failedDeliveries: peers.reduce((s, d) => s + d.failedDeliveries, 0),
      cancelledDeliveries: peers.reduce((s, d) => s + d.cancelledDeliveries, 0),
      totalCompletedTrips: peers.reduce((s, d) => s + d.totalCompletedTrips, 0),
      activeWorkloadParcels: peers.reduce((s, d) => s + d.workload.activeParcels, 0),
      avgSuccessRatePct: avgNullable(peers.map((d) => d.deliverySuccessRatePct)),
      avgOnTimeRatePct: avgNullable(peers.map((d) => d.onTimeDeliveryRatePct)),
      topDriverName: peers[0]?.driverName ?? null,
    };
  });

  const statusDistribution = [
    { key: "verified_completed", label: "Completed (POD Verified)", count: fleetRange.verifiedCompletedDeliveries, color: "#059669" },
    { key: "in_transit", label: "In Transit", count: fleetRange.inTransitDeliveries, color: "#0284c7" },
    { key: "pending", label: "Pending", count: fleetRange.pendingDeliveries, color: "#f59e0b" },
    { key: "returned", label: "Returned", count: fleetRange.returnedParcels, color: "#f97316" },
    { key: "failed", label: "Failed", count: fleetRange.failedDeliveries, color: "#e11d48" },
    { key: "cancelled", label: "Cancelled", count: fleetRange.cancelledDeliveries, color: "#64748b" },
  ];

  return {
    anchorDate,
    startDate,
    endDate,
    kpis: {
      totalDrivers: filteredDrivers.length,
      totalAssignedParcels: fleetRange.totalAssignedParcels,
      verifiedCompletedDeliveries: fleetRange.verifiedCompletedDeliveries,
      unverifiedCompletedCount: fleetRange.unverifiedCompletedCount,
      pendingDeliveries: fleetRange.pendingDeliveries,
      inTransitDeliveries: fleetRange.inTransitDeliveries,
      returnedParcels: fleetRange.returnedParcels,
      failedDeliveries: fleetRange.failedDeliveries,
      cancelledDeliveries: fleetRange.cancelledDeliveries,
      duplicateParcelsExcluded: fleetRange.duplicateParcelsExcluded,
      totalCompletedTrips: fleetRange.completedTrips,
      activeTripsCount: fleetRange.activeTrips,
      activeWorkloadParcels: fleetRange.pendingDeliveries + fleetRange.inTransitDeliveries,
      completedWorkloadParcels: fleetRange.verifiedCompletedDeliveries,
      totalDistanceKm: Number(filteredDrivers.reduce((s, d) => s + d.totalDistanceKm, 0).toFixed(2)),
      avgDeliverySuccessRatePct: fleetRange.deliverySuccessRatePct,
      avgOnTimeDeliveryRatePct: fleetRange.onTimeDeliveryRatePct,
    },
    statusDistribution,
    periodComparison: {
      daily: fleetDaily,
      weekly: fleetWeekly,
      monthly: fleetMonthly,
    },
    trends: {
      daily: buildTrendSeries(dailyBuckets, verifiedTripIds, verifiedParcelIds, deadlineByRoutePlanId),
      weekly: buildTrendSeries(weeklyBuckets, verifiedTripIds, verifiedParcelIds, deadlineByRoutePlanId),
      monthly: buildTrendSeries(monthlyBuckets, verifiedTripIds, verifiedParcelIds, deadlineByRoutePlanId),
    },
    vehicleCategoryStats,
    drivers: filteredDrivers,
    totalDriverCount: allSummaries.length,
  };
}
