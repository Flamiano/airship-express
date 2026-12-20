/**
 * Vehicle-inclusive, performance-based driver incentive & additional payout engine.
 * Covers ALL registered fleet vehicle categories (motorcycle, car, van/L300,
 * pickup/light truck, medium truck, heavy truck) with distinct configurable rates,
 * milestones, distance bonuses, capacity/coverage rules, strict POD verification,
 * and duplicate-credit prevention.
 *
 * Reuses barangay clustering & multi-batch replenishment helpers from
 * motorcycleOperations.ts. Company-employed payroll model only (no freelance wallets,
 * cash-out, withdrawals, or referrals).
 */

import {
  DEFAULT_MOTORCYCLE_CONFIG,
  clusterParcelsByBarangay,
  planMotorcycleAreaAssignments,
  type BarangayCluster,
  type MotorcycleDriverInput,
  type MotorcycleIncentiveTier,
  type MotorcycleOperationsConfig,
  type MotorcycleParcelInput,
} from "./motorcycleOperations";

export type VehicleCategoryKey =
  | "motorcycle"
  | "car"
  | "van"
  | "pickup_truck"
  | "medium_truck"
  | "heavy_truck";

export const VEHICLE_CATEGORY_ORDER: VehicleCategoryKey[] = [
  "motorcycle",
  "car",
  "van",
  "pickup_truck",
  "medium_truck",
  "heavy_truck",
];

export type CoverageMode = "concentrated_barangay" | "multi_district" | "regional_bulk";

export type VehicleCategoryIncentiveRule = {
  category: VehicleCategoryKey;
  label: string;
  coverageMode: CoverageMode;
  maxAreasPerDriverPerDay: number | null;
  maxAreaRadiusKm: number | null;
  maxBatchWeightKg: number;
  maxPackageDimensionCm: number | null;
  maxWorkingHoursPerDay: number;
  allowMultiBatchReplenishment: boolean;
  baseDailyCompensation: number;
  dailyParcelTarget: number;
  incentiveStartsAfterParcels: number;
  routeDistanceBonusPerKm: number;
  onTimeBonusPct: number;
  onTimeThresholdPct: number;
  incentiveTiers: MotorcycleIncentiveTier[];
};

export type VehicleIncentivePolicyConfig = {
  currency: "PHP";
  requireProofOfDelivery: boolean;
  requireAdminApprovalForPayout: boolean;
  categories: Record<VehicleCategoryKey, VehicleCategoryIncentiveRule>;
};

