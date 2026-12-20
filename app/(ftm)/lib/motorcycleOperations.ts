/**
 * Motorcycle-specific barangay clustering, multi-batch replenishment planning,
 * safety checks, and verified-POD performance incentive calculations.
 *
 * All rules are driven by an admin-configurable MotorcycleOperationsConfig stored
 * in public.ftm_system_settings (category = 'driver', key = 'motorcycle_operations').
 * Company-employed driver compliance: no freelance wallets, cash-out, or referrals.
 */

export type MotorcycleIncentiveTier = {
  id: string;
  label: string;
  minParcels: number;
  maxParcels: number | null;
  ratePerParcel: number;
  tierBonus: number;
};

export type MotorcycleOperationsConfig = {
  maxAreasPerDriverPerDay: number;
  maxAreaRadiusKm: number;
  maxBatchWeightKg: number;
  maxPackageDimensionCm: number;
  maxWorkingHoursPerDay: number;
  estimatedMinutesPerStop: number;
  hubReplenishmentMinutes: number;
  allowMultiBatchReplenishment: boolean;
  requireProofOfDelivery: boolean;
  currency: "PHP";
  baseDailyCompensation: number;
  incentiveStartsAfterParcels: number;
  onTimeBonusPct: number;
  onTimeThresholdPct: number;
  incentiveTiers: MotorcycleIncentiveTier[];
};

export const DEFAULT_MOTORCYCLE_CONFIG: MotorcycleOperationsConfig = {
  maxAreasPerDriverPerDay: 2,
  maxAreaRadiusKm: 3.5,
  maxBatchWeightKg: 25,
  maxPackageDimensionCm: 45,
  maxWorkingHoursPerDay: 8,
  estimatedMinutesPerStop: 6,
  hubReplenishmentMinutes: 20,
  allowMultiBatchReplenishment: true,
  requireProofOfDelivery: true,
  currency: "PHP",
  baseDailyCompensation: 650,
  incentiveStartsAfterParcels: 0,
  onTimeBonusPct: 10,
  onTimeThresholdPct: 90,
  incentiveTiers: [
    {
      id: "standard",
      label: "Standard Rider",
      minParcels: 1,
      maxParcels: 20,
      ratePerParcel: 12,
      tierBonus: 0,
    },
    {
      id: "high-performer",
      label: "High Performer",
      minParcels: 21,
      maxParcels: 40,
      ratePerParcel: 16,
      tierBonus: 150,
    },
    {
      id: "elite",
      label: "Elite Rider",
      minParcels: 41,
      maxParcels: null,
      ratePerParcel: 20,
      tierBonus: 350,
    },
  ],
};

export const MOTORCYCLE_HUB_FALLBACK = { lat: 14.5995, lng: 120.9745 };

export type MotorcycleParcelInput = {
  id: string;
  tracking_number?: string | null;
  trackingNumber?: string | null;
  recipient_name?: string | null;
  destination?: string | null;
  destination_address?: string | null;
  address?: string | null;
  dropoff_address?: string | null;
  city?: string | null;
  region?: string | null;
  dest_lat?: number | string | null;
  dest_lng?: number | string | null;
  lat?: number | string | null;
  lng?: number | string | null;
  weight_kg?: number | string | null;
  weightKg?: number | string | null;
  dimensions_cm?: string | null;
  dimensions?: string | null;
  length_cm?: number | string | null;
  width_cm?: number | string | null;
  height_cm?: number | string | null;
  status?: string | null;
  priority?: string | null;
  driver_id?: string | null;
  vehicle_id?: string | null;
  trip_id?: string | null;
  route_plan_id?: string | null;
};

export type BarangayAreaInfo = {
  barangay: string;
  city: string;
  areaKey: string;
  label: string;
};

export type ParcelSafetyResult = {
  eligible: boolean;
  reasons: string[];
  weightKg: number;
  maxDimensionCm: number | null;
};

export type BarangayCluster = {
  areaKey: string;
  barangay: string;
  city: string;
  label: string;
  lat: number | null;
  lng: number | null;
  parcelCount: number;
  totalWeightKg: number;
  parcelIds: string[];
  densityScore: number;
  estimatedMinutesSingleBatch: number;
  parcels: MotorcycleParcelInput[];
};

export type PlannedBatch = {
  batchNumber: number;
  areaKeys: string[];
  areaLabels: string[];
  parcelIds: string[];
  parcelCount: number;
  totalWeightKg: number;
  estimatedMinutes: number;
  requiresHubReplenishment: boolean;
};

export type MotorcycleDriverInput = {
  id: string;
  fullName: string;
  vehicleId: string | null;
  vehiclePlate: string | null;
  capacityKg: number | null;
  availableMinutes?: number;
  currentAssignedMinutes?: number;
};

export type RecommendedAreaAssignment = {
  driverId: string;
  driverName: string;
  vehicleId: string | null;
  vehiclePlate: string | null;
  capacityKg: number;
  assignedAreas: Array<{
    areaKey: string;
    barangay: string;
    city: string;
    label: string;
    lat: number | null;
    lng: number | null;
    parcelCount: number;
    totalWeightKg: number;
  }>;
  plannedBatches: PlannedBatch[];
  totalAssignedParcels: number;
  totalAssignedWeightKg: number;
  estimatedWorkMinutes: number;
  roadDistanceBetweenAreasKm: number | null;
  withinMaxHours: boolean;
  notes: string | null;
};

export type IncentiveExcludedBreakdown = {
  cancelled: number;
  failed: number;
  returned: number;
  unverified: number;
  total: number;
};

