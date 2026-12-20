/**
 * Dual Transportation Workflow definitions & pure bulk-truck assignment engine
 * inspired by J&T Express operations:
 *   1. Motorcycle Rider – Last-Mile Delivery
 *   2. Truck Driver – Bulk Transportation
 *
 * Strictly operational: no financial, salary, incentive, bonus, or payout logic.
 */

import { classifyVehicleCategory, type VehicleCategoryKey } from "./driverIncentives";
import { haversineKm } from "./motorcycleOperations";

export type TransportationWorkflowMode = "motorcycle_last_mile" | "truck_bulk_transport";

export type MotorcycleWorkloadTierKey =
  | "low"
  | "moderate"
  | "normal"
  | "high"
  | "very_high";

export type MotorcycleWorkloadTier = {
  key: MotorcycleWorkloadTierKey;
  label: string;
  minParcels: number;
  maxParcels: number;
  note?: string;
};

export const MOTORCYCLE_WORKLOAD_TIERS: Record<MotorcycleWorkloadTierKey, MotorcycleWorkloadTier> = {
  low: { key: "low", label: "Low Workload", minParcels: 20, maxParcels: 40 },
  moderate: { key: "moderate", label: "Moderate Workload", minParcels: 41, maxParcels: 60 },
  normal: { key: "normal", label: "Normal Workload", minParcels: 61, maxParcels: 80 },
  high: { key: "high", label: "High Workload", minParcels: 81, maxParcels: 100 },
  very_high: {
    key: "very_high",
    label: "Very High Workload",
    minParcels: 101,
    maxParcels: 150,
    note: "Subject to safe capacity and available working hours",
  },
};

export const MOTORCYCLE_WORKLOAD_TIER_LIST: MotorcycleWorkloadTier[] = [
  MOTORCYCLE_WORKLOAD_TIERS.low,
  MOTORCYCLE_WORKLOAD_TIERS.moderate,
  MOTORCYCLE_WORKLOAD_TIERS.normal,
  MOTORCYCLE_WORKLOAD_TIERS.high,
  MOTORCYCLE_WORKLOAD_TIERS.very_high,
];

export const DEFAULT_MOTORCYCLE_DAILY_TARGET = 80;
export const DEFAULT_MOTORCYCLE_SUGGESTED_LIMIT = 100;
export const DEFAULT_MOTORCYCLE_VERY_HIGH_MAX = 150;

export const WORKFLOW_LABELS: Record<TransportationWorkflowMode, string> = {
  motorcycle_last_mile: "Motorcycle Rider – Last-Mile Delivery",
  truck_bulk_transport: "Truck Driver – Bulk Transportation",
};

export const WORKFLOW_SHORT_LABELS: Record<TransportationWorkflowMode, string> = {
  motorcycle_last_mile: "Motorcycle Last-Mile",
  truck_bulk_transport: "Truck Bulk Transport",
};

export const WORKFLOW_STEPS: Record<TransportationWorkflowMode, string[]> = {
  motorcycle_last_mile: [
    "Parcel Scanning",
    "Parcel Verification",
    "Safe Loading",
    "OR-Tools Route Optimization",
    "Customer Contact",
    "Individual Proof of Delivery",
    "Failed Delivery & Return Handling",
  ],
  truck_bulk_transport: [
    "Pre-Trip Vehicle Inspection",
    "Cargo Verification",
    "Loading",
    "OR-Tools Route Planning",
    "Transportation Monitoring",
    "Unloading",
    "Recipient Acknowledgment",
    "Trip Completion",
  ],
};

export function determineWorkflowForVehicle(
  vehicleType: string | null | undefined
): TransportationWorkflowMode {
  const category = classifyVehicleCategory(vehicleType);
  return category === "motorcycle" ? "motorcycle_last_mile" : "truck_bulk_transport";
}