export const DEFAULT_VEHICLE_INCENTIVE_POLICY: VehicleIncentivePolicyConfig = {
  currency: "PHP",
  requireProofOfDelivery: true,
  requireAdminApprovalForPayout: true,
  categories: {
    motorcycle: {
      category: "motorcycle",
      label: "Motorcycle",
      coverageMode: "concentrated_barangay",
      maxAreasPerDriverPerDay: DEFAULT_MOTORCYCLE_CONFIG.maxAreasPerDriverPerDay,
      maxAreaRadiusKm: DEFAULT_MOTORCYCLE_CONFIG.maxAreaRadiusKm,
      maxBatchWeightKg: DEFAULT_MOTORCYCLE_CONFIG.maxBatchWeightKg,
      maxPackageDimensionCm: DEFAULT_MOTORCYCLE_CONFIG.maxPackageDimensionCm,
      maxWorkingHoursPerDay: DEFAULT_MOTORCYCLE_CONFIG.maxWorkingHoursPerDay,
      allowMultiBatchReplenishment: DEFAULT_MOTORCYCLE_CONFIG.allowMultiBatchReplenishment,
      baseDailyCompensation: 650,
      dailyParcelTarget: 20,
      incentiveStartsAfterParcels: 0,
      routeDistanceBonusPerKm: 0,
      onTimeBonusPct: 10,
      onTimeThresholdPct: 90,
      incentiveTiers: [
        { id: "mc-std", label: "Standard Rider", minParcels: 1, maxParcels: 20, ratePerParcel: 12, tierBonus: 0 },
        { id: "mc-high", label: "High Performer", minParcels: 21, maxParcels: 40, ratePerParcel: 16, tierBonus: 150 },
        { id: "mc-elite", label: "Elite Rider", minParcels: 41, maxParcels: null, ratePerParcel: 20, tierBonus: 350 },
      ],
    },
    car: {
      category: "car",
      label: "Car / Sedan",
      coverageMode: "multi_district",
      maxAreasPerDriverPerDay: null,
      maxAreaRadiusKm: null,
      maxBatchWeightKg: 150,
      maxPackageDimensionCm: 90,
      maxWorkingHoursPerDay: 8,
      allowMultiBatchReplenishment: true,
      baseDailyCompensation: 750,
      dailyParcelTarget: 25,
      incentiveStartsAfterParcels: 10,
      routeDistanceBonusPerKm: 1.0,
      onTimeBonusPct: 10,
      onTimeThresholdPct: 90,
      incentiveTiers: [
        { id: "car-std", label: "Standard Car", minParcels: 11, maxParcels: 25, ratePerParcel: 14, tierBonus: 0 },
        { id: "car-high", label: "High Output", minParcels: 26, maxParcels: 45, ratePerParcel: 18, tierBonus: 180 },
        { id: "car-elite", label: "Top Performer", minParcels: 46, maxParcels: null, ratePerParcel: 22, tierBonus: 400 },
      ],
    },
    van: {
      category: "van",
      label: "Delivery Van / L300",
      coverageMode: "multi_district",
      maxAreasPerDriverPerDay: null,
      maxAreaRadiusKm: null,
      maxBatchWeightKg: 1000,
      maxPackageDimensionCm: null,
      maxWorkingHoursPerDay: 8,
      allowMultiBatchReplenishment: true,
      baseDailyCompensation: 850,
      dailyParcelTarget: 35,
      incentiveStartsAfterParcels: 15,
      routeDistanceBonusPerKm: 1.5,
      onTimeBonusPct: 10,
      onTimeThresholdPct: 90,
      incentiveTiers: [
        { id: "van-std", label: "Standard Van/L300", minParcels: 16, maxParcels: 35, ratePerParcel: 15, tierBonus: 0 },
        { id: "van-high", label: "High Volume", minParcels: 36, maxParcels: 60, ratePerParcel: 20, tierBonus: 250 },
        { id: "van-elite", label: "Master Van Driver", minParcels: 61, maxParcels: null, ratePerParcel: 25, tierBonus: 500 },
      ],
    },
    pickup_truck: {
      category: "pickup_truck",
      label: "Pickup / Light Truck",
      coverageMode: "multi_district",
      maxAreasPerDriverPerDay: null,
      maxAreaRadiusKm: null,
      maxBatchWeightKg: 1500,
      maxPackageDimensionCm: null,
      maxWorkingHoursPerDay: 8,
      allowMultiBatchReplenishment: true,
      baseDailyCompensation: 900,
      dailyParcelTarget: 30,
      incentiveStartsAfterParcels: 12,
      routeDistanceBonusPerKm: 2.0,
      onTimeBonusPct: 10,
      onTimeThresholdPct: 90,
      incentiveTiers: [
        { id: "pu-std", label: "Standard Light Truck", minParcels: 13, maxParcels: 30, ratePerParcel: 18, tierBonus: 0 },
        { id: "pu-high", label: "Heavy Output", minParcels: 31, maxParcels: 50, ratePerParcel: 23, tierBonus: 280 },
        { id: "pu-elite", label: "Elite Light Truck", minParcels: 51, maxParcels: null, ratePerParcel: 28, tierBonus: 550 },
      ],
    },
    medium_truck: {
      category: "medium_truck",
      label: "Medium Truck",
      coverageMode: "regional_bulk",
      maxAreasPerDriverPerDay: null,
      maxAreaRadiusKm: null,
      maxBatchWeightKg: 3500,
      maxPackageDimensionCm: null,
      maxWorkingHoursPerDay: 9,
      allowMultiBatchReplenishment: true,
      baseDailyCompensation: 1050,
      dailyParcelTarget: 25,
      incentiveStartsAfterParcels: 10,
      routeDistanceBonusPerKm: 2.5,
      onTimeBonusPct: 10,
      onTimeThresholdPct: 88,
      incentiveTiers: [
        { id: "med-std", label: "Standard Medium", minParcels: 11, maxParcels: 25, ratePerParcel: 22, tierBonus: 0 },
        { id: "med-high", label: "Regional Performer", minParcels: 26, maxParcels: 40, ratePerParcel: 28, tierBonus: 350 },
        { id: "med-elite", label: "Elite Freight", minParcels: 41, maxParcels: null, ratePerParcel: 35, tierBonus: 700 },
      ],
    },
    heavy_truck: {
      category: "heavy_truck",
      label: "Heavy Truck",
      coverageMode: "regional_bulk",
      maxAreasPerDriverPerDay: null,
      maxAreaRadiusKm: null,
      maxBatchWeightKg: 8000,
      maxPackageDimensionCm: null,
      maxWorkingHoursPerDay: 10,
      allowMultiBatchReplenishment: false,
      baseDailyCompensation: 1250,
      dailyParcelTarget: 20,
      incentiveStartsAfterParcels: 8,
      routeDistanceBonusPerKm: 3.5,
      onTimeBonusPct: 10,
      onTimeThresholdPct: 85,
      incentiveTiers: [
        { id: "hvy-std", label: "Standard Heavy", minParcels: 9, maxParcels: 20, ratePerParcel: 28, tierBonus: 0 },
        { id: "hvy-high", label: "Bulk Specialist", minParcels: 21, maxParcels: 35, ratePerParcel: 35, tierBonus: 450 },
        { id: "hvy-elite", label: "Heavy Fleet Lead", minParcels: 36, maxParcels: null, ratePerParcel: 42, tierBonus: 900 },
      ],
    },
  },
};

export function classifyVehicleCategory(rawVehicleType: unknown): VehicleCategoryKey {
  const s = String(rawVehicleType || "").trim().toLowerCase();
  if (/motor|moto|scooter|bike|2[\s-]?wheel/.test(s)) return "motorcycle";
  if (/heavy\s*truck|wing\s*van|10[\s-]?wheel|trailer|tractor/.test(s)) return "heavy_truck";
  if (/medium\s*truck|6[\s-]?wheel|elf|canter/.test(s)) return "medium_truck";
  if (/pickup|pick-up|light\s*truck|4[\s-]?wheel/.test(s)) return "pickup_truck";
  if (/car|sedan|hatchback|mpv|suv/.test(s)) return "car";
  if (/l300|van|delivery\s*van|cargo\s*van|closed\s*van|hiace/.test(s)) return "van";
  return "van";
}