export type DriverIncentiveBreakdown = {
  currency: "PHP";
  totalAssignedParcels: number;
  verifiedCompletedParcels: number;
  remainingParcels: number;
  excludedParcels: IncentiveExcludedBreakdown;
  completedBatches: number;
  onTimeRatePct: number | null;
  baseCompensation: number;
  eligibleIncentiveParcels: number;
  activeTier: MotorcycleIncentiveTier | null;
  perParcelRate: number;
  perParcelIncentiveAmount: number;
  tierBonusAmount: number;
  onTimeBonusAmount: number;
  totalAdditionalIncentives: number;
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

const KNOWN_NCR_AREAS: Array<{ pattern: RegExp; name: string; city?: string }> = [
  { pattern: /\b(bel-?\s?air)\b/i, name: "Bel-Air", city: "Makati" },
  { pattern: /\b(legazpi\s+village|legazpi)\b/i, name: "Legazpi Village", city: "Makati" },
  { pattern: /\b(salcedo\s+village|salcedo)\b/i, name: "Salcedo Village", city: "Makati" },
  { pattern: /\b(san\s+lorenzo)\b/i, name: "San Lorenzo", city: "Makati" },
  { pattern: /\b(urdaneta)\b/i, name: "Urdaneta", city: "Makati" },
  { pattern: /\b(magallanes)\b/i, name: "Magallanes", city: "Makati" },
  { pattern: /\b(dasmarinas\s+village)\b/i, name: "Dasmariñas Village", city: "Makati" },
  { pattern: /\b(poblacion)\b/i, name: "Poblacion" },
  { pattern: /\b(bonifacio\s+global\s+city|bgc|fort\s+bonifacio)\b/i, name: "BGC / Fort Bonifacio", city: "Taguig" },
  { pattern: /\b(kapitolyo)\b/i, name: "Kapitolyo", city: "Pasig" },
  { pattern: /\b(ortigas\s+center|ortigas)\b/i, name: "Ortigas Center", city: "Pasig" },
  { pattern: /\b(bagong\s+ilog)\b/i, name: "Bagong Ilog", city: "Pasig" },
  { pattern: /\b(san\s+antonio)\b/i, name: "San Antonio" },
  { pattern: /\b(ugong)\b/i, name: "Ugong", city: "Pasig" },
  { pattern: /\b(binondo)\b/i, name: "Binondo", city: "Manila" },
  { pattern: /\b(ermita)\b/i, name: "Ermita", city: "Manila" },
  { pattern: /\b(malate)\b/i, name: "Malate", city: "Manila" },
  { pattern: /\b(intramuros)\b/i, name: "Intramuros", city: "Manila" },
  { pattern: /\b(sampaloc)\b/i, name: "Sampaloc", city: "Manila" },
  { pattern: /\b(tondo)\b/i, name: "Tondo", city: "Manila" },
  { pattern: /\b(sta\.?\s*cruz|santa\s+cruz)\b/i, name: "Santa Cruz", city: "Manila" },
  { pattern: /\b(paco)\b/i, name: "Paco", city: "Manila" },
  { pattern: /\b(quiapo)\b/i, name: "Quiapo", city: "Manila" },
  { pattern: /\b(diliman)\b/i, name: "Diliman", city: "Quezon City" },
  { pattern: /\b(cubao)\b/i, name: "Cubao", city: "Quezon City" },
  { pattern: /\b(commonwealth)\b/i, name: "Commonwealth", city: "Quezon City" },
  { pattern: /\b(novaliches)\b/i, name: "Novaliches", city: "Quezon City" },
  { pattern: /\b(eastwood|bagumbayan)\b/i, name: "Bagumbayan / Eastwood", city: "Quezon City" },
  { pattern: /\b(tomas\s+morato|kamuning|sacred\s+heart)\b/i, name: "Kamuning", city: "Quezon City" },
  { pattern: /\b(greenhills)\b/i, name: "Greenhills", city: "San Juan" },
  { pattern: /\b(wack-?\s?wack)\b/i, name: "Wack-Wack", city: "Mandaluyong" },
  { pattern: /\b(highway\s+hills|barangka)\b/i, name: "Barangka / Highway Hills", city: "Mandaluyong" },
  { pattern: /\b(alabang)\b/i, name: "Alabang", city: "Muntinlupa" },
  { pattern: /\b(bf\s+homes)\b/i, name: "BF Homes", city: "Parañaque" },
  { pattern: /\b(baclaran)\b/i, name: "Baclaran", city: "Parañaque" },
  { pattern: /\b(mall\s+of\s+asia|moa|barangay\s+76)\b/i, name: "Barangay 76 (MOA)", city: "Pasay" },
  { pattern: /\b(marikina\s+heights)\b/i, name: "Marikina Heights", city: "Marikina" },
  { pattern: /\b(san\s+roque)\b/i, name: "San Roque", city: "Marikina" },
  { pattern: /\b(bagong\s+silang)\b/i, name: "Bagong Silang", city: "Caloocan" },
  { pattern: /\b(grace\s+park|monumento)\b/i, name: "Grace Park / Monumento", city: "Caloocan" },
];

const KNOWN_NCR_CITIES = [
  "Quezon City",
  "Caloocan",
  "Las Piñas",
  "Makati",
  "Malabon",
  "Mandaluyong",
  "Manila",
  "Marikina",
  "Muntinlupa",
  "Navotas",
  "Parañaque",
  "Pasay",
  "Pasig",
  "Pateros",
  "San Juan",
  "Taguig",
  "Valenzuela",
];

function slugifyAreaPart(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "area";
}

function titleCaseClean(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

function inferCityFromText(address: string, explicitCity?: string | null): string {
  const cleanedExplicit = String(explicitCity || "").trim();
  if (cleanedExplicit) {
    const lower = cleanedExplicit.toLowerCase();
    const matched = KNOWN_NCR_CITIES.find((c) => lower.includes(c.toLowerCase().replace("ñ", "n")) || lower.includes(c.toLowerCase()));
    return matched || titleCaseClean(cleanedExplicit.replace(/\s+city$/i, ""));
  }
  const stripped = address.toLowerCase().replace(/\bmetro\s+manila\b/g, " ");
  const matchedOther = KNOWN_NCR_CITIES.filter((c) => c !== "Manila").find((c) =>
    stripped.includes(c.toLowerCase()) || stripped.includes(c.toLowerCase().replace("ñ", "n"))
  );
  if (matchedOther) return matchedOther;
  if (/\bmanila\b/.test(stripped)) return "Manila";
  return "Metro Manila";
}

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const r = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return r * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

export function normalizeMotorcycleConfig(raw: unknown): MotorcycleOperationsConfig {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const clampNum = (value: unknown, fallback: number, min: number, max: number) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };

  let tiers: MotorcycleIncentiveTier[] = DEFAULT_MOTORCYCLE_CONFIG.incentiveTiers.map((t) => ({ ...t }));
  if (Array.isArray(src.incentiveTiers) && src.incentiveTiers.length > 0) {
    const parsedTiers = src.incentiveTiers
      .map((item, idx): MotorcycleIncentiveTier | null => {
        if (!item || typeof item !== "object" || Array.isArray(item)) return null;
        const row = item as Record<string, unknown>;
        const minParcels = Math.max(1, Math.round(Number(row.minParcels)));
        const maxParcelsRaw = row.maxParcels === null || row.maxParcels === "" || row.maxParcels === undefined ? null : Math.round(Number(row.maxParcels));
        const ratePerParcel = Number(row.ratePerParcel);
        const tierBonus = Number(row.tierBonus ?? 0);
        if (!Number.isFinite(minParcels) || !Number.isFinite(ratePerParcel) || ratePerParcel < 0 || !Number.isFinite(tierBonus) || tierBonus < 0) {
          return null;
        }
        if (maxParcelsRaw !== null && (!Number.isFinite(maxParcelsRaw) || maxParcelsRaw < minParcels)) {
          return null;
        }
        return {
          id: String(row.id || `tier-${idx + 1}`).trim() || `tier-${idx + 1}`,
          label: String(row.label || `Tier ${idx + 1}`).trim() || `Tier ${idx + 1}`,
          minParcels,
          maxParcels: maxParcelsRaw,
          ratePerParcel: Number(ratePerParcel.toFixed(2)),
          tierBonus: Number(tierBonus.toFixed(2)),
        };
      })
      .filter((t): t is MotorcycleIncentiveTier => t !== null)
      .sort((a, b) => a.minParcels - b.minParcels);
    if (parsedTiers.length > 0) tiers = parsedTiers;
  }

  return {
    maxAreasPerDriverPerDay: Math.round(clampNum(src.maxAreasPerDriverPerDay, DEFAULT_MOTORCYCLE_CONFIG.maxAreasPerDriverPerDay, 1, 2)),
    maxAreaRadiusKm: Number(clampNum(src.maxAreaRadiusKm, DEFAULT_MOTORCYCLE_CONFIG.maxAreaRadiusKm, 0.5, 15).toFixed(2)),
    maxBatchWeightKg: Number(clampNum(src.maxBatchWeightKg, DEFAULT_MOTORCYCLE_CONFIG.maxBatchWeightKg, 5, 80).toFixed(1)),
    maxPackageDimensionCm: Number(clampNum(src.maxPackageDimensionCm, DEFAULT_MOTORCYCLE_CONFIG.maxPackageDimensionCm, 15, 100).toFixed(1)),
    maxWorkingHoursPerDay: Number(clampNum(src.maxWorkingHoursPerDay, DEFAULT_MOTORCYCLE_CONFIG.maxWorkingHoursPerDay, 2, 12).toFixed(1)),
    estimatedMinutesPerStop: Math.round(clampNum(src.estimatedMinutesPerStop, DEFAULT_MOTORCYCLE_CONFIG.estimatedMinutesPerStop, 1, 30)),
    hubReplenishmentMinutes: Math.round(clampNum(src.hubReplenishmentMinutes, DEFAULT_MOTORCYCLE_CONFIG.hubReplenishmentMinutes, 5, 90)),
    allowMultiBatchReplenishment: typeof src.allowMultiBatchReplenishment === "boolean"
      ? src.allowMultiBatchReplenishment
      : DEFAULT_MOTORCYCLE_CONFIG.allowMultiBatchReplenishment,
    requireProofOfDelivery: typeof src.requireProofOfDelivery === "boolean"
      ? src.requireProofOfDelivery
      : DEFAULT_MOTORCYCLE_CONFIG.requireProofOfDelivery,
    currency: "PHP",
    baseDailyCompensation: Number(clampNum(src.baseDailyCompensation, DEFAULT_MOTORCYCLE_CONFIG.baseDailyCompensation, 0, 50000).toFixed(2)),
    incentiveStartsAfterParcels: Math.round(clampNum(src.incentiveStartsAfterParcels, DEFAULT_MOTORCYCLE_CONFIG.incentiveStartsAfterParcels, 0, 200)),
    onTimeBonusPct: Number(clampNum(src.onTimeBonusPct, DEFAULT_MOTORCYCLE_CONFIG.onTimeBonusPct, 0, 100).toFixed(1)),
    onTimeThresholdPct: Number(clampNum(src.onTimeThresholdPct, DEFAULT_MOTORCYCLE_CONFIG.onTimeThresholdPct, 50, 100).toFixed(1)),
    incentiveTiers: tiers,
  };
}

export function validateMotorcycleConfig(
  raw: unknown
): { valid: true; config: MotorcycleOperationsConfig } | { valid: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, error: "Motorcycle policy configuration must be a JSON object." };
  }
  const src = raw as Record<string, unknown>;
  const maxAreas = Number(src.maxAreasPerDriverPerDay ?? DEFAULT_MOTORCYCLE_CONFIG.maxAreasPerDriverPerDay);
  if (!Number.isInteger(maxAreas) || maxAreas < 1 || maxAreas > 2) {
    return { valid: false, error: "Max areas/barangays per driver per day must be 1 or 2." };
  }
  const maxRadius = Number(src.maxAreaRadiusKm ?? DEFAULT_MOTORCYCLE_CONFIG.maxAreaRadiusKm);
  if (!Number.isFinite(maxRadius) || maxRadius < 0.5 || maxRadius > 15) {
    return { valid: false, error: "Max nearby area radius must be between 0.5 and 15 km." };
  }
  const maxWeight = Number(src.maxBatchWeightKg ?? DEFAULT_MOTORCYCLE_CONFIG.maxBatchWeightKg);
  if (!Number.isFinite(maxWeight) || maxWeight < 5 || maxWeight > 80) {
    return { valid: false, error: "Max motorcycle batch weight must be between 5 and 80 kg." };
  }
  const maxDim = Number(src.maxPackageDimensionCm ?? DEFAULT_MOTORCYCLE_CONFIG.maxPackageDimensionCm);
  if (!Number.isFinite(maxDim) || maxDim < 15 || maxDim > 100) {
    return { valid: false, error: "Max package dimension must be between 15 and 100 cm." };
  }
  const maxHours = Number(src.maxWorkingHoursPerDay ?? DEFAULT_MOTORCYCLE_CONFIG.maxWorkingHoursPerDay);
  if (!Number.isFinite(maxHours) || maxHours < 2 || maxHours > 12) {
    return { valid: false, error: "Max working hours per day must be between 2 and 12 hours." };
  }
  const basePay = Number(src.baseDailyCompensation ?? DEFAULT_MOTORCYCLE_CONFIG.baseDailyCompensation);
  if (!Number.isFinite(basePay) || basePay < 0 || basePay > 50000) {
    return { valid: false, error: "Base daily compensation must be between 0 and 50,000 PHP." };
  }
  if (src.incentiveTiers !== undefined) {
    if (!Array.isArray(src.incentiveTiers) || src.incentiveTiers.length === 0) {
      return { valid: false, error: "At least one incentive tier is required." };
    }
    const sorted = [...src.incentiveTiers]
      .map((t) => {
        if (!t || typeof t !== "object") return null;
        const row = t as Record<string, unknown>;
        return {
          minParcels: Number(row.minParcels),
          maxParcels: row.maxParcels === null || row.maxParcels === "" || row.maxParcels === undefined ? null : Number(row.maxParcels),
          ratePerParcel: Number(row.ratePerParcel),
          tierBonus: Number(row.tierBonus ?? 0),
        };
      })
      .sort((a, b) => (a?.minParcels ?? 0) - (b?.minParcels ?? 0));
    for (let i = 0; i < sorted.length; i += 1) {
      const tier = sorted[i];
      if (!tier || !Number.isInteger(tier.minParcels) || tier.minParcels < 1) {
        return { valid: false, error: `Incentive tier ${i + 1} must have a valid minimum parcel count (>= 1).` };
      }
      if (tier.maxParcels !== null && (!Number.isInteger(tier.maxParcels) || tier.maxParcels < tier.minParcels)) {
        return { valid: false, error: `Incentive tier ${i + 1} max parcels must be greater than or equal to min parcels.` };
      }
      if (!Number.isFinite(tier.ratePerParcel) || tier.ratePerParcel < 0) {
        return { valid: false, error: `Incentive tier ${i + 1} rate per parcel must be non-negative.` };
      }
      if (!Number.isFinite(tier.tierBonus) || tier.tierBonus < 0) {
        return { valid: false, error: `Incentive tier ${i + 1} bonus must be non-negative.` };
      }
      if (i > 0) {
        const prev = sorted[i - 1]!;
        if (prev.maxParcels === null || tier.minParcels <= prev.maxParcels) {
          return { valid: false, error: "Incentive tier parcel ranges must not overlap." };
        }
      }
    }
  }

  return { valid: true, config: normalizeMotorcycleConfig(src) };
}