export function determineWorkflowForCargo(
  input: {
    isSupply?: boolean;
    weightKg?: number | null;
    maxDimensionCm?: number | null;
    parcelCount?: number | null;
    preferredVehicleType?: string | null;
  },
  limits: {
    maxMotorcycleWeightKg?: number;
    maxMotorcycleDimensionCm?: number;
  } = {}
): TransportationWorkflowMode {
  if (input.isSupply) return "truck_bulk_transport";

  if (input.preferredVehicleType && String(input.preferredVehicleType).trim()) {
    const prefCat = classifyVehicleCategory(input.preferredVehicleType);
    if (prefCat !== "motorcycle") return "truck_bulk_transport";
  }

  const maxWeight = limits.maxMotorcycleWeightKg ?? 25;
  const maxDim = limits.maxMotorcycleDimensionCm ?? 45;
  const weightKg = Number(input.weightKg ?? 0);
  const maxDimCm = Number(input.maxDimensionCm ?? 0);

  if (Number.isFinite(weightKg) && weightKg > maxWeight) return "truck_bulk_transport";
  if (Number.isFinite(maxDimCm) && maxDimCm > maxDim) return "truck_bulk_transport";

  return "motorcycle_last_mile";
}

export function classifyMotorcycleWorkloadTier(parcelCount: number): MotorcycleWorkloadTier {
  const count = Math.max(0, Math.round(Number(parcelCount) || 0));
  if (count <= 40) return MOTORCYCLE_WORKLOAD_TIERS.low;
  if (count <= 60) return MOTORCYCLE_WORKLOAD_TIERS.moderate;
  if (count <= 80) return MOTORCYCLE_WORKLOAD_TIERS.normal;
  if (count <= 100) return MOTORCYCLE_WORKLOAD_TIERS.high;
  return MOTORCYCLE_WORKLOAD_TIERS.very_high;
}

export function validateMotorcycleDailyTargets(input: {
  dailyParcelTarget: number;
  suggestedDailyParcelLimit: number;
  maxVeryHighDailyParcels: number;
}): { valid: true; normalized: { dailyParcelTarget: number; suggestedDailyParcelLimit: number; maxVeryHighDailyParcels: number } } | { valid: false; error: string } {
  const target = Math.round(Number(input.dailyParcelTarget));
  const limit = Math.round(Number(input.suggestedDailyParcelLimit));
  const max = Math.round(Number(input.maxVeryHighDailyParcels));

  if (!Number.isFinite(target) || target < 20 || target > 150) {
    return { valid: false, error: "Default daily parcel target must be between 20 and 150." };
  }
  if (!Number.isFinite(limit) || limit < target || limit > 150) {
    return { valid: false, error: "Suggested daily parcel limit must be between the daily target and 150." };
  }
  if (!Number.isFinite(max) || max < limit || max > 150) {
    return { valid: false, error: "Maximum very-high daily cap must be between the suggested limit and 150." };
  }

  return {
    valid: true,
    normalized: {
      dailyParcelTarget: target,
      suggestedDailyParcelLimit: limit,
      maxVeryHighDailyParcels: max,
    },
  };
}

// ---------- Bulk Truck Transportation Auto-Assignment Engine ----------

export type BulkTransportRequestCandidate = {
  id: string;
  reference: string;
  sourceType: "transport_request" | "oversized_parcel";
  pickupLocation: string;
  pickupLat: number | null;
  pickupLng: number | null;
  deliveryLocation: string;
  deliveryLat: number | null;
  deliveryLng: number | null;
  totalWeightKg: number;
  totalQuantity: number;
  dimensionsText?: string | null;
  preferredVehicleType?: string | null;
  priority: string;
  requestedDeliveryDate?: string | null;
  createdAt?: string | null;
  tripId?: string | null;
  routePlanId?: string | null;
  driverId?: string | null;
  parcelIds?: string[];
  supplySummary?: string | null;
};

export type BulkTruckDriverCandidate = {
  driverId: string;
  driverName: string;
  courierId: string | null;
  isActive: boolean;
  hasActiveTrip: boolean;
  activeTripId: string | null;
  designatedVehicle: {
    id: string;
    plateNumber: string;
    vehicleType: string;
    vehicleCategory: VehicleCategoryKey;
    capacityKg: number;
    fuelEfficiencyKmPerL: number | null;
    isAvailable: boolean;
  } | null;
  currentLat?: number | null;
  currentLng?: number | null;
  todayCompletedTrips: number;
  todayAssignedTrips: number;
};

export type BulkTruckAssignmentPlan = {
  workflowMode: "truck_bulk_transport";
  driverId: string;
  driverName: string;
  vehicleId: string;
  vehiclePlate: string;
  vehicleType: string;
  vehicleCategory: VehicleCategoryKey;
  capacityKg: number;
  requests: BulkTransportRequestCandidate[];
  totalWeightKg: number;
  totalQuantity: number;
  utilizationPct: number;
};