function sanitizeTiers(rawTiers: unknown, fallback: MotorcycleIncentiveTier[]): MotorcycleIncentiveTier[] {
  if (!Array.isArray(rawTiers) || rawTiers.length === 0) return fallback.map((t) => ({ ...t }));
  const parsed = rawTiers
    .map((item, idx): MotorcycleIncentiveTier | null => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return null;
      const row = item as Record<string, unknown>;
      const minParcels = Math.max(1, Math.round(Number(row.minParcels)));
      const maxParcels =
        row.maxParcels === null || row.maxParcels === "" || row.maxParcels === undefined
          ? null
          : Math.round(Number(row.maxParcels));
      const ratePerParcel = Number(row.ratePerParcel);
      const tierBonus = Number(row.tierBonus ?? 0);
      if (
        !Number.isFinite(minParcels) ||
        !Number.isFinite(ratePerParcel) ||
        ratePerParcel < 0 ||
        !Number.isFinite(tierBonus) ||
        tierBonus < 0
      ) {
        return null;
      }
      if (maxParcels !== null && (!Number.isFinite(maxParcels) || maxParcels < minParcels)) return null;
      return {
        id: String(row.id || `tier-${idx + 1}`).trim() || `tier-${idx + 1}`,
        label: String(row.label || `Tier ${idx + 1}`).trim() || `Tier ${idx + 1}`,
        minParcels,
        maxParcels,
        ratePerParcel: Number(ratePerParcel.toFixed(2)),
        tierBonus: Number(tierBonus.toFixed(2)),
      };
    })
    .filter((t): t is MotorcycleIncentiveTier => t !== null)
    .sort((a, b) => a.minParcels - b.minParcels);
  return parsed.length > 0 ? parsed : fallback.map((t) => ({ ...t }));
}

