/**
 * Pure Operational Fleet Analytics engine for FVM.
 *
 * Strictly operational: separates Motorcycle Last-Mile vs. Truck Bulk Transport,
 * tracks daily/weekly/monthly trends, designated barangay coverage, auto-assigned
 * parcel counts, fleet utilization, delivery success rates, and cargo utilization.
 * Zero financial, payroll, salary, cost, or fabricated GPS/sensor metrics.
 */

import {
  determineWorkflowForVehicle,
  WORKFLOW_SHORT_LABELS,
  type TransportationWorkflowMode,
} from "./transportationWorkflows";
import {
  isTripActiveWorkflow,
  isTripCancelledWorkflow,
  isTripCompletedWorkflow,
  isTripReturnedWorkflow,
  isTripReturningWorkflow,
} from "./tripWorkflow";
import { isMetroManilaLocation } from "./metroManilaGeo";
import { extractBarangayArea } from "./motorcycleOperations";

export type FvmAnalyticsGranularity = "daily" | "weekly" | "monthly";

export type FvmWorkflowMetrics = {
  workflowMode: TransportationWorkflowMode;
  label: string;
  vehicleCount: number;
  availableCount: number;
  fixedDriverLinksCount: number;
  designatedBarangaysCount: number;
  completedTrips: number;
  activeTrips: number;
  autoAssignedParcels: number;
  deliveredParcelsCount: number;
  deliveredSuppliesCount: number;
  deliveredCount: number;
  failedCount: number;
  returnedCount: number;
  deliverySuccessRatePct: number | null;
  cargoUtilizationPct: number | null;
  recordedWeightKg: number | null;
};

export type FvmAnalyticsTrendPoint = {
  key: string;
  label: string;
  completedTrips: number;
  motorcycleDelivered: number;
  bulkDelivered: number;
  failedOrReturned: number;
  deliverySuccessRatePct: number | null;
  downtimeHours: number;
};

export type FvmBarangayCoverageRow = {
  barangay: string;
  assignedRidersCount: number;
  totalParcels: number;
  deliveredParcels: number;
  failedOrReturnedParcels: number;
  deliverySuccessRatePct: number | null;
};

export type FvmVehicleAnalyticsRow = {
  id: string;
  plate: string;
  type: string;
  workflowMode: TransportationWorkflowMode;
  workflowLabel: string;
  driverName: string | null;
  isPermanentDesignated: boolean;
  designatedBarangays: string[];
  status: string;
  assignmentEligible: boolean;
  trips: number;
  completedTrips: number;
  deliveredItems: number;
  failedOrReturnedItems: number;
  deliverySuccessRatePct: number | null;
  capacityKg: number | null;
  recordedLoadKg: number | null;
  cargoUtilizationPct: number | null;
  timeUtilizationPct: number | null;
  downtimeHours: number | null;
};

export type FvmAnalyticsSummary = {
  totalVehicles: number;
  availableVehicles: number;
  activeVehicles: number;
  underMaintenanceVehicles: number;
  unavailableVehicles: number;
  vehicleAvailabilityPct: number | null;
  fleetUtilizationPct: number | null;
  completedTrips: number;
  activeTrips: number;
  totalTrips: number;
  deliveredItems: number;
  failedItems: number;
  returnedItems: number;
  deliverySuccessRatePct: number | null;
  cargoUtilizationPct: number | null;
  autoAssignedParcels: number;
  totalTrackedParcels: number;
  autoAssignmentRatePct: number | null;
  coveredBarangaysCount: number;
  downtimeHours: number;
};

export type FvmAnalyticsPayload = {
  granularity: FvmAnalyticsGranularity;
  vehicleFilter: string;
  summary: FvmAnalyticsSummary;
  statusDistribution: Array<{ status: string; vehicles: number }>;
  workflows: {
    motorcycleLastMile: FvmWorkflowMetrics;
    truckBulkTransport: FvmWorkflowMetrics;
  };
  trends: FvmAnalyticsTrendPoint[];
  barangayCoverage: FvmBarangayCoverageRow[];
  vehicleRows: FvmVehicleAnalyticsRow[];
};

type AnyRow = Record<string, unknown>;

const MANILA_OFFSET_MS = 8 * 60 * 60_000;