export function extractBarangayArea(
  address: string,
  city?: string | null,
  _lat?: number | null,
  _lng?: number | null
): BarangayAreaInfo {
  const text = String(address || "").trim();
  const inferredCity = inferCityFromText(text, city);

  // 1. Explicit "Brgy. X" or "Barangay X" extraction
  const explicitMatch = text.match(/\b(?:brgy\.?|barangay)\s+([a-z0-9][a-z0-9\s\-./]{1,36}?)(?=,|\s+(?:city|metro\s+manila|ncr|manila|quezon|makati|pasig|taguig|pasay|paranaque|parañaque|caloocan|mandaluyong|marikina|muntinlupa|valenzuela|las\s+pinas|las\s+piñas|malabon|navotas|san\s+juan|pateros|philippines|\d{4})\b|$)/i);
  if (explicitMatch && explicitMatch[1]) {
    const rawBrgy = explicitMatch[1].replace(/[.\s]+$/, "").trim();
    if (rawBrgy.length >= 2) {
      const barangay = /^barangay\b/i.test(rawBrgy) ? titleCaseClean(rawBrgy) : `Brgy. ${titleCaseClean(rawBrgy)}`;
      return {
        barangay,
        city: inferredCity,
        areaKey: `${slugifyAreaPart(inferredCity)}:${slugifyAreaPart(rawBrgy)}`,
        label: `${barangay}, ${inferredCity}`,
      };
    }
  }

  // 2. Known Metro Manila district / barangay names
  for (const entry of KNOWN_NCR_AREAS) {
    if (entry.pattern.test(text)) {
      const areaCity = entry.city || inferredCity;
      return {
        barangay: entry.name,
        city: areaCity,
        areaKey: `${slugifyAreaPart(areaCity)}:${slugifyAreaPart(entry.name)}`,
        label: `${entry.name}, ${areaCity}`,
      };
    }
  }

  // 3. Fallback to normalized city/district
  const fallbackName = inferredCity !== "Metro Manila" ? `${inferredCity} Area` : "Metro Manila General";
  return {
    barangay: fallbackName,
    city: inferredCity,
    areaKey: `${slugifyAreaPart(inferredCity)}:general`,
    label: inferredCity,
  };
}