function clamp(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function normalizeVehicleIncentivePolicy(
  raw: unknown,
  legacyMotorcycleRaw?: unknown
): VehicleIncentivePolicyConfig {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const srcCategories =
    src.categories && typeof src.categories === "object" && !Array.isArray(src.categories)
      ? (src.categories as Record<string, unknown>)
      : {};
  const legacyMc =
    legacyMotorcycleRaw && typeof legacyMotorcycleRaw === "object" && !Array.isArray(legacyMotorcycleRaw)
      ? (legacyMotorcycleRaw as Record<string, unknown>)
      : null;

  const categories = {} as Record<VehicleCategoryKey, VehicleCategoryIncentiveRule>;
  for (const key of VEHICLE_CATEGORY_ORDER) {
    const def = DEFAULT_VEHICLE_INCENTIVE_POLICY.categories[key];
    const rowRaw = srcCategories[key];
    const row =
      rowRaw && typeof rowRaw === "object" && !Array.isArray(rowRaw)
        ? (rowRaw as Record<string, unknown>)
        : key === "motorcycle" && legacyMc
          ? legacyMc
          : {};
    categories[key] = {
      category: key,
      label: typeof row.label === "string" && row.label.trim() ? row.label.trim() : def.label,
      coverageMode:
        row.coverageMode === "concentrated_barangay" ||
        row.coverageMode === "multi_district" ||
        row.coverageMode === "regional_bulk"
          ? row.coverageMode
          : def.coverageMode,
      maxAreasPerDriverPerDay:
        key === "motorcycle"
          ? Math.round(clamp(row.maxAreasPerDriverPerDay, def.maxAreasPerDriverPerDay ?? 2, 1, 2))
          : row.maxAreasPerDriverPerDay === null || row.maxAreasPerDriverPerDay === ""
            ? null
            : row.maxAreasPerDriverPerDay === undefined
              ? def.maxAreasPerDriverPerDay
              : Math.round(clamp(row.maxAreasPerDriverPerDay, 10, 1, 50)),
      maxAreaRadiusKm:
        key === "motorcycle"
          ? Number(clamp(row.maxAreaRadiusKm, def.maxAreaRadiusKm ?? 3.5, 0.5, 15).toFixed(2))
          : row.maxAreaRadiusKm === null || row.maxAreaRadiusKm === ""
            ? null
            : row.maxAreaRadiusKm === undefined
              ? def.maxAreaRadiusKm
              : Number(clamp(row.maxAreaRadiusKm, 15, 0.5, 100).toFixed(2)),
      maxBatchWeightKg: Number(clamp(row.maxBatchWeightKg, def.maxBatchWeightKg, 5, 25000).toFixed(1)),
      maxPackageDimensionCm:
        row.maxPackageDimensionCm === null || row.maxPackageDimensionCm === ""
          ? null
          : row.maxPackageDimensionCm === undefined
            ? def.maxPackageDimensionCm
            : Number(clamp(row.maxPackageDimensionCm, 100, 15, 500).toFixed(1)),
      maxWorkingHoursPerDay: Number(clamp(row.maxWorkingHoursPerDay, def.maxWorkingHoursPerDay, 2, 14).toFixed(1)),
      allowMultiBatchReplenishment:
        typeof row.allowMultiBatchReplenishment === "boolean"
          ? row.allowMultiBatchReplenishment
          : def.allowMultiBatchReplenishment,
      baseDailyCompensation: Number(clamp(row.baseDailyCompensation, def.baseDailyCompensation, 0, 50000).toFixed(2)),
      dailyParcelTarget: Math.round(clamp(row.dailyParcelTarget, def.dailyParcelTarget, 1, 500)),
      incentiveStartsAfterParcels: Math.round(clamp(row.incentiveStartsAfterParcels, def.incentiveStartsAfterParcels, 0, 300)),
      routeDistanceBonusPerKm: Number(clamp(row.routeDistanceBonusPerKm, def.routeDistanceBonusPerKm, 0, 100).toFixed(2)),
      onTimeBonusPct: Number(clamp(row.onTimeBonusPct, def.onTimeBonusPct, 0, 100).toFixed(1)),
      onTimeThresholdPct: Number(clamp(row.onTimeThresholdPct, def.onTimeThresholdPct, 50, 100).toFixed(1)),
      incentiveTiers: sanitizeTiers(row.incentiveTiers, def.incentiveTiers),
    };
  }

  return {
    currency: "PHP",
    requireProofOfDelivery:
      typeof src.requireProofOfDelivery === "boolean"
        ? src.requireProofOfDelivery
        : typeof legacyMc?.requireProofOfDelivery === "boolean"
          ? (legacyMc.requireProofOfDelivery as boolean)
          : DEFAULT_VEHICLE_INCENTIVE_POLICY.requireProofOfDelivery,
    requireAdminApprovalForPayout:
      typeof src.requireAdminApprovalForPayout === "boolean"
        ? src.requireAdminApprovalForPayout
        : DEFAULT_VEHICLE_INCENTIVE_POLICY.requireAdminApprovalForPayout,
    categories,
  };
}

export function validateVehicleIncentivePolicy(
  raw: unknown
): { valid: true; policy: VehicleIncentivePolicyConfig } | { valid: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, error: "Incentive policy must be a JSON object." };
  }
  const src = raw as Record<string, unknown>;
  const srcCategories =
    src.categories && typeof src.categories === "object" && !Array.isArray(src.categories)
      ? (src.categories as Record<string, unknown>)
      : null;
  if (!srcCategories) {
    return { valid: false, error: "Incentive policy must include a categories object." };
  }

  for (const key of VEHICLE_CATEGORY_ORDER) {
    const rawCat = srcCategories[key];
    if (rawCat === undefined) continue;
    if (!rawCat || typeof rawCat !== "object" || Array.isArray(rawCat)) {
      return { valid: false, error: `Invalid configuration for category ${key}.` };
    }
    const row = rawCat as Record<string, unknown>;
    if (key === "motorcycle" && row.maxAreasPerDriverPerDay !== undefined) {
      const m = Number(row.maxAreasPerDriverPerDay);
      if (!Number.isInteger(m) || m < 1 || m > 2) {
        return { valid: false, error: "Motorcycle max areas/barangays per day must be 1 or 2." };
      }
    }
    if (row.baseDailyCompensation !== undefined) {
      const b = Number(row.baseDailyCompensation);
      if (!Number.isFinite(b) || b < 0 || b > 50000) {
        return { valid: false, error: `${key}: base daily compensation must be between 0 and 50,000 PHP.` };
      }
    }
    if (row.routeDistanceBonusPerKm !== undefined) {
      const d = Number(row.routeDistanceBonusPerKm);
      if (!Number.isFinite(d) || d < 0 || d > 100) {
        return { valid: false, error: `${key}: route distance bonus per km must be between 0 and 100 PHP.` };
      }
    }
    if (row.incentiveTiers !== undefined) {
      if (!Array.isArray(row.incentiveTiers) || row.incentiveTiers.length === 0) {
        return { valid: false, error: `${key}: at least one incentive tier is required.` };
      }
      const sorted = [...row.incentiveTiers]
        .map((t) => {
          if (!t || typeof t !== "object") return null;
          const r = t as Record<string, unknown>;
          return {
            minParcels: Number(r.minParcels),
            maxParcels: r.maxParcels === null || r.maxParcels === "" || r.maxParcels === undefined ? null : Number(r.maxParcels),
            ratePerParcel: Number(r.ratePerParcel),
            tierBonus: Number(r.tierBonus ?? 0),
          };
        })
        .sort((a, b) => (a?.minParcels ?? 0) - (b?.minParcels ?? 0));

      for (let i = 0; i < sorted.length; i += 1) {
        const t = sorted[i];
        if (!t || !Number.isInteger(t.minParcels) || t.minParcels < 1) {
          return { valid: false, error: `${key}: tier ${i + 1} minParcels must be an integer >= 1.` };
        }
        if (t.maxParcels !== null && (!Number.isInteger(t.maxParcels) || t.maxParcels < t.minParcels)) {
          return { valid: false, error: `${key}: tier ${i + 1} maxParcels must be >= minParcels.` };
        }
        if (!Number.isFinite(t.ratePerParcel) || t.ratePerParcel < 0) {
          return { valid: false, error: `${key}: tier ${i + 1} ratePerParcel must be non-negative.` };
        }
        if (!Number.isFinite(t.tierBonus) || t.tierBonus < 0) {
          return { valid: false, error: `${key}: tier ${i + 1} tierBonus must be non-negative.` };
        }
        if (i > 0) {
          const prev = sorted[i - 1]!;
          if (prev.maxParcels === null || t.minParcels <= prev.maxParcels) {
            return { valid: false, error: `${key}: incentive tier parcel ranges must not overlap.` };
          }
        }
      }
    }
  }

  return { valid: true, policy: normalizeVehicleIncentivePolicy(src) };
}