export type UnassignedBulkDecision = {
  requestId: string;
  reference: string;
  sourceType: "transport_request" | "oversized_parcel";
  totalWeightKg: number;
  priority: string;
  reasonCode:
    | "already_assigned"
    | "exceeds_fleet_capacity"
    | "no_eligible_truck_driver"
    | "drivers_busy_active_trip";
  reason: string;
};

const BULK_PRIORITY_RANK: Record<string, number> = {
  urgent: 4,
  critical: 4,
  high: 3,
  express: 3,
  normal: 2,
  standard: 2,
  medium: 2,
  low: 1,
};

function priorityScore(priority: string | null | undefined): number {
  return BULK_PRIORITY_RANK[String(priority || "normal").trim().toLowerCase()] ?? 2;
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

export function planBulkTruckAssignments(
  requests: BulkTransportRequestCandidate[],
  drivers: BulkTruckDriverCandidate[],
  roadDistanceLookup?: (driver: BulkTruckDriverCandidate, request: BulkTransportRequestCandidate) => number | null
): {
  plans: BulkTruckAssignmentPlan[];
  unassigned: UnassignedBulkDecision[];
  skippedAlreadyAssignedCount: number;
} {
  const unassigned: UnassignedBulkDecision[] = [];
  let skippedAlreadyAssignedCount = 0;

  const eligibleRequests: BulkTransportRequestCandidate[] = [];
  for (const req of requests) {
    if (req.tripId || req.routePlanId || req.driverId) {
      skippedAlreadyAssignedCount += 1;
      continue;
    }
    eligibleRequests.push(req);
  }

  eligibleRequests.sort((a, b) => {
    const pDiff = priorityScore(b.priority) - priorityScore(a.priority);
    if (pDiff !== 0) return pDiff;
    const aSched = a.requestedDeliveryDate ? Date.parse(a.requestedDeliveryDate) : Number.MAX_SAFE_INTEGER;
    const bSched = b.requestedDeliveryDate ? Date.parse(b.requestedDeliveryDate) : Number.MAX_SAFE_INTEGER;
    if (Number.isFinite(aSched) && Number.isFinite(bSched) && aSched !== bSched) return aSched - bSched;
    const aCreated = a.createdAt ? Date.parse(a.createdAt) : 0;
    const bCreated = b.createdAt ? Date.parse(b.createdAt) : 0;
    return aCreated - bCreated;
  });

  const truckDrivers = drivers.filter(
    (d) =>
      d.isActive &&
      d.designatedVehicle &&
      d.designatedVehicle.vehicleCategory !== "motorcycle"
  );

  const planByDriver = new Map<string, BulkTruckAssignmentPlan>();

  for (const req of eligibleRequests) {
    const weightKg = Number.isFinite(req.totalWeightKg) && req.totalWeightKg > 0 ? Number(req.totalWeightKg) : 0;
    if (truckDrivers.length === 0) {
      unassigned.push({
        requestId: req.id,
        reference: req.reference,
        sourceType: req.sourceType,
        totalWeightKg: weightKg,
        priority: req.priority,
        reasonCode: "no_eligible_truck_driver",
        reason: "No active truck/van driver with a designated vehicle is available.",
      });
      continue;
    }

    const prefCategory = req.preferredVehicleType
      ? classifyVehicleCategory(req.preferredVehicleType)
      : null;

    // Drivers whose designated vehicle can safely carry this cargo weight
    const capableDrivers = truckDrivers.filter((d) => {
      const cap = Number(d.designatedVehicle?.capacityKg || 0);
      return cap > 0 && cap >= weightKg;
    });

    if (capableDrivers.length === 0) {
      unassigned.push({
        requestId: req.id,
        reference: req.reference,
        sourceType: req.sourceType,
        totalWeightKg: weightKg,
        priority: req.priority,
        reasonCode: "exceeds_fleet_capacity",
        reason: `Cargo weight (${weightKg} kg) exceeds the maximum capacity of all registered fleet vehicles.`,
      });
      continue;
    }

    // Drivers that are free (no active trip & available vehicle) and have remaining capacity in their planned batch
    const availableDrivers = capableDrivers.filter((d) => {
      const v = d.designatedVehicle!;
      if (!v.isAvailable || d.hasActiveTrip) return false;
      const existing = planByDriver.get(d.driverId);
      if (!existing) return true;
      // Only consolidate requests sharing the same pickup location and fitting safely within capacity
      const samePickup =
        existing.requests[0] &&
        existing.requests[0].pickupLocation.trim().toLowerCase() === req.pickupLocation.trim().toLowerCase();
      return samePickup && existing.totalWeightKg + weightKg <= v.capacityKg;
    });

    if (availableDrivers.length === 0) {
      unassigned.push({
        requestId: req.id,
        reference: req.reference,
        sourceType: req.sourceType,
        totalWeightKg: weightKg,
        priority: req.priority,
        reasonCode: "drivers_busy_active_trip",
        reason: `All capable truck/van drivers for ${weightKg} kg are currently on active trips or at capacity.`,
      });
      continue;
    }

    const scored = availableDrivers.map((d) => {
      const v = d.designatedVehicle!;
      const existing = planByDriver.get(d.driverId);
      const isPreferredMatch = prefCategory && prefCategory !== "motorcycle" && v.vehicleCategory === prefCategory ? 0 : 1;
      const alreadyConsolidatingSamePickup = existing ? 0 : 1;
      const totalDayTrips = d.todayCompletedTrips + d.todayAssignedTrips + (existing ? 1 : 0);
      const spareCapacityKg = Math.max(0, v.capacityKg - ((existing?.totalWeightKg ?? 0) + weightKg));
      const lookedUpRoadKm = roadDistanceLookup ? roadDistanceLookup(d, req) : null;
      const distKm =
        typeof lookedUpRoadKm === "number" && Number.isFinite(lookedUpRoadKm)
          ? lookedUpRoadKm
          : isValidCoord(d.currentLat, d.currentLng) && isValidCoord(req.pickupLat, req.pickupLng)
            ? haversineKm({ lat: Number(d.currentLat), lng: Number(d.currentLng) }, { lat: Number(req.pickupLat), lng: Number(req.pickupLng) })
            : 0;
      return {
        driver: d,
        alreadyConsolidatingSamePickup,
        isPreferredMatch,
        totalDayTrips,
        spareCapacityKg,
        distKm,
      };
    });

    scored.sort((a, b) => {
      if (a.isPreferredMatch !== b.isPreferredMatch) return a.isPreferredMatch - b.isPreferredMatch;
      if (a.totalDayTrips !== b.totalDayTrips) return a.totalDayTrips - b.totalDayTrips;
      if (a.spareCapacityKg !== b.spareCapacityKg) return a.spareCapacityKg - b.spareCapacityKg;
      if (a.alreadyConsolidatingSamePickup !== b.alreadyConsolidatingSamePickup) {
        return a.alreadyConsolidatingSamePickup - b.alreadyConsolidatingSamePickup;
      }
      if (a.distKm !== b.distKm) return a.distKm - b.distKm;
      return a.driver.driverName.localeCompare(b.driver.driverName);
    });

    const winner = scored[0]!.driver;
    const v = winner.designatedVehicle!;
    let plan = planByDriver.get(winner.driverId);
    if (!plan) {
      plan = {
        workflowMode: "truck_bulk_transport",
        driverId: winner.driverId,
        driverName: winner.driverName,
        vehicleId: v.id,
        vehiclePlate: v.plateNumber,
        vehicleType: v.vehicleType,
        vehicleCategory: v.vehicleCategory,
        capacityKg: v.capacityKg,
        requests: [],
        totalWeightKg: 0,
        totalQuantity: 0,
        utilizationPct: 0,
      };
      planByDriver.set(winner.driverId, plan);
    }

    plan.requests.push(req);
    plan.totalWeightKg = Number((plan.totalWeightKg + weightKg).toFixed(2));
    plan.totalQuantity += Math.max(0, Math.round(Number(req.totalQuantity) || 0));
    plan.utilizationPct = v.capacityKg > 0
      ? Number(Math.min(100, (plan.totalWeightKg / v.capacityKg) * 100).toFixed(1))
      : 0;
  }

  return {
    plans: Array.from(planByDriver.values()),
    unassigned,
    skippedAlreadyAssignedCount,
  };
}