function parseMaxDimensionCm(parcel: MotorcycleParcelInput): number | null {
  const nums: number[] = [];
  for (const value of [parcel.length_cm, parcel.width_cm, parcel.height_cm]) {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) nums.push(n);
  }
  const dimText = String(parcel.dimensions_cm ?? parcel.dimensions ?? "").trim();
  if (dimText) {
    const matches = dimText.match(/\d+(?:\.\d+)?/g);
    if (matches) {
      for (const m of matches) {
        const n = Number(m);
        if (Number.isFinite(n) && n > 0) nums.push(n);
      }
    }
  }
  return nums.length > 0 ? Math.max(...nums) : null;
}

export function checkMotorcycleParcelSafety(
  parcel: MotorcycleParcelInput,
  config: MotorcycleOperationsConfig
): ParcelSafetyResult {
  const reasons: string[] = [];
  const rawWeight = Number(parcel.weight_kg ?? parcel.weightKg ?? 0);
  const weightKg = Number.isFinite(rawWeight) && rawWeight > 0 ? Number(rawWeight.toFixed(2)) : 0;
  const maxDimensionCm = parseMaxDimensionCm(parcel);

  if (weightKg > config.maxBatchWeightKg) {
    reasons.push(`Weight ${weightKg} kg exceeds motorcycle limit (${config.maxBatchWeightKg} kg). Assign to Van/Truck.`);
  }
  if (maxDimensionCm !== null && maxDimensionCm > config.maxPackageDimensionCm) {
    reasons.push(`Dimension ${maxDimensionCm} cm exceeds motorcycle limit (${config.maxPackageDimensionCm} cm). Assign to Van/Truck.`);
  }

  return {
    eligible: reasons.length === 0,
    reasons,
    weightKg,
    maxDimensionCm,
  };
}