export function extractLegacyMotorcycleConfig(policy: VehicleIncentivePolicyConfig): MotorcycleOperationsConfig {
  const mc = policy.categories.motorcycle;
  return {
    maxAreasPerDriverPerDay: mc.maxAreasPerDriverPerDay ?? 2,
    maxAreaRadiusKm: mc.maxAreaRadiusKm ?? 3.5,
    maxBatchWeightKg: mc.maxBatchWeightKg,
    maxPackageDimensionCm: mc.maxPackageDimensionCm ?? 45,
    maxWorkingHoursPerDay: mc.maxWorkingHoursPerDay,
    estimatedMinutesPerStop: DEFAULT_MOTORCYCLE_CONFIG.estimatedMinutesPerStop,
    hubReplenishmentMinutes: DEFAULT_MOTORCYCLE_CONFIG.hubReplenishmentMinutes,
    allowMultiBatchReplenishment: mc.allowMultiBatchReplenishment,
    requireProofOfDelivery: policy.requireProofOfDelivery,
    currency: policy.currency,
    baseDailyCompensation: mc.baseDailyCompensation,
    incentiveStartsAfterParcels: mc.incentiveStartsAfterParcels,
    onTimeBonusPct: mc.onTimeBonusPct,
    onTimeThresholdPct: mc.onTimeThresholdPct,
    incentiveTiers: mc.incentiveTiers,
  };
}

export type DriverPerformanceStatus = "Top Performer" | "On Track" | "Needs Review" | "At Risk";

export type AchievedMilestone = {
  id: string;
  label: string;
  kind: "tier" | "target" | "on_time" | "zero_exception";
  rewardNote: string;
};

export type VehicleDriverIncentiveBreakdown = {
  currency: "PHP";
  vehicleCategory: VehicleCategoryKey;
  vehicleCategoryLabel: string;
  coverageMode: CoverageMode;
  periodDays: number;
  dailyParcelTarget: number;
  periodParcelTarget: number;
  targetProgressPct: number;
  totalAssignedParcels: number;
  verifiedCompletedParcels: number;
  remainingParcels: number;
  failedOrReturnedCount: number;
  successRatePct: number | null;
  performanceStatus: DriverPerformanceStatus;
  milestonesAchieved: AchievedMilestone[];
  duplicateCreditsPrevented: number;
  creditedParcelIds: string[];
  excludedParcels: {
    cancelled: number;
    failed: number;
    returned: number;
    unverified: number;
    duplicate: number;
    total: number;
  };
  completedBatches: number;
  onTimeRatePct: number | null;
  baseCompensation: number;
  incentiveStartsAfterParcels: number;
  eligibleIncentiveParcels: number;
  activeTier: MotorcycleIncentiveTier | null;
  perParcelRate: number;
  perParcelIncentiveAmount: number;
  tierBonusAmount: number;
  onTimeBonusAmount: number;
  routeDistanceBonusPerKm: number;
  routeDistanceBonusAmount: number;
  totalAdditionalIncentives: number;
  deductionsAmount: number;
  adjustmentsAmount: number;
  adjustmentReason: string | null;
  totalEstimatedPayout: number;
  nextTier: {
    label: string;
    minParcels: number;
    parcelsNeeded: number;
    ratePerParcel: number;
    tierBonus: number;
  } | null;
  routeEfficiency: {
    totalDistanceKm: number;
    distanceSavedKm: number;
    kmPerCompletedParcel: number | null;
  };
  policyNote: string;
};

function classifyOutcome(statusRaw: string | null | undefined): "completed" | "cancelled" | "failed" | "returned" | "active" {
  const s = String(statusRaw || "").toLowerCase().trim();
  if (/cancel/.test(s)) return "cancelled";
  if (/return|returning|rto/.test(s)) return "returned";
  if (/fail|reject|missing|undeliver/.test(s)) return "failed";
  if (/^(delivered|completed|done|pod_verified)$/.test(s) || s.includes("delivered") || s.includes("completed")) return "completed";
  return "active";
}