function manilaDateKey(ms: number): string {
  return new Date(ms + MANILA_OFFSET_MS).toISOString().slice(0, 10);
}

function isoWeekKey(ms: number): { key: string; label: string } {
  const d = new Date(ms + MANILA_OFFSET_MS);
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((utc.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7);
  const key = `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
  return { key, label: `W${String(weekNo).padStart(2, "0")}` };
}

function monthKey(ms: number): { key: string; label: string } {
  const d = new Date(ms + MANILA_OFFSET_MS);
  const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  const label = d.toLocaleDateString("en-PH", { month: "short", year: "2-digit", timeZone: "UTC" });
  return { key, label };
}

function positiveNum(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseMs(value: unknown): number | null {
  if (!value) return null;
  const ms = Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
}

function pct(num: number, den: number): number | null {
  if (!den || den <= 0) return null;
  return Math.round((num / den) * 1000) / 10;
}

function extractBarangayFromParcel(parcel: AnyRow): string | null {
  const lat = parcel.dest_lat ?? parcel.lat;
  const lng = parcel.dest_lng ?? parcel.lng;
  const address = String(
    parcel.delivery_address || parcel.destination_address || parcel.dropoff_location || parcel.destination || parcel.address || ""
  ).trim();
  if (!isMetroManilaParcelRow(parcel)) return null;
  const direct = String(parcel.barangay || parcel.delivery_barangay || parcel.destination_barangay || "").trim();
  const city = parcel.city ? String(parcel.city) : null;
  const latNum = Number(lat);
  const lngNum = Number(lng);
  const area = extractBarangayArea(
    direct && address ? `${direct}, ${address}` : direct || address,
    city,
    Number.isFinite(latNum) ? latNum : null,
    Number.isFinite(lngNum) ? lngNum : null
  );
  if (!area.label || /demo\s+city/i.test(area.label)) return null;
  return area.label;
}

function isMetroManilaParcelRow(parcel: AnyRow): boolean {
  return isMetroManilaLocation({
    lat: parcel.dest_lat ?? parcel.lat,
    lng: parcel.dest_lng ?? parcel.lng,
    city: parcel.city,
    region: parcel.region,
    address:
      parcel.delivery_address || parcel.destination_address || parcel.dropoff_location || parcel.destination || parcel.address,
  }).ok;
}

function normalizeParcelOutcome(statusRaw: unknown): "delivered" | "failed" | "returned" | "open" {
  const s = String(statusRaw || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (/^(delivered|completed|complete)$/.test(s)) return "delivered";
  if (/return|returning|returned_to_origin/.test(s)) return "returned";
  if (/fail|missing|cancel|reject|undeliver|lost|damaged/.test(s)) return "failed";
  return "open";
}

function normalizeSupplyOutcome(statusRaw: unknown): "delivered" | "failed" | "returned" | "open" {
  const s = String(statusRaw || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (s === "delivered" || s === "completed") return "delivered";
  if (s === "returned" || s === "returning") return "returned";
  if (s === "issue" || s === "failed" || s === "damaged") return "failed";
  return "open";
}

function getVehicleStatusLabel(
  vehicle: AnyRow,
  hasActiveTrip: boolean,
  hasActiveMaint: boolean
): "Available" | "On Trip" | "Under Maintenance" | "Inactive" {
  if (hasActiveTrip) return "On Trip";
  const raw = `${String(vehicle.status || "")} ${String(vehicle.availability || "")}`.toLowerCase();
  if (hasActiveMaint || /maintenance|service|repair|out[\s_-]?of[\s_-]?service/.test(raw)) return "Under Maintenance";
  if (/inactive|offline|unavailable|retired|decommission/.test(raw)) return "Inactive";
  return "Available";
}

function isPendingUnstartedTrip(trip: AnyRow): boolean {
  const s = String(trip.status || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  return ["pending", "draft", "planned", "unassigned", "queued", "created"].includes(s);
}

function getTripTimestampMs(trip: AnyRow): number | null {
  return (
    parseMs(trip.completed_at) ??
    parseMs(trip.actual_arrival) ??
    parseMs(trip.delivered_at) ??
    parseMs(trip.updated_at) ??
    parseMs(trip.created_at)
  );
}

function getMaintenanceHours(record: AnyRow, windowStartMs: number, windowEndMs: number, nowMs: number): number {
  const status = String(record.status || "").toLowerCase();
  if (status === "cancelled" || status === "canceled") return 0;
  const startMs = parseMs(record.actual_started_at ?? record.started_at ?? record.performed_at ?? record.scheduled_at);
  if (startMs === null) return 0;
  const durMin = positiveNum(record.duration_minutes);
  const endMs =
    parseMs(record.actual_ended_at ?? record.completed_at ?? record.finished_at) ??
    (status === "in_progress" ? nowMs : durMin ? startMs + durMin * 60_000 : null);
  if (endMs === null || endMs <= startMs) return 0;
  const clampedStart = Math.max(startMs, windowStartMs);
  const clampedEnd = Math.min(endMs, windowEndMs);
  if (clampedEnd <= clampedStart) return 0;
  return (clampedEnd - clampedStart) / 3_600_000;
}

export type BuildFvmAnalyticsInput = {
  vehicles: AnyRow[];
  trips: AnyRow[];
  parcels: AnyRow[];
  supplyItems: AnyRow[];
  maintenance: AnyRow[];
  designatedByVehicleId: Map<string, { driverId: string; driverName: string }>;
  barangaysByDriverId: Map<string, string[]>;
  driverNameById: Map<string, string>;
  granularity: FvmAnalyticsGranularity;
  vehicleFilter?: string;
  nowMs?: number;
};

export function buildFvmAnalytics(input: BuildFvmAnalyticsInput): FvmAnalyticsPayload {
  const nowMs = input.nowMs ?? Date.now();
  const granularity = input.granularity;
  const vehicleFilter = input.vehicleFilter && input.vehicleFilter !== "all" ? input.vehicleFilter : "all";

  // Build trend buckets
  const buckets: Array<{
    key: string;
    label: string;
    completedTrips: number;
    motorcycleDelivered: number;
    bulkDelivered: number;
    failedOrReturned: number;
    downtimeHours: number;
  }> = [];
  const bucketMap = new Map<string, (typeof buckets)[number]>();

  if (granularity === "daily") {
    for (let i = 13; i >= 0; i -= 1) {
      const ms = nowMs - i * 86_400_000;
      const key = manilaDateKey(ms);
      const label = new Date(ms + MANILA_OFFSET_MS).toLocaleDateString("en-PH", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      });
      const b = { key, label, completedTrips: 0, motorcycleDelivered: 0, bulkDelivered: 0, failedOrReturned: 0, downtimeHours: 0 };
      buckets.push(b);
      bucketMap.set(key, b);
    }
  } else if (granularity === "weekly") {
    for (let i = 7; i >= 0; i -= 1) {
      const ms = nowMs - i * 7 * 86_400_000;
      const { key, label } = isoWeekKey(ms);
      if (!bucketMap.has(key)) {
        const b = { key, label, completedTrips: 0, motorcycleDelivered: 0, bulkDelivered: 0, failedOrReturned: 0, downtimeHours: 0 };
        buckets.push(b);
        bucketMap.set(key, b);
      }
    }
  } else {
    const base = new Date(nowMs + MANILA_OFFSET_MS);
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - i, 15));
      const { key, label } = monthKey(d.getTime());
      if (!bucketMap.has(key)) {
        const b = { key, label, completedTrips: 0, motorcycleDelivered: 0, bulkDelivered: 0, failedOrReturned: 0, downtimeHours: 0 };
        buckets.push(b);
        bucketMap.set(key, b);
      }
    }
  }

  const bucketKeyForMs = (ms: number): string => {
    if (granularity === "daily") return manilaDateKey(ms);
    if (granularity === "weekly") return isoWeekKey(ms).key;
    return monthKey(ms).key;
  };

  const windowDays = granularity === "daily" ? 14 : granularity === "weekly" ? 56 : 180;
  const windowStartMs = nowMs - windowDays * 86_400_000;

  const scopedVehicles = input.vehicles.filter((v) => {
    const id = String(v.id ?? v.vehicle_id ?? "");
    if (!id) return false;
    return vehicleFilter === "all" || id === vehicleFilter;
  });
  const vehicleById = new Map(scopedVehicles.map((v) => [String(v.id ?? v.vehicle_id), v]));
  const vehicleIds = new Set(vehicleById.keys());

  const workflowByVehicleId = new Map<string, TransportationWorkflowMode>();
  for (const [id, v] of vehicleById.entries()) {
    workflowByVehicleId.set(id, determineWorkflowForVehicle(String(v.vehicle_type ?? v.vehicleType ?? v.type ?? "")));
  }

  const trips = input.trips.filter((t) => {
    const vid = String(t.vehicle_id ?? t.vehicleId ?? "");
    return vehicleIds.has(vid);
  });
  const tripById = new Map(trips.map((t) => [String(t.id), t]));
  const activeTripIds = new Set(trips.filter((t) => isTripActiveWorkflow(t) && !isPendingUnstartedTrip(t)).map((t) => String(t.id)));

  const maintenance = input.maintenance.filter((m) => vehicleIds.has(String(m.vehicle_id ?? m.vehicleId ?? "")));
  const activeMaintVehicleIds = new Set(
    maintenance
      .filter((m) => String(m.status || "").toLowerCase() === "in_progress")
      .map((m) => String(m.vehicle_id ?? m.vehicleId ?? ""))
  );

  // Per-vehicle trip duration & downtime
  const vehicleRows: FvmVehicleAnalyticsRow[] = [];
  let totalTripMinutes = 0;
  let totalAvailableMinutes = 0;
  let totalDowntimeHours = 0;

  const statusCounts = new Map<string, number>([
    ["Available", 0],
    ["On Trip", 0],
    ["Under Maintenance", 0],
    ["Inactive", 0],
  ]);

  // Workflow accumulators
  const createWorkflowAcc = (mode: TransportationWorkflowMode) => ({
    workflowMode: mode,
    label: WORKFLOW_SHORT_LABELS[mode],
    vehicleCount: 0,
    availableCount: 0,
    fixedDriverLinksCount: 0,
    barangays: new Set<string>(),
    completedTrips: 0,
    activeTrips: 0,
    autoAssignedParcels: 0,
    deliveredParcelsCount: 0,
    deliveredSuppliesCount: 0,
    deliveredCount: 0,
    failedCount: 0,
    returnedCount: 0,
    recordedWeightKg: 0,
    hasWeight: false,
    capacityTotalKg: 0,
    hasCapWithWeight: false,
    loadForUtilKg: 0,
  });

  const motoAcc = createWorkflowAcc("motorcycle_last_mile");
  const bulkAcc = createWorkflowAcc("truck_bulk_transport");
  const getAcc = (mode: TransportationWorkflowMode) => (mode === "motorcycle_last_mile" ? motoAcc : bulkAcc);

  // Barangay coverage map (deduplicating "Brgy. Ermita" and "Brgy. Ermita, Manila" without merging different cities)
  const barangayMap = new Map<
    string,
    { label: string; core: string; city: string; riders: Set<string>; totalParcels: number; deliveredParcels: number; failedOrReturnedParcels: number }
  >();
  const parseBarangayParts = (name: string) => {
    const clean = name.trim();
    const parts = clean.split(",").map((p) => p.trim()).filter(Boolean);
    const core = (parts[0] || clean)
      .toLowerCase()
      .replace(/\b(?:brgy\.?|barangay)\s+/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    const cityRaw = (parts[1] || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const city = !cityRaw || cityRaw === "metro manila" || cityRaw === "ncr" ? "" : cityRaw;
    return { clean, core, city };
  };
  const ensureBarangay = (name: string) => {
    const { clean, core, city } = parseBarangayParts(name);
    // Exact key when city is known, else check if an entry with the same core name already exists
    const exactKey = `${core}::${city}`;
    let entry = barangayMap.get(exactKey);
    if (!entry) {
      if (!city) {
        for (const candidate of barangayMap.values()) {
          if (candidate.core === core) {
            entry = candidate;
            break;
          }
        }
      } else {
        const genericKey = `${core}::`;
        const generic = barangayMap.get(genericKey);
        if (generic) {
          barangayMap.delete(genericKey);
          generic.city = city;
          generic.label = clean;
          barangayMap.set(exactKey, generic);
          entry = generic;
        }
      }
    }
    if (!entry) {
      entry = { label: clean, core, city, riders: new Set(), totalParcels: 0, deliveredParcels: 0, failedOrReturnedParcels: 0 };
      barangayMap.set(exactKey, entry);
    }
    return entry;
  };

  for (const [driverId, list] of input.barangaysByDriverId.entries()) {
    for (const brgy of list) {
      if (!brgy || !brgy.trim()) continue;
      // Ignore any non-Metro Manila coverage labels
      if (!isMetroManilaLocation({ address: brgy }).ok) continue;
      ensureBarangay(brgy).riders.add(driverId);
    }
  }

  // Track parcels linked to vehicles/workflows
  const parcelsByVehicleId = new Map<string, AnyRow[]>();
  const suppliesByVehicleId = new Map<string, AnyRow[]>();
  let autoAssignedParcels = 0;
  let totalTrackedParcels = 0;

  for (const parcel of input.parcels) {
    // Airship Express FTM operates in Metro Manila (NCR) only.
    if (!isMetroManilaParcelRow(parcel)) continue;
    const tid = String(parcel.trip_id || "");
    const trip = tid ? tripById.get(tid) : undefined;
    const vid = String(parcel.vehicle_id || trip?.vehicle_id || "");
    const inScope = vehicleFilter === "all" ? (vid ? vehicleIds.has(vid) : true) : vehicleIds.has(vid);
    if (!inScope) continue;

    totalTrackedParcels += 1;
    const isAutoAssigned = Boolean(
      parcel.auto_assigned === true ||
      String(parcel.assignment_source || "").toLowerCase().includes("auto") ||
      (parcel.driver_id && workflowByVehicleId.get(vid) === "motorcycle_last_mile")
    );
    if (isAutoAssigned) autoAssignedParcels += 1;

    const brgy = extractBarangayFromParcel(parcel);
    const outcome = normalizeParcelOutcome(parcel.status);
    if (brgy) {
      const bRow = ensureBarangay(brgy);
      bRow.totalParcels += 1;
      if (outcome === "delivered") bRow.deliveredParcels += 1;
      if (outcome === "failed" || outcome === "returned") bRow.failedOrReturnedParcels += 1;
    }

    if (vid && vehicleIds.has(vid)) {
      parcelsByVehicleId.set(vid, [...(parcelsByVehicleId.get(vid) || []), parcel]);
      const mode = workflowByVehicleId.get(vid) || "truck_bulk_transport";
      const acc = getAcc(mode);
      if (isAutoAssigned) acc.autoAssignedParcels += 1;
      if (outcome === "delivered") {
        acc.deliveredParcelsCount += 1;
        acc.deliveredCount += 1;
      } else if (outcome === "failed") {
        acc.failedCount += 1;
      } else if (outcome === "returned") {
        acc.returnedCount += 1;
      }
      const w = positiveNum(parcel.weight_kg ?? parcel.weightKg);
      if (w !== null) {
        acc.recordedWeightKg += w;
        acc.hasWeight = true;
      }
      const pMs = parseMs(parcel.delivered_at ?? parcel.updated_at ?? parcel.created_at);
      if (pMs !== null) {
        const b = bucketMap.get(bucketKeyForMs(pMs));
        if (b) {
          if (outcome === "delivered") {
            if (mode === "motorcycle_last_mile") b.motorcycleDelivered += 1;
            else b.bulkDelivered += 1;
          } else if (outcome === "failed" || outcome === "returned") {
            b.failedOrReturned += 1;
          }
        }
      }
    }
  }

  for (const supply of input.supplyItems) {
    const tid = String(supply.trip_id || "");
    const trip = tid ? tripById.get(tid) : undefined;
    const vid = String(trip?.vehicle_id || "");
    if (!vid || !vehicleIds.has(vid)) continue;
    suppliesByVehicleId.set(vid, [...(suppliesByVehicleId.get(vid) || []), supply]);

    const outcome = normalizeSupplyOutcome(supply.status);
    const mode = workflowByVehicleId.get(vid) || "truck_bulk_transport";
    const acc = getAcc(mode);
    if (outcome === "delivered") {
      acc.deliveredSuppliesCount += 1;
      acc.deliveredCount += 1;
    } else if (outcome === "failed") {
      acc.failedCount += 1;
    } else if (outcome === "returned") {
      acc.returnedCount += 1;
    }
    const w = positiveNum(supply.weight_kg ?? supply.weightKg);
    if (w !== null) {
      acc.recordedWeightKg += w;
      acc.hasWeight = true;
    }
    const sMs = parseMs(supply.updated_at ?? supply.created_at);
    if (sMs !== null) {
      const b = bucketMap.get(bucketKeyForMs(sMs));
      if (b) {
        if (outcome === "delivered") {
          if (mode === "motorcycle_last_mile") b.motorcycleDelivered += 1;
          else b.bulkDelivered += 1;
        } else if (outcome === "failed" || outcome === "returned") {
          b.failedOrReturned += 1;
        }
      }
    }
  }

  // Maintenance downtime into trend buckets
  for (const m of maintenance) {
    const hours = getMaintenanceHours(m, windowStartMs, nowMs, nowMs);
    if (hours <= 0) continue;
    totalDowntimeHours += hours;
    const mMs = parseMs(m.performed_at ?? m.scheduled_at ?? m.started_at);
    if (mMs !== null) {
      const b = bucketMap.get(bucketKeyForMs(mMs));
      if (b) b.downtimeHours = Math.round((b.downtimeHours + hours) * 10) / 10;
    }
  }

  // Per-trip completed into trend buckets
  for (const trip of trips) {
    if (!isTripCompletedWorkflow(trip)) continue;
    const tMs = getTripTimestampMs(trip);
    if (tMs === null) continue;
    const b = bucketMap.get(bucketKeyForMs(tMs));
    if (b) b.completedTrips += 1;
  }

  let globalCapForUtil = 0;
  let globalLoadForUtil = 0;
  let totalCompletedTrips = 0;
  let totalActiveTrips = 0;

  for (const [vid, vehicle] of vehicleById.entries()) {
    const mode = workflowByVehicleId.get(vid)!;
    const acc = getAcc(mode);
    const vehTrips = trips.filter((t) => String(t.vehicle_id ?? t.vehicleId ?? "") === vid);
    const vehActiveTrips = vehTrips.filter((t) => activeTripIds.has(String(t.id)));
    const vehCompletedTrips = vehTrips.filter((t) => isTripCompletedWorkflow(t));
    const hasActiveTrip = vehActiveTrips.length > 0;
    const hasActiveMaint = activeMaintVehicleIds.has(vid);
    const status = getVehicleStatusLabel(vehicle, hasActiveTrip, hasActiveMaint);
    statusCounts.set(status, (statusCounts.get(status) || 0) + 1);

    const designated = input.designatedByVehicleId.get(vid) || null;
    const driverId = designated?.driverId || String(vehActiveTrips[0]?.driver_id || vehicle.driver_id || "") || null;
    const driverName =
      (driverId ? input.driverNameById.get(driverId) : null) ||
      designated?.driverName ||
      (vehicle.driver ? String(vehicle.driver) : null);
    const brgys = driverId ? input.barangaysByDriverId.get(driverId) || [] : [];
    brgys.forEach((b) => acc.barangays.add(b));

    acc.vehicleCount += 1;
    if (status === "Available") acc.availableCount += 1;
    if (designated) acc.fixedDriverLinksCount += 1;
    acc.completedTrips += vehCompletedTrips.length;
    acc.activeTrips += vehActiveTrips.length;
    totalCompletedTrips += vehCompletedTrips.length;
    totalActiveTrips += vehActiveTrips.length;

    const vehParcels = parcelsByVehicleId.get(vid) || [];
    const vehSupplies = suppliesByVehicleId.get(vid) || [];
    let deliveredItems = 0;
    let failedOrReturnedItems = 0;
    let recordedLoadKg = 0;
    let hasLoad = false;

    for (const p of vehParcels) {
      const o = normalizeParcelOutcome(p.status);
      if (o === "delivered") deliveredItems += 1;
      else if (o === "failed" || o === "returned") failedOrReturnedItems += 1;
      const w = positiveNum(p.weight_kg ?? p.weightKg);
      if (w !== null && o !== "delivered") {
        recordedLoadKg += w;
        hasLoad = true;
      }
    }
    for (const s of vehSupplies) {
      const o = normalizeSupplyOutcome(s.status);
      if (o === "delivered") deliveredItems += 1;
      else if (o === "failed" || o === "returned") failedOrReturnedItems += 1;
      const w = positiveNum(s.weight_kg ?? s.weightKg);
      if (w !== null && o !== "delivered") {
        recordedLoadKg += w;
        hasLoad = true;
      }
    }
    if (!hasLoad && vehActiveTrips[0]) {
      const fallbackLoad = positiveNum(vehActiveTrips[0].load_kg);
      if (fallbackLoad !== null) {
        recordedLoadKg = fallbackLoad;
        hasLoad = true;
      }
    }

    const capacityKg = positiveNum(vehicle.capacity_kg ?? vehicle.capacityKg ?? vehicle.capacity);
    const cargoUtilizationPct =
      capacityKg !== null && hasLoad ? Math.min(100, Math.round((recordedLoadKg / capacityKg) * 1000) / 10) : null;
    if (capacityKg !== null && hasLoad) {
      globalCapForUtil += capacityKg;
      globalLoadForUtil += Math.min(recordedLoadKg, capacityKg);
      acc.capacityTotalKg += capacityKg;
      acc.loadForUtilKg += Math.min(recordedLoadKg, capacityKg);
      acc.hasCapWithWeight = true;
    }

    // Time-based utilization (12h operating day)
    let vehTripMin = 0;
    let hasTripTime = false;
    for (const t of vehTrips) {
      if (isTripCancelledWorkflow(t) || isTripReturnedWorkflow(t) || isTripReturningWorkflow(t)) continue;
      const dep = parseMs(t.actual_departure);
      const arr = parseMs(t.actual_arrival ?? t.completed_at ?? t.delivered_at) ?? (activeTripIds.has(String(t.id)) ? nowMs : null);
      if (dep !== null && arr !== null && arr > dep && arr >= windowStartMs) {
        const clampedStart = Math.max(dep, windowStartMs);
        const clampedEnd = Math.min(arr, nowMs);
        if (clampedEnd > clampedStart) {
          vehTripMin += (clampedEnd - clampedStart) / 60_000;
          hasTripTime = true;
        }
      }
    }
    const vehAvailMin = windowDays * 12 * 60;
    if (status === "Available" || status === "On Trip") {
      totalAvailableMinutes += vehAvailMin;
      if (hasTripTime) totalTripMinutes += vehTripMin;
    }
    const vehDowntimeHours = Math.round(
      maintenance
        .filter((m) => String(m.vehicle_id ?? m.vehicleId ?? "") === vid)
        .reduce((sum, m) => sum + getMaintenanceHours(m, windowStartMs, nowMs, nowMs), 0) * 10
    ) / 10;

    const resolvedCount = deliveredItems + failedOrReturnedItems;
    const isEligible =
      status === "Available" || (status === "On Trip" && mode === "motorcycle_last_mile");

    vehicleRows.push({
      id: vid,
      plate: String(vehicle.plate_number ?? vehicle.plateNumber ?? vid),
      type: String(vehicle.vehicle_type ?? vehicle.vehicleType ?? vehicle.type ?? "Unspecified"),
      workflowMode: mode,
      workflowLabel: WORKFLOW_SHORT_LABELS[mode],
      driverName,
      isPermanentDesignated: Boolean(designated),
      designatedBarangays: brgys,
      status,
      assignmentEligible: isEligible,
      trips: vehTrips.length,
      completedTrips: vehCompletedTrips.length,
      deliveredItems,
      failedOrReturnedItems,
      deliverySuccessRatePct: pct(deliveredItems, resolvedCount),
      capacityKg,
      recordedLoadKg: hasLoad ? Math.round(recordedLoadKg * 100) / 100 : null,
      cargoUtilizationPct,
      timeUtilizationPct: hasTripTime ? Math.min(100, Math.round((vehTripMin / vehAvailMin) * 1000) / 10) : null,
      downtimeHours: vehDowntimeHours,
    });
  }

  const finalizeWorkflow = (acc: ReturnType<typeof createWorkflowAcc>): FvmWorkflowMetrics => {
    const resolved = acc.deliveredCount + acc.failedCount + acc.returnedCount;
    return {
      workflowMode: acc.workflowMode,
      label: acc.label,
      vehicleCount: acc.vehicleCount,
      availableCount: acc.availableCount,
      fixedDriverLinksCount: acc.fixedDriverLinksCount,
      designatedBarangaysCount: acc.barangays.size,
      completedTrips: acc.completedTrips,
      activeTrips: acc.activeTrips,
      autoAssignedParcels: acc.autoAssignedParcels,
      deliveredParcelsCount: acc.deliveredParcelsCount,
      deliveredSuppliesCount: acc.deliveredSuppliesCount,
      deliveredCount: acc.deliveredCount,
      failedCount: acc.failedCount,
      returnedCount: acc.returnedCount,
      deliverySuccessRatePct: pct(acc.deliveredCount, resolved),
      cargoUtilizationPct: acc.hasCapWithWeight ? pct(acc.loadForUtilKg, acc.capacityTotalKg) : null,
      recordedWeightKg: acc.hasWeight ? Math.round(acc.recordedWeightKg * 100) / 100 : null,
    };
  };

  const totalVehicles = scopedVehicles.length;
  const availableVehicles = statusCounts.get("Available") || 0;
  const activeVehicles = statusCounts.get("On Trip") || 0;
  const underMaintenanceVehicles = statusCounts.get("Under Maintenance") || 0;
  const unavailableVehicles = statusCounts.get("Inactive") || 0;

  const deliveredItems = motoAcc.deliveredCount + bulkAcc.deliveredCount;
  const failedItems = motoAcc.failedCount + bulkAcc.failedCount;
  const returnedItems = motoAcc.returnedCount + bulkAcc.returnedCount;
  const resolvedTotal = deliveredItems + failedItems + returnedItems;

  const trends: FvmAnalyticsTrendPoint[] = buckets.map((b) => {
    const delivered = b.motorcycleDelivered + b.bulkDelivered;
    return {
      key: b.key,
      label: b.label,
      completedTrips: b.completedTrips,
      motorcycleDelivered: b.motorcycleDelivered,
      bulkDelivered: b.bulkDelivered,
      failedOrReturned: b.failedOrReturned,
      deliverySuccessRatePct: pct(delivered, delivered + b.failedOrReturned),
      downtimeHours: Math.round(b.downtimeHours * 10) / 10,
    };
  });

  const barangayCoverage: FvmBarangayCoverageRow[] = [...barangayMap.values()]
    .map((data) => ({
      barangay: data.label,
      assignedRidersCount: data.riders.size,
      totalParcels: data.totalParcels,
      deliveredParcels: data.deliveredParcels,
      failedOrReturnedParcels: data.failedOrReturnedParcels,
      deliverySuccessRatePct: pct(data.deliveredParcels, data.deliveredParcels + data.failedOrReturnedParcels),
    }))
    .sort((a, b) => b.totalParcels - a.totalParcels || b.assignedRidersCount - a.assignedRidersCount);

  return {
    granularity,
    vehicleFilter,
    summary: {
      totalVehicles,
      availableVehicles,
      activeVehicles,
      underMaintenanceVehicles,
      unavailableVehicles,
      vehicleAvailabilityPct: pct(availableVehicles + activeVehicles, totalVehicles),
      fleetUtilizationPct:
        totalAvailableMinutes > 0 && totalTripMinutes > 0
          ? Math.min(100, Math.round((totalTripMinutes / totalAvailableMinutes) * 1000) / 10)
          : null,
      completedTrips: totalCompletedTrips,
      activeTrips: totalActiveTrips,
      totalTrips: trips.length,
      deliveredItems,
      failedItems,
      returnedItems,
      deliverySuccessRatePct: pct(deliveredItems, resolvedTotal),
      cargoUtilizationPct: globalCapForUtil > 0 ? pct(globalLoadForUtil, globalCapForUtil) : null,
      autoAssignedParcels,
      totalTrackedParcels,
      autoAssignmentRatePct: pct(autoAssignedParcels, totalTrackedParcels),
      coveredBarangaysCount: barangayCoverage.length,
      downtimeHours: Math.round(totalDowntimeHours * 10) / 10,
    },
    statusDistribution: [...statusCounts.entries()].map(([status, vehicles]) => ({ status, vehicles })),
    workflows: {
      motorcycleLastMile: finalizeWorkflow(motoAcc),
      truckBulkTransport: finalizeWorkflow(bulkAcc),
    },
    trends,
    barangayCoverage,
    vehicleRows: vehicleRows.sort(
      (a, b) => b.completedTrips - a.completedTrips || b.deliveredItems - a.deliveredItems
    ),
  };
}