function getParcelAddress(parcel: MotorcycleParcelInput): string {
  return String(
    parcel.destination_address ||
    parcel.dropoff_address ||
    parcel.address ||
    parcel.destination ||
    ""
  ).trim();
}

function getParcelCoords(parcel: MotorcycleParcelInput): { lat: number; lng: number } | null {
  const lat = Number(parcel.dest_lat ?? parcel.lat);
  const lng = Number(parcel.dest_lng ?? parcel.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  return { lat, lng };
}

export function clusterParcelsByBarangay(
  parcels: MotorcycleParcelInput[],
  config: MotorcycleOperationsConfig
): {
  clusters: BarangayCluster[];
  oversizedParcels: Array<{ parcel: MotorcycleParcelInput; reasons: string[]; weightKg: number; maxDimensionCm: number | null }>;
} {
  const byArea = new Map<string, { area: BarangayAreaInfo; parcels: MotorcycleParcelInput[]; lats: number[]; lngs: number[]; weightKg: number }>();
  const oversizedParcels: Array<{ parcel: MotorcycleParcelInput; reasons: string[]; weightKg: number; maxDimensionCm: number | null }> = [];

  for (const parcel of parcels) {
    const safety = checkMotorcycleParcelSafety(parcel, config);
    if (!safety.eligible) {
      oversizedParcels.push({
        parcel,
        reasons: safety.reasons,
        weightKg: safety.weightKg,
        maxDimensionCm: safety.maxDimensionCm,
      });
      continue;
    }

    const address = getParcelAddress(parcel);
    const coords = getParcelCoords(parcel);
    const area = extractBarangayArea(address, parcel.city, coords?.lat ?? null, coords?.lng ?? null);
    let bucket = byArea.get(area.areaKey);
    if (!bucket) {
      bucket = { area, parcels: [], lats: [], lngs: [], weightKg: 0 };
      byArea.set(area.areaKey, bucket);
    }
    bucket.parcels.push(parcel);
    bucket.weightKg += safety.weightKg;
    if (coords) {
      bucket.lats.push(coords.lat);
      bucket.lngs.push(coords.lng);
    }
  }

  const clusters: BarangayCluster[] = Array.from(byArea.values())
    .map((bucket) => {
      const lat = bucket.lats.length ? bucket.lats.reduce((a, b) => a + b, 0) / bucket.lats.length : null;
      const lng = bucket.lngs.length ? bucket.lngs.reduce((a, b) => a + b, 0) / bucket.lngs.length : null;
      const totalWeightKg = Number(bucket.weightKg.toFixed(2));
      const parcelCount = bucket.parcels.length;

      // Estimate average spread for density (higher = tighter cluster = faster motorcycle deliveries)
      let avgSpreadKm = 1.0;
      if (lat !== null && lng !== null && bucket.lats.length > 1) {
        const dists = bucket.lats.map((pLat, idx) => haversineKm({ lat, lng }, { lat: pLat, lng: bucket.lngs[idx] }));
        avgSpreadKm = Math.max(0.25, dists.reduce((a, b) => a + b, 0) / dists.length);
      }
      const densityScore = Number((parcelCount / avgSpreadKm).toFixed(2));
      const estimatedMinutesSingleBatch = parcelCount * config.estimatedMinutesPerStop + 25;

      return {
        areaKey: bucket.area.areaKey,
        barangay: bucket.area.barangay,
        city: bucket.area.city,
        label: bucket.area.label,
        lat: lat !== null ? Number(lat.toFixed(6)) : null,
        lng: lng !== null ? Number(lng.toFixed(6)) : null,
        parcelCount,
        totalWeightKg,
        parcelIds: bucket.parcels.map((p) => String(p.id)),
        densityScore,
        estimatedMinutesSingleBatch,
        parcels: bucket.parcels,
      };
    })
    .sort((a, b) => b.parcelCount - a.parcelCount || b.densityScore - a.densityScore);

  return { clusters, oversizedParcels };
}

export function splitClusterParcelsIntoBatches(
  parcels: MotorcycleParcelInput[],
  maxBatchWeightKg: number,
  config: MotorcycleOperationsConfig,
  hubToClusterRoundTripMin = 30
): PlannedBatch[] {
  const effectiveCap = Math.max(1, Math.min(maxBatchWeightKg, config.maxBatchWeightKg));
  const safeParcels = parcels
    .filter((p) => checkMotorcycleParcelSafety(p, config).eligible)
    .map((parcel) => {
      const coords = getParcelCoords(parcel);
      const area = extractBarangayArea(getParcelAddress(parcel), parcel.city, coords?.lat ?? null, coords?.lng ?? null);
      const weight = Math.max(0, Number(parcel.weight_kg ?? parcel.weightKg ?? 0) || 0);
      return { parcel, area, weight };
    })
    // Group parcels from the same barangay together before bin-packing by weight
    .sort((a, b) => a.area.areaKey.localeCompare(b.area.areaKey) || b.weight - a.weight);

  const batches: PlannedBatch[] = [];
  let current: typeof safeParcels = [];
  let currentWeight = 0;

  const flush = () => {
    if (!current.length) return;
    const areaKeys = Array.from(new Set(current.map((item) => item.area.areaKey)));
    const areaLabels = Array.from(new Set(current.map((item) => item.area.label)));
    const batchNumber = batches.length + 1;
    const replenishment = batchNumber > 1 ? config.hubReplenishmentMinutes : 0;
    const estimatedMinutes = Math.round(
      hubToClusterRoundTripMin + current.length * config.estimatedMinutesPerStop + replenishment
    );
    batches.push({
      batchNumber,
      areaKeys,
      areaLabels,
      parcelIds: current.map((item) => String(item.parcel.id)),
      parcelCount: current.length,
      totalWeightKg: Number(currentWeight.toFixed(2)),
      estimatedMinutes,
      requiresHubReplenishment: batchNumber > 1,
    });
    current = [];
    currentWeight = 0;
  };

  for (const item of safeParcels) {
    if (current.length > 0 && currentWeight + item.weight > effectiveCap + 1e-6) {
      if (!config.allowMultiBatchReplenishment) break;
      flush();
    }
    current.push(item);
    currentWeight += item.weight;
  }
  flush();

  return batches;
}

function pairDistanceKm(
  a: BarangayCluster,
  b: BarangayCluster,
  indexA: number,
  indexB: number,
  matrix?: number[][] | null
): number | null {
  if (
    matrix &&
    Array.isArray(matrix[indexA]) &&
    typeof matrix[indexA][indexB] === "number" &&
    Number.isFinite(matrix[indexA][indexB])
  ) {
    return Number(matrix[indexA][indexB].toFixed(2));
  }
  if (a.lat !== null && a.lng !== null && b.lat !== null && b.lng !== null) {
    return Number(haversineKm({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng }).toFixed(2));
  }
  return a.city === b.city ? 1.5 : null;
}

function estimateRoundTripMin(cluster: BarangayCluster): number {
  if (cluster.lat === null || cluster.lng === null) return 30;
  const km = haversineKm(MOTORCYCLE_HUB_FALLBACK, { lat: cluster.lat, lng: cluster.lng });
  return Math.max(15, Math.round((km * 2 / 22) * 60)); // ~22 km/h average Metro Manila motorcycle speed
}

export function planMotorcycleAreaAssignments(params: {
  clusters: BarangayCluster[];
  drivers: MotorcycleDriverInput[];
  config: MotorcycleOperationsConfig;
  areaRoadDistanceKmMatrix?: number[][] | null;
}): {
  assignments: RecommendedAreaAssignment[];
  unassignedClusters: BarangayCluster[];
} {
  const { clusters, drivers, config, areaRoadDistanceKmMatrix } = params;
  if (!clusters.length || !drivers.length) {
    return { assignments: [], unassignedClusters: clusters };
  }

  const maxMinutes = config.maxWorkingHoursPerDay * 60;
  const assignedClusterIndices = new Set<number>();

  // Prepare driver buckets sorted by lightest current workload first for fairness
  const buckets = drivers.map((driver) => ({
    driver,
    capacityKg: Math.min(config.maxBatchWeightKg, Number(driver.capacityKg) > 0 ? Number(driver.capacityKg) : config.maxBatchWeightKg),
    selectedIndices: [] as number[],
    parcels: [] as MotorcycleParcelInput[],
    estimatedMinutes: Math.max(0, Number(driver.currentAssignedMinutes ?? 0)),
    roadDistBetweenKm: null as number | null,
  }));

  // Seed each cluster (heaviest/densest first) into the fairest eligible driver
  for (let idx = 0; idx < clusters.length; idx += 1) {
    if (assignedClusterIndices.has(idx)) continue;
    const primary = clusters[idx];
    // Pick least-loaded driver who still has 0 areas assigned
    const openDrivers = buckets
      .filter((b) => b.selectedIndices.length === 0)
      .sort((a, b) => a.estimatedMinutes - b.estimatedMinutes);
    const chosen = openDrivers[0];
    if (!chosen) break;

    chosen.selectedIndices.push(idx);
    chosen.parcels.push(...primary.parcels);
    assignedClusterIndices.add(idx);

    const batches = splitClusterParcelsIntoBatches(chosen.parcels, chosen.capacityKg, config, estimateRoundTripMin(primary));
    chosen.estimatedMinutes = Math.max(0, Number(chosen.driver.currentAssignedMinutes ?? 0)) +
      batches.reduce((s, b) => s + b.estimatedMinutes, 0);

    // Optionally pair a second nearby barangay within maxAreaRadiusKm and working-hour budget
    if (config.maxAreasPerDriverPerDay >= 2) {
      let bestPairIdx = -1;
      let bestPairDist = Number.POSITIVE_INFINITY;
      for (let j = 0; j < clusters.length; j += 1) {
        if (assignedClusterIndices.has(j)) continue;
        const candidate = clusters[j];
        const dist = pairDistanceKm(primary, candidate, idx, j, areaRoadDistanceKmMatrix);
        if (dist === null || dist > config.maxAreaRadiusKm) continue;

        const testParcels = [...chosen.parcels, ...candidate.parcels];
        const testBatches = splitClusterParcelsIntoBatches(testParcels, chosen.capacityKg, config, estimateRoundTripMin(primary));
        const testMinutes = Math.max(0, Number(chosen.driver.currentAssignedMinutes ?? 0)) +
          testBatches.reduce((s, b) => s + b.estimatedMinutes, 0);
        if (testMinutes <= maxMinutes && dist < bestPairDist) {
          bestPairDist = dist;
          bestPairIdx = j;
        }
      }
      if (bestPairIdx !== -1) {
        chosen.selectedIndices.push(bestPairIdx);
        chosen.parcels.push(...clusters[bestPairIdx].parcels);
        chosen.roadDistBetweenKm = Number(bestPairDist.toFixed(2));
        assignedClusterIndices.add(bestPairIdx);
        const finalBatches = splitClusterParcelsIntoBatches(chosen.parcels, chosen.capacityKg, config, estimateRoundTripMin(primary));
        chosen.estimatedMinutes = Math.max(0, Number(chosen.driver.currentAssignedMinutes ?? 0)) +
          finalBatches.reduce((s, b) => s + b.estimatedMinutes, 0);
      }
    }
  }

  const assignments: RecommendedAreaAssignment[] = buckets
    .filter((b) => b.selectedIndices.length > 0)
    .map((b) => {
      const assignedClusters = b.selectedIndices.map((i) => clusters[i]);
      const plannedBatches = splitClusterParcelsIntoBatches(
        b.parcels,
        b.capacityKg,
        config,
        estimateRoundTripMin(assignedClusters[0])
      );
      const totalAssignedParcels = plannedBatches.reduce((s, batch) => s + batch.parcelCount, 0);
      const totalAssignedWeightKg = Number(plannedBatches.reduce((s, batch) => s + batch.totalWeightKg, 0).toFixed(2));
      const estimatedWorkMinutes = plannedBatches.reduce((s, batch) => s + batch.estimatedMinutes, 0);

      return {
        driverId: b.driver.id,
        driverName: b.driver.fullName,
        vehicleId: b.driver.vehicleId,
        vehiclePlate: b.driver.vehiclePlate,
        capacityKg: b.capacityKg,
        assignedAreas: assignedClusters.map((c) => ({
          areaKey: c.areaKey,
          barangay: c.barangay,
          city: c.city,
          label: c.label,
          lat: c.lat,
          lng: c.lng,
          parcelCount: c.parcelCount,
          totalWeightKg: c.totalWeightKg,
        })),
        plannedBatches,
        totalAssignedParcels,
        totalAssignedWeightKg,
        estimatedWorkMinutes,
        roadDistanceBetweenAreasKm: b.roadDistBetweenKm,
        withinMaxHours: estimatedWorkMinutes <= maxMinutes,
        notes: null,
      };
    });

  const unassignedClusters = clusters.filter((_, idx) => !assignedClusterIndices.has(idx));
  return { assignments, unassignedClusters };
}

export function validateManualAreaAssignment(params: {
  selectedClusters: BarangayCluster[];
  driverCapacityKg: number | null;
  config: MotorcycleOperationsConfig;
  roadDistanceKmBetweenAreas?: number | null;
}): {
  valid: boolean;
  error?: string;
  plannedBatches: PlannedBatch[];
  estimatedWorkMinutes: number;
  totalAssignedParcels: number;
  totalAssignedWeightKg: number;
} {
  const { selectedClusters, driverCapacityKg, config, roadDistanceKmBetweenAreas } = params;
  if (selectedClusters.length === 0) {
    return {
      valid: false,
      error: "Select at least 1 barangay/area to assign.",
      plannedBatches: [],
      estimatedWorkMinutes: 0,
      totalAssignedParcels: 0,
      totalAssignedWeightKg: 0,
    };
  }
  if (selectedClusters.length > config.maxAreasPerDriverPerDay) {
    return {
      valid: false,
      error: `Motorcycle drivers may be assigned at most ${config.maxAreasPerDriverPerDay} nearby area(s)/barangay(s) per day.`,
      plannedBatches: [],
      estimatedWorkMinutes: 0,
      totalAssignedParcels: 0,
      totalAssignedWeightKg: 0,
    };
  }
  if (selectedClusters.length === 2) {
    const dist = roadDistanceKmBetweenAreas ?? pairDistanceKm(selectedClusters[0], selectedClusters[1], 0, 1, null);
    if (dist !== null && dist > config.maxAreaRadiusKm) {
      return {
        valid: false,
        error: `Selected barangays are ${dist.toFixed(2)} km apart, exceeding the ${config.maxAreaRadiusKm} km nearby-area limit.`,
        plannedBatches: [],
        estimatedWorkMinutes: 0,
        totalAssignedParcels: 0,
        totalAssignedWeightKg: 0,
      };
    }
  }

  const effectiveCap = Math.min(
    config.maxBatchWeightKg,
    driverCapacityKg && driverCapacityKg > 0 ? driverCapacityKg : config.maxBatchWeightKg
  );
  const allParcels = selectedClusters.flatMap((c) => c.parcels);
  const plannedBatches = splitClusterParcelsIntoBatches(
    allParcels,
    effectiveCap,
    config,
    estimateRoundTripMin(selectedClusters[0])
  );
  const totalAssignedParcels = plannedBatches.reduce((s, b) => s + b.parcelCount, 0);
  const totalAssignedWeightKg = Number(plannedBatches.reduce((s, b) => s + b.totalWeightKg, 0).toFixed(2));
  const estimatedWorkMinutes = plannedBatches.reduce((s, b) => s + b.estimatedMinutes, 0);
  const maxMinutes = config.maxWorkingHoursPerDay * 60;

  if (estimatedWorkMinutes > maxMinutes) {
    return {
      valid: false,
      error: `Estimated work time (${Math.round(estimatedWorkMinutes)} min) exceeds daily shift limit (${maxMinutes} min). Assign one area or add another rider.`,
      plannedBatches,
      estimatedWorkMinutes,
      totalAssignedParcels,
      totalAssignedWeightKg,
    };
  }

  return {
    valid: true,
    plannedBatches,
    estimatedWorkMinutes,
    totalAssignedParcels,
    totalAssignedWeightKg,
  };
}

function classifyOutcome(statusRaw: string | null | undefined): "completed" | "cancelled" | "failed" | "returned" | "active" {
  const s = String(statusRaw || "").toLowerCase().trim();
  if (/cancel/.test(s)) return "cancelled";
  if (/return|returning|rto/.test(s)) return "returned";
  if (/fail|reject|missing|undeliver/.test(s)) return "failed";
  if (/^(delivered|completed|done|pod_verified)$/.test(s) || s.includes("delivered") || s.includes("completed")) return "completed";
  return "active";
}

export function calculateMotorcycleDriverIncentive(params: {
  trips: Array<Record<string, unknown>>;
  parcels: Array<Record<string, unknown>>;
  tripStops?: Array<Record<string, unknown>>;
  proofsOfDelivery?: Array<Record<string, unknown>>;
  routePlans?: Array<Record<string, unknown>>;
  config: MotorcycleOperationsConfig;
}): DriverIncentiveBreakdown {
  const { trips, parcels, tripStops = [], proofsOfDelivery = [], routePlans = [], config } = params;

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

  const tripById = new Map<string, Record<string, unknown>>();
  let completedBatches = 0;
  let totalDistanceKm = 0;
  let distanceSavedKm = 0;
  let onTimeCompleted = 0;
  let timedCompleted = 0;

  const routePlanById = new Map<string, Record<string, unknown>>();
  for (const rp of routePlans) {
    routePlanById.set(String(rp.id ?? ""), rp);
  }

  for (const trip of trips) {
    const id = String(trip.id ?? "");
    tripById.set(id, trip);
    const outcome = classifyOutcome(String(trip.status ?? ""));
    const dist = Number(trip.actual_distance_km ?? trip.distance_km ?? 0);
    if (Number.isFinite(dist) && dist > 0) totalDistanceKm += dist;

    const rp = routePlanById.get(String(trip.route_plan_id ?? ""));
    const saved = Number(rp?.distance_saved_km ?? 0);
    if (Number.isFinite(saved) && saved > 0) distanceSavedKm += saved;

    if (outcome === "completed" && (!config.requireProofOfDelivery || verifiedTripIds.has(id))) {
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

  // Track verified parcel IDs from completed stops when trip_stops exist
  const stopCompletedParcelIds = new Set<string>();
  const stopExcludedParcelOutcome = new Map<string, "cancelled" | "failed" | "returned">();
  for (const stop of tripStops) {
    const stopOutcome = classifyOutcome(String(stop.status ?? ""));
    const ids = Array.isArray(stop.parcel_ids) ? stop.parcel_ids.map((x) => String(x)) : [];
    for (const pid of ids) {
      if (stopOutcome === "completed") stopCompletedParcelIds.add(pid);
      else if (stopOutcome === "cancelled" || stopOutcome === "failed" || stopOutcome === "returned") {
        stopExcludedParcelOutcome.set(pid, stopOutcome);
      }
    }
  }

  let verifiedCompletedParcels = 0;
  let remainingParcels = 0;
  const excluded: IncentiveExcludedBreakdown = {
    cancelled: 0,
    failed: 0,
    returned: 0,
    unverified: 0,
    total: 0,
  };

  for (const parcel of parcels) {
    const pid = String(parcel.id ?? "");
    const tripId = String(parcel.trip_id ?? "");
    const trip = tripById.get(tripId);
    const parcelOutcome = classifyOutcome(String(parcel.status ?? ""));
    const tripOutcome = trip ? classifyOutcome(String(trip.status ?? "")) : null;
    const stopExcl = stopExcludedParcelOutcome.get(pid);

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
      const hasPod = tripId ? verifiedTripIds.has(tripId) : false;
      if (config.requireProofOfDelivery && !hasPod) {
        excluded.unverified += 1;
        excluded.total += 1;
      } else {
        verifiedCompletedParcels += 1;
      }
    } else {
      remainingParcels += 1;
    }
  }

  const eligibleIncentiveParcels = Math.max(0, verifiedCompletedParcels - config.incentiveStartsAfterParcels);
  const sortedTiers = [...config.incentiveTiers].sort((a, b) => a.minParcels - b.minParcels);
  const activeTier = sortedTiers.find(
    (tier) =>
      verifiedCompletedParcels >= tier.minParcels &&
      (tier.maxParcels === null || verifiedCompletedParcels <= tier.maxParcels)
  ) ?? null;

  const perParcelRate = activeTier ? activeTier.ratePerParcel : 0;
  const perParcelIncentiveAmount = Number((eligibleIncentiveParcels * perParcelRate).toFixed(2));
  const tierBonusAmount = activeTier ? Number(activeTier.tierBonus.toFixed(2)) : 0;

  const onTimeRatePct = timedCompleted > 0 ? Number(((onTimeCompleted / timedCompleted) * 100).toFixed(1)) : null;
  const qualifiesOnTimeBonus =
    onTimeRatePct !== null &&
    verifiedCompletedParcels > 0 &&
    onTimeRatePct >= config.onTimeThresholdPct &&
    config.onTimeBonusPct > 0;
  const onTimeBonusAmount = qualifiesOnTimeBonus
    ? Number((((perParcelIncentiveAmount + tierBonusAmount) * config.onTimeBonusPct) / 100).toFixed(2))
    : 0;

  const totalAdditionalIncentives = Number((perParcelIncentiveAmount + tierBonusAmount + onTimeBonusAmount).toFixed(2));
  const totalEstimatedPayout = Number((config.baseDailyCompensation + totalAdditionalIncentives).toFixed(2));

  const nextTierObj = sortedTiers.find((t) => t.minParcels > verifiedCompletedParcels) ?? null;
  const nextTier = nextTierObj
    ? {
        label: nextTierObj.label,
        minParcels: nextTierObj.minParcels,
        parcelsNeeded: nextTierObj.minParcels - verifiedCompletedParcels,
        ratePerParcel: nextTierObj.ratePerParcel,
        tierBonus: nextTierObj.tierBonus,
      }
    : null;

  return {
    currency: config.currency,
    totalAssignedParcels: parcels.length,
    verifiedCompletedParcels,
    remainingParcels,
    excludedParcels: excluded,
    completedBatches,
    onTimeRatePct,
    baseCompensation: config.baseDailyCompensation,
    eligibleIncentiveParcels,
    activeTier,
    perParcelRate,
    perParcelIncentiveAmount,
    tierBonusAmount,
    onTimeBonusAmount,
    totalAdditionalIncentives,
    totalEstimatedPayout,
    nextTier,
    routeEfficiency: {
      totalDistanceKm: Number(totalDistanceKm.toFixed(2)),
      distanceSavedKm: Number(distanceSavedKm.toFixed(2)),
      kmPerCompletedParcel:
        verifiedCompletedParcels > 0 ? Number((totalDistanceKm / verifiedCompletedParcels).toFixed(2)) : null,
    },
    policyNote: config.requireProofOfDelivery
      ? "Only completed deliveries with verified Proof of Delivery (POD) qualify for incentives. Cancelled, failed, rejected, returned, and unverified parcels are excluded. Paid via company payroll."
      : "Completed deliveries qualify for incentives. Cancelled, failed, rejected, and returned parcels are excluded. Paid via company payroll.",
  };
}