export function calculateVehicleDriverIncentive(params: {
  vehicleType?: string | null;
  trips: Array<Record<string, unknown>>;
  parcels: Array<Record<string, unknown>>;
  tripStops?: Array<Record<string, unknown>>;
  proofsOfDelivery?: Array<Record<string, unknown>>;
  routePlans?: Array<Record<string, unknown>>;
  policy: VehicleIncentivePolicyConfig;
  alreadyCreditedParcelIds?: Set<string>;
  periodDays?: number;
  deductionsAmount?: number;
  adjustmentsAmount?: number;
  adjustmentReason?: string | null;
}): VehicleDriverIncentiveBreakdown {
  const {
    vehicleType,
    trips,
    parcels,
    tripStops = [],
    proofsOfDelivery = [],
    routePlans = [],
    policy,
    alreadyCreditedParcelIds,
    periodDays = 1,
    deductionsAmount: rawDeductions = 0,
    adjustmentsAmount: rawAdjustments = 0,
    adjustmentReason: rawAdjustmentReason = null,
  } = params;

  const effectiveDays = Math.max(1, Math.round(Number.isFinite(Number(periodDays)) ? Number(periodDays) : 1));
  const category = classifyVehicleCategory(vehicleType);
  const rule = policy.categories[category];

  const verifiedTripIds = new Set<string>();
  const verifiedPodTimestamps = new Map<string, string>();
  for (const pod of proofsOfDelivery) {
    const tripId = String(pod.trip_id ?? "").trim();
    if (!tripId) continue;
    const hasEvidence = Boolean(
      String(pod.delivery_photo_url ?? "").trim() ||
      String(pod.receiver_signature_url ?? "").trim() ||
      String(pod.delivered_at ?? "").trim()
    );
    if (hasEvidence) {
      verifiedTripIds.add(tripId);
      if (pod.delivered_at) verifiedPodTimestamps.set(tripId, String(pod.delivered_at));
    }
  }

  const routePlanById = new Map<string, Record<string, unknown>>();
  for (const rp of routePlans) routePlanById.set(String(rp.id ?? ""), rp);

  const tripById = new Map<string, Record<string, unknown>>();
  let completedBatches = 0;
  let totalDistanceKm = 0;
  let distanceSavedKm = 0;
  let onTimeCompleted = 0;
  let timedCompleted = 0;

  for (const trip of trips) {
    const id = String(trip.id ?? "");
    tripById.set(id, trip);
    const outcome = classifyOutcome(String(trip.status ?? ""));
    const dist = Number(trip.actual_distance_km ?? trip.distance_km ?? 0);
    if (Number.isFinite(dist) && dist > 0) totalDistanceKm += dist;

    const rp = routePlanById.get(String(trip.route_plan_id ?? ""));
    const saved = Number(rp?.distance_saved_km ?? 0);
    if (Number.isFinite(saved) && saved > 0) distanceSavedKm += saved;

    if (outcome === "completed" && (!policy.requireProofOfDelivery || verifiedTripIds.has(id))) {
      completedBatches += 1;
      const deadline = trip.eta_at ?? trip.estimated_arrival ?? rp?.expected_arrival;
      const delivered = verifiedPodTimestamps.get(id) ?? trip.completed_at ?? trip.actual_arrival;
      if (deadline && delivered) {
        const dMs = new Date(String(deadline)).getTime();
        const aMs = new Date(String(delivered)).getTime();
        if (Number.isFinite(dMs) && Number.isFinite(aMs)) {
          timedCompleted += 1;
          if (aMs <= dMs + 5 * 60_000) onTimeCompleted += 1;
        }
      }
    }
  }

  const stopCompletedParcelIds = new Set<string>();
  const stopExcludedOutcome = new Map<string, "cancelled" | "failed" | "returned">();
  for (const stop of tripStops) {
    const stopOutcome = classifyOutcome(String(stop.status ?? ""));
    const ids = Array.isArray(stop.parcel_ids) ? stop.parcel_ids.map((x) => String(x)) : [];
    for (const pid of ids) {
      if (stopOutcome === "completed") stopCompletedParcelIds.add(pid);
      else if (stopOutcome === "cancelled" || stopOutcome === "failed" || stopOutcome === "returned") {
        stopExcludedOutcome.set(pid, stopOutcome);
      }
    }
  }

  const seenParcelIds = new Set<string>();
  const creditedParcelIds: string[] = [];
  let verifiedCompletedParcels = 0;
  let remainingParcels = 0;
  let duplicateCreditsPrevented = 0;
  const excluded = { cancelled: 0, failed: 0, returned: 0, unverified: 0, duplicate: 0, total: 0 };

  for (const parcel of parcels) {
    const pid = String(parcel.id ?? "").trim();
    if (!pid) continue;

    // Duplicate prevention: never count the same parcel ID twice in one calculation
    if (seenParcelIds.has(pid)) {
      duplicateCreditsPrevented += 1;
      excluded.duplicate += 1;
      excluded.total += 1;
      continue;
    }
    seenParcelIds.add(pid);

    const tripId = String(parcel.trip_id ?? "");
    const trip = tripById.get(tripId);
    const parcelOutcome = classifyOutcome(String(parcel.status ?? ""));
    const tripOutcome = trip ? classifyOutcome(String(trip.status ?? "")) : null;
    const stopExcl = stopExcludedOutcome.get(pid);

    if (parcelOutcome === "cancelled" || tripOutcome === "cancelled" || stopExcl === "cancelled") {
      excluded.cancelled += 1;
      excluded.total += 1;
      continue;
    }
    if (parcelOutcome === "returned" || tripOutcome === "returned" || stopExcl === "returned") {
      excluded.returned += 1;
      excluded.total += 1;
      continue;
    }
    if (parcelOutcome === "failed" || tripOutcome === "failed" || stopExcl === "failed") {
      excluded.failed += 1;
      excluded.total += 1;
      continue;
    }

    const isCompleted = parcelOutcome === "completed" || stopCompletedParcelIds.has(pid) || tripOutcome === "completed";
    if (isCompleted) {
      if (alreadyCreditedParcelIds && alreadyCreditedParcelIds.has(pid)) {
        duplicateCreditsPrevented += 1;
        excluded.duplicate += 1;
        excluded.total += 1;
        continue;
      }
      const hasPod = tripId ? verifiedTripIds.has(tripId) : false;
      if (policy.requireProofOfDelivery && !hasPod) {
        excluded.unverified += 1;
        excluded.total += 1;
      } else {
        verifiedCompletedParcels += 1;
        creditedParcelIds.push(pid);
      }
    } else {
      remainingParcels += 1;
    }
  }

  const periodParcelTarget = rule.dailyParcelTarget * effectiveDays;
  const scaledThreshold = rule.incentiveStartsAfterParcels * effectiveDays;
  const baseCompensation = Number((rule.baseDailyCompensation * effectiveDays).toFixed(2));
  const eligibleIncentiveParcels = Math.max(0, verifiedCompletedParcels - scaledThreshold);
  const sortedTiers = [...rule.incentiveTiers].sort((a, b) => a.minParcels - b.minParcels);
  const tierBasisCount = effectiveDays === 1 ? verifiedCompletedParcels : Math.floor(verifiedCompletedParcels / effectiveDays);
  const activeTier =
    sortedTiers.find(
      (tier) =>
        tierBasisCount >= tier.minParcels &&
        (tier.maxParcels === null || tierBasisCount <= tier.maxParcels)
    ) ?? null;

  const perParcelRate = activeTier ? activeTier.ratePerParcel : 0;
  const perParcelIncentiveAmount = Number((eligibleIncentiveParcels * perParcelRate).toFixed(2));
  const tierBonusAmount = activeTier ? Number((activeTier.tierBonus * effectiveDays).toFixed(2)) : 0;

  const onTimeRatePct = timedCompleted > 0 ? Number(((onTimeCompleted / timedCompleted) * 100).toFixed(1)) : null;
  const qualifiesOnTimeBonus =
    onTimeRatePct !== null &&
    verifiedCompletedParcels > 0 &&
    onTimeRatePct >= rule.onTimeThresholdPct &&
    rule.onTimeBonusPct > 0;
  const onTimeBonusAmount = qualifiesOnTimeBonus
    ? Number((((perParcelIncentiveAmount + tierBonusAmount) * rule.onTimeBonusPct) / 100).toFixed(2))
    : 0;

  const routeDistanceBonusAmount =
    verifiedCompletedParcels > 0 && rule.routeDistanceBonusPerKm > 0
      ? Number((totalDistanceKm * rule.routeDistanceBonusPerKm).toFixed(2))
      : 0;

  const totalAdditionalIncentives = Number(
    (perParcelIncentiveAmount + tierBonusAmount + onTimeBonusAmount + routeDistanceBonusAmount).toFixed(2)
  );
  const deductionsAmount = Math.max(0, Number((Number.isFinite(Number(rawDeductions)) ? Number(rawDeductions) : 0).toFixed(2)));
  const adjustmentsAmount = Number((Number.isFinite(Number(rawAdjustments)) ? Number(rawAdjustments) : 0).toFixed(2));
  const adjustmentReason = rawAdjustmentReason && String(rawAdjustmentReason).trim()
    ? String(rawAdjustmentReason).trim().slice(0, 500)
    : null;
  const totalEstimatedPayout = Number(
    Math.max(0, baseCompensation + totalAdditionalIncentives + adjustmentsAmount - deductionsAmount).toFixed(2)
  );

  const nextTierObj = sortedTiers.find((t) => t.minParcels > tierBasisCount) ?? null;
  const nextTier = nextTierObj
    ? {
        label: nextTierObj.label,
        minParcels: nextTierObj.minParcels * effectiveDays,
        parcelsNeeded: Math.max(1, nextTierObj.minParcels * effectiveDays - verifiedCompletedParcels),
        ratePerParcel: nextTierObj.ratePerParcel,
        tierBonus: Number((nextTierObj.tierBonus * effectiveDays).toFixed(2)),
      }
    : null;

  const targetProgressPct =
    periodParcelTarget > 0 ? Math.min(100, Math.round((verifiedCompletedParcels / periodParcelTarget) * 100)) : 100;

  const failedOrReturnedCount = excluded.failed + excluded.returned;
  const successDenominator = verifiedCompletedParcels + failedOrReturnedCount;
  const successRatePct =
    successDenominator > 0 ? Number(((verifiedCompletedParcels / successDenominator) * 100).toFixed(1)) : null;

  const milestonesAchieved: AchievedMilestone[] = [];
  if (activeTier) {
    milestonesAchieved.push({
      id: `tier-${activeTier.id}`,
      label: activeTier.label,
      kind: "tier",
      rewardNote:
        tierBonusAmount > 0
          ? `PHP ${perParcelRate}/parcel + PHP ${tierBonusAmount.toFixed(2)} bonus`
          : `PHP ${perParcelRate}/parcel`,
    });
  }
  if (verifiedCompletedParcels >= periodParcelTarget && periodParcelTarget > 0) {
    milestonesAchieved.push({
      id: "daily-target-met",
      label: effectiveDays === 1 ? "Daily Target Hit" : "Period Target Hit",
      kind: "target",
      rewardNote: `${verifiedCompletedParcels} / ${periodParcelTarget} verified`,
    });
  }
  if (qualifiesOnTimeBonus && onTimeRatePct !== null) {
    milestonesAchieved.push({
      id: "on-time-bonus",
      label: `On-Time >= ${rule.onTimeThresholdPct}%`,
      kind: "on_time",
      rewardNote: `+${rule.onTimeBonusPct}% bonus (${onTimeRatePct}%)`,
    });
  }
  if (
    verifiedCompletedParcels > 0 &&
    excluded.failed === 0 &&
    excluded.returned === 0 &&
    excluded.cancelled === 0
  ) {
    milestonesAchieved.push({
      id: "zero-exception",
      label: "Zero Exceptions",
      kind: "zero_exception",
      rewardNote: "100% clean delivery record",
    });
  }

  let performanceStatus: DriverPerformanceStatus;
  if (verifiedCompletedParcels === 0 && failedOrReturnedCount > 0) {
    performanceStatus = "At Risk";
  } else if (
    verifiedCompletedParcels >= periodParcelTarget &&
    (successRatePct === null || successRatePct >= 95) &&
    (onTimeRatePct === null || onTimeRatePct >= rule.onTimeThresholdPct)
  ) {
    performanceStatus = "Top Performer";
  } else if (
    (successRatePct !== null && successRatePct < 75) ||
    (onTimeRatePct !== null && onTimeRatePct < rule.onTimeThresholdPct - 20) ||
    (failedOrReturnedCount >= 3 && verifiedCompletedParcels < periodParcelTarget * 0.5)
  ) {
    performanceStatus = "At Risk";
  } else if (
    verifiedCompletedParcels > 0 &&
    targetProgressPct >= 70 &&
    (successRatePct === null || successRatePct >= 85) &&
    (onTimeRatePct === null || onTimeRatePct >= rule.onTimeThresholdPct - 10)
  ) {
    performanceStatus = "On Track";
  } else {
    performanceStatus = "Needs Review";
  }

  return {
    currency: policy.currency,
    vehicleCategory: category,
    vehicleCategoryLabel: rule.label,
    coverageMode: rule.coverageMode,
    periodDays: effectiveDays,
    dailyParcelTarget: rule.dailyParcelTarget,
    periodParcelTarget,
    targetProgressPct,
    totalAssignedParcels: seenParcelIds.size,
    verifiedCompletedParcels,
    remainingParcels,
    failedOrReturnedCount,
    successRatePct,
    performanceStatus,
    milestonesAchieved,
    duplicateCreditsPrevented,
    creditedParcelIds,
    excludedParcels: excluded,
    completedBatches,
    onTimeRatePct,
    baseCompensation,
    incentiveStartsAfterParcels: scaledThreshold,
    eligibleIncentiveParcels,
    activeTier,
    perParcelRate,
    perParcelIncentiveAmount,
    tierBonusAmount,
    onTimeBonusAmount,
    routeDistanceBonusPerKm: rule.routeDistanceBonusPerKm,
    routeDistanceBonusAmount,
    totalAdditionalIncentives,
    deductionsAmount,
    adjustmentsAmount,
    adjustmentReason,
    totalEstimatedPayout,
    nextTier,
    routeEfficiency: {
      totalDistanceKm: Number(totalDistanceKm.toFixed(2)),
      distanceSavedKm: Number(distanceSavedKm.toFixed(2)),
      kmPerCompletedParcel:
        verifiedCompletedParcels > 0 ? Number((totalDistanceKm / verifiedCompletedParcels).toFixed(2)) : null,
    },
    policyNote: policy.requireProofOfDelivery
      ? `${rule.label} rule: Verified POD deliveries only. Cancelled, failed, rejected, returned, unverified, and duplicate parcel credits are excluded. Paid via company payroll.`
      : `${rule.label} rule: Completed deliveries only. Cancelled, failed, rejected, returned, and duplicate parcel credits are excluded. Paid via company payroll.`,
  };
}

export function planMultiVehicleWorkload(params: {
  parcels: MotorcycleParcelInput[];
  motorcycleDrivers: MotorcycleDriverInput[];
  policy: VehicleIncentivePolicyConfig;
  areaRoadDistanceKmMatrix?: number[][] | null;
}): {
  motorcycleClusters: BarangayCluster[];
  motorcycleAssignments: ReturnType<typeof planMotorcycleAreaAssignments>["assignments"];
  largerVehicleParcelIds: string[];
  largerVehicleParcelCount: number;
  largerVehicleTotalWeightKg: number;
} {
  const { parcels, motorcycleDrivers, policy, areaRoadDistanceKmMatrix } = params;
  const legacyMc = extractLegacyMotorcycleConfig(policy);
  const { clusters, oversizedParcels } = clusterParcelsByBarangay(parcels, legacyMc);
  const { assignments, unassignedClusters } = planMotorcycleAreaAssignments({
    clusters,
    drivers: motorcycleDrivers,
    config: legacyMc,
    areaRoadDistanceKmMatrix,
  });

  const overflowIds = [
    ...oversizedParcels.map((o) => String(o.parcel.id)),
    ...unassignedClusters.flatMap((c) => c.parcelIds),
  ];
  const overflowWeight =
    oversizedParcels.reduce((s, o) => s + o.weightKg, 0) +
    unassignedClusters.reduce((s, c) => s + c.totalWeightKg, 0);

  return {
    motorcycleClusters: clusters,
    motorcycleAssignments: assignments,
    largerVehicleParcelIds: overflowIds,
    largerVehicleParcelCount: overflowIds.length,
    largerVehicleTotalWeightKg: Number(overflowWeight.toFixed(2)),
  };
}
