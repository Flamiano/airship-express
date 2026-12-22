/**
 * Pure matching, zone eligibility, and fair-distribution engine for
 * Automatic Parcel Assignment to motorcycle drivers.
 *
 * Rules:
 * - Each motorcycle driver has 1–2 predefined nearby designated barangays/zones
 *   permanently linked to their registered designated motorcycle.
 * - Incoming ready parcels are matched strictly against designated zones using
 *   exact barangay match, normalized barangay name, or proximity within radius.
 * - Parcels are prioritized (Urgent > High > Normal > Low) and fairly distributed
 *   across eligible riders in the same area while respecting motorcycle safety
 *   limits, batch weight capacity, working hours, and active-trip conflicts.
 * - Unmatched, oversized, or blocked parcels stay in the Unassigned Queue for
 *   dispatcher review — never assigned to a random driver or outside their zone.
 */

import {
  checkMotorcycleParcelSafety,
  DEFAULT_MOTORCYCLE_CONFIG,
  extractBarangayArea,
  haversineKm,
  type MotorcycleOperationsConfig,
} from "./motorcycleOperations";
import {
  classifyMotorcycleWorkloadTier,
  DEFAULT_MOTORCYCLE_DAILY_TARGET,
  DEFAULT_MOTORCYCLE_SUGGESTED_LIMIT,
  DEFAULT_MOTORCYCLE_VERY_HIGH_MAX,
  type MotorcycleWorkloadTier,
} from "./transportationWorkflows";
import { isMetroManilaLocation, isWithinMetroManila, normalizeMetroManilaCity } from "./metroManilaGeo";

export type DriverDesignatedZone = {
  areaKey: string;
  barangay: string;
  city: string;
  label: string;
  lat: number | null;
  lng: number | null;
};

export type AutoParcelAssignmentLastRun = {
  ranAt: string;
  triggeredBy: string;
  actorName: string | null;
  assignedBatchCount: number;
  assignedParcelCount: number;
  unassignedCount: number;
  skippedAlreadyAssignedCount: number;
  solverEnginesUsed: string[];
  errors: string[];
};

export type AutoParcelAssignmentSettings = {
  enabled: boolean;
  maxDistanceKmFromZoneCentroid: number;
  respectPriorityOrder: boolean;
  autoSyncOnFreightImport: boolean;
  dailyParcelTarget: number;
  suggestedDailyParcelLimit: number;
  maxVeryHighDailyParcels: number;
  allowAutomaticReplenishment: boolean;
  driverDesignatedZones: Record<string, DriverDesignatedZone[]>;
  updatedAt: string | null;
  updatedBy: string | null;
  lastRun?: AutoParcelAssignmentLastRun | null;
};

export type DriverZoneCandidate = {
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
    vehicleCategory: string;
    capacityKg: number;
    fuelEfficiencyKmPerL: number | null;
    isAvailable: boolean;
  } | null;
  designatedZones: DriverDesignatedZone[];
  todayCompletedParcels: number;
  todayAssignedParcels: number;
  todayEstimatedMinutes: number;
};

export type AutoAssignableParcel = {
  id: string;
  trackingNumber: string;
  destinationAddress: string;
  city: string | null;
  lat: number | null;
  lng: number | null;
  weightKg: number;
  dimensions?: string | null;
  priority: string;
  status: string;
  createdAt: string | null;
  bookingId?: string | null;
  routePlanId?: string | null;
  tripId?: string | null;
  driverId?: string | null;
  driverName?: string | null;
  vehicleId?: string | null;
  recipientName?: string | null;
  recipientPhone?: string | null;
};

export type UnassignedReasonCode =
  | "already_assigned"
  | "ineligible_status"
  | "oversized_or_overweight"
  | "no_matching_driver_zone"
  | "drivers_busy_active_trip"
  | "capacity_or_hours_exhausted"
  | "missing_location"
  | "outside_metro_manila";

export type UnassignedParcelDecision = {
  parcelId: string;
  trackingNumber: string;
  areaKey: string;
  areaLabel: string;
  priority: string;
  reasonCode: UnassignedReasonCode;
  reason: string;
};

export type DriverAssignmentPlan = {
  workflowMode: "motorcycle_last_mile";
  driverId: string;
  driverName: string;
  vehicleId: string;
  vehiclePlate: string;
  vehicleType: string;
  designatedZones: DriverDesignatedZone[];
  matchedAreas: string[];
  parcels: AutoAssignableParcel[];
  totalWeightKg: number;
  estimatedMinutes: number;
  roadDistanceKmFromCentroidAvg: number;
  workloadTier: MotorcycleWorkloadTier;
  projectedDailyParcels: number;
  dailyParcelTarget: number;
  suggestedDailyParcelLimit: number;
};

export type AutoAssignmentPlanResult = {
  plans: DriverAssignmentPlan[];
  unassigned: UnassignedParcelDecision[];
  skippedAlreadyAssignedCount: number;
};

export type ZoneMatchResult =
  | {
      matched: true;
      matchType: "exact_barangay" | "barangay_name" | "zone_proximity";
      distanceKm: number;
      matchedZone: DriverDesignatedZone;
      scorePenalty: number;
    }
  | {
      matched: false;
      matchType: null;
      distanceKm: null;
      matchedZone: null;
      scorePenalty: number;
    };

export const DEFAULT_AUTO_PARCEL_ASSIGNMENT_SETTINGS: AutoParcelAssignmentSettings = {
  enabled: false,
  maxDistanceKmFromZoneCentroid: 3.5,
  respectPriorityOrder: true,
  autoSyncOnFreightImport: true,
  dailyParcelTarget: DEFAULT_MOTORCYCLE_DAILY_TARGET,
  suggestedDailyParcelLimit: DEFAULT_MOTORCYCLE_SUGGESTED_LIMIT,
  maxVeryHighDailyParcels: DEFAULT_MOTORCYCLE_VERY_HIGH_MAX,
  allowAutomaticReplenishment: true,
  driverDesignatedZones: {},
  updatedAt: null,
  updatedBy: null,
  lastRun: null,
};

export const PRIORITY_RANK: Record<string, number> = {
  urgent: 4,
  critical: 4,
  express: 3,
  high: 3,
  normal: 2,
  standard: 2,
  medium: 2,
  low: 1,
};

export const METRO_MANILA_BARANGAY_PRESETS: DriverDesignatedZone[] = [
  { areaKey: "manila:binondo", barangay: "Binondo", city: "Manila", label: "Binondo, Manila", lat: 14.5995, lng: 120.9745 },
  { areaKey: "manila:ermita", barangay: "Ermita", city: "Manila", label: "Ermita, Manila", lat: 14.5818, lng: 120.9834 },
  { areaKey: "manila:malate", barangay: "Malate", city: "Manila", label: "Malate, Manila", lat: 14.5689, lng: 120.9904 },
  { areaKey: "manila:intramuros", barangay: "Intramuros", city: "Manila", label: "Intramuros, Manila", lat: 14.5896, lng: 120.9747 },
  { areaKey: "manila:sampaloc", barangay: "Sampaloc", city: "Manila", label: "Sampaloc, Manila", lat: 14.6091, lng: 120.9949 },
  { areaKey: "manila:tondo", barangay: "Tondo", city: "Manila", label: "Tondo, Manila", lat: 14.6186, lng: 120.9682 },
  { areaKey: "manila:santa-cruz", barangay: "Santa Cruz", city: "Manila", label: "Santa Cruz, Manila", lat: 14.6122, lng: 120.9822 },
  { areaKey: "manila:quiapo", barangay: "Quiapo", city: "Manila", label: "Quiapo, Manila", lat: 14.5988, lng: 120.9839 },
  { areaKey: "manila:paco", barangay: "Paco", city: "Manila", label: "Paco, Manila", lat: 14.5784, lng: 120.9958 },
  { areaKey: "makati:bel-air", barangay: "Bel-Air", city: "Makati", label: "Bel-Air, Makati", lat: 14.5608, lng: 121.0282 },
  { areaKey: "makati:legazpi-village", barangay: "Legazpi Village", city: "Makati", label: "Legazpi Village, Makati", lat: 14.5535, lng: 121.0169 },
  { areaKey: "makati:salcedo-village", barangay: "Salcedo Village", city: "Makati", label: "Salcedo Village, Makati", lat: 14.5607, lng: 121.0231 },
  { areaKey: "makati:san-lorenzo", barangay: "San Lorenzo", city: "Makati", label: "San Lorenzo, Makati", lat: 14.5498, lng: 121.0209 },
  { areaKey: "makati:poblacion", barangay: "Poblacion", city: "Makati", label: "Poblacion, Makati", lat: 14.5651, lng: 121.0315 },
  { areaKey: "makati:magallanes", barangay: "Magallanes", city: "Makati", label: "Magallanes, Makati", lat: 14.5396, lng: 121.0176 },
  { areaKey: "taguig:bgc-fort-bonifacio", barangay: "BGC / Fort Bonifacio", city: "Taguig", label: "BGC / Fort Bonifacio, Taguig", lat: 14.5515, lng: 121.0499 },
  { areaKey: "pasig:kapitolyo", barangay: "Kapitolyo", city: "Pasig", label: "Kapitolyo, Pasig", lat: 14.5707, lng: 121.0615 },
  { areaKey: "pasig:ortigas-center", barangay: "Ortigas Center", city: "Pasig", label: "Ortigas Center, Pasig", lat: 14.5855, lng: 121.0614 },
  { areaKey: "pasig:bagong-ilog", barangay: "Bagong Ilog", city: "Pasig", label: "Bagong Ilog, Pasig", lat: 14.5646, lng: 121.0714 },
  { areaKey: "pasig:ugong", barangay: "Ugong", city: "Pasig", label: "Ugong, Pasig", lat: 14.5835, lng: 121.0762 },
  { areaKey: "mandaluyong:wack-wack", barangay: "Wack-Wack", city: "Mandaluyong", label: "Wack-Wack, Mandaluyong", lat: 14.5892, lng: 121.0537 },
  { areaKey: "mandaluyong:barangka-highway-hills", barangay: "Barangka / Highway Hills", city: "Mandaluyong", label: "Barangka / Highway Hills, Mandaluyong", lat: 14.5742, lng: 121.0472 },
  { areaKey: "san-juan:greenhills", barangay: "Greenhills", city: "San Juan", label: "Greenhills, San Juan", lat: 14.6022, lng: 121.0473 },
  { areaKey: "quezon-city:cubao", barangay: "Cubao", city: "Quezon City", label: "Cubao, Quezon City", lat: 14.6208, lng: 121.0532 },
  { areaKey: "quezon-city:diliman", barangay: "Diliman", city: "Quezon City", label: "Diliman, Quezon City", lat: 14.6512, lng: 121.0493 },
  { areaKey: "quezon-city:kamuning", barangay: "Kamuning", city: "Quezon City", label: "Kamuning, Quezon City", lat: 14.6326, lng: 121.0361 },
  { areaKey: "quezon-city:commonwealth", barangay: "Commonwealth", city: "Quezon City", label: "Commonwealth, Quezon City", lat: 14.6968, lng: 121.0825 },
  { areaKey: "quezon-city:novaliches", barangay: "Novaliches", city: "Quezon City", label: "Novaliches, Quezon City", lat: 14.7235, lng: 121.0419 },
  { areaKey: "quezon-city:bagumbayan-eastwood", barangay: "Bagumbayan / Eastwood", city: "Quezon City", label: "Bagumbayan / Eastwood, Quezon City", lat: 14.6095, lng: 121.0795 },
  { areaKey: "pasay:barangay-76-moa", barangay: "Barangay 76 (MOA)", city: "Pasay", label: "Barangay 76 (MOA), Pasay", lat: 14.5352, lng: 120.9822 },
  { areaKey: "paranaque:baclaran", barangay: "Baclaran", city: "Parañaque", label: "Baclaran, Parañaque", lat: 14.5326, lng: 120.9964 },
  { areaKey: "paranaque:bf-homes", barangay: "BF Homes", city: "Parañaque", label: "BF Homes, Parañaque", lat: 14.4526, lng: 121.0281 },
  { areaKey: "muntinlupa:alabang", barangay: "Alabang", city: "Muntinlupa", label: "Alabang, Muntinlupa", lat: 14.4212, lng: 121.0416 },
  { areaKey: "marikina:marikina-heights", barangay: "Marikina Heights", city: "Marikina", label: "Marikina Heights, Marikina", lat: 14.6512, lng: 121.1195 },
  { areaKey: "marikina:san-roque", barangay: "San Roque", city: "Marikina", label: "San Roque, Marikina", lat: 14.6261, lng: 121.0972 },
  { areaKey: "caloocan:grace-park-monumento", barangay: "Grace Park / Monumento", city: "Caloocan", label: "Grace Park / Monumento, Caloocan", lat: 14.6553, lng: 120.9839 },
  { areaKey: "caloocan:bagong-silang", barangay: "Bagong Silang", city: "Caloocan", label: "Bagong Silang, Caloocan", lat: 14.7734, lng: 121.0518 },
];

const ELIGIBLE_PARCEL_STATUSES = new Set([
  "picked_up",
  "pending",
  "ready",
  "ready_for_delivery",
  "ready_for_booking",
  "received",
]);

function normalizeTextKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(brgy\.?|barangay)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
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

export function getPriorityRank(priority: string | null | undefined): number {
  const key = String(priority || "normal").trim().toLowerCase();
  return PRIORITY_RANK[key] ?? PRIORITY_RANK.normal;
}

export function isEligibleParcelStatusForAutoAssign(status: string | null | undefined): boolean {
  const key = String(status || "").trim().toLowerCase().replace(/\s+/g, "_");
  return ELIGIBLE_PARCEL_STATUSES.has(key);
}

export function normalizeDriverDesignatedZones(
  zones: unknown,
  maxAreas = 2,
  maxNearbyKm = 5.5
): { valid: true; zones: DriverDesignatedZone[] } | { valid: false; error: string } {
  if (!Array.isArray(zones)) {
    return { valid: false, error: "Designated zones must be an array." };
  }
  const seen = new Set<string>();
  const normalized: DriverDesignatedZone[] = [];

  for (const raw of zones) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const rawLabel = String(item.label || item.barangay || "").trim();
    const rawCity = String(item.city || "").trim();
    if (!rawLabel && !item.areaKey) continue;

    const lat = isValidCoord(item.lat, item.lng) ? Number(Number(item.lat).toFixed(6)) : null;
    const lng = isValidCoord(item.lat, item.lng) ? Number(Number(item.lng).toFixed(6)) : null;

    const parsed = extractBarangayArea(rawLabel || String(item.areaKey || ""), rawCity || null, lat, lng);
    const areaKey = String(item.areaKey || parsed.areaKey || "").trim().toLowerCase();
    if (!areaKey || seen.has(areaKey)) continue;
    seen.add(areaKey);

    const barangay = String(item.barangay || parsed.barangay || rawLabel).trim();
    const city = String(rawCity || parsed.city || "Metro Manila").trim();
    const label = String(item.label || `${barangay}, ${city}`).trim();

    if (lat !== null && lng !== null && !isWithinMetroManila(lat, lng)) {
      return { valid: false, error: `"${rawLabel || areaKey}" coordinates are outside Metro Manila (NCR).` };
    }
    if (!normalizeMetroManilaCity(city, { allowRegionLabel: true })) {
      return {
        valid: false,
        error: `"${rawLabel || city}" is outside Metro Manila (NCR). Designated barangays must be in Metro Manila only.`,
      };
    }

    normalized.push({ areaKey, barangay, city, label, lat, lng });
  }

  if (normalized.length > maxAreas) {
    return {
      valid: false,
      error: `Motorcycle drivers may only be assigned up to ${maxAreas} nearby barangays/zones.`,
    };
  }

  if (normalized.length >= 2) {
    for (let i = 0; i < normalized.length; i += 1) {
      for (let j = i + 1; j < normalized.length; j += 1) {
        const a = normalized[i]!;
        const b = normalized[j]!;
        if (a.lat !== null && a.lng !== null && b.lat !== null && b.lng !== null) {
          const dist = haversineKm({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng });
          if (dist > maxNearbyKm) {
            return {
              valid: false,
              error: `"${a.label}" and "${b.label}" are ${dist.toFixed(1)} km apart, exceeding the ${maxNearbyKm.toFixed(1)} km nearby-barangay limit.`,
            };
          }
        }
      }
    }
  }

  return { valid: true, zones: normalized };
}

export function normalizeAutoAssignmentSettings(raw: unknown): AutoParcelAssignmentSettings {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const maxDistRaw = Number(src.maxDistanceKmFromZoneCentroid);
  const maxDistanceKmFromZoneCentroid =
    Number.isFinite(maxDistRaw) && maxDistRaw >= 0.5 && maxDistRaw <= 15
      ? Number(maxDistRaw.toFixed(2))
      : DEFAULT_AUTO_PARCEL_ASSIGNMENT_SETTINGS.maxDistanceKmFromZoneCentroid;

  const driverDesignatedZones: Record<string, DriverDesignatedZone[]> = {};
  if (src.driverDesignatedZones && typeof src.driverDesignatedZones === "object" && !Array.isArray(src.driverDesignatedZones)) {
    for (const [driverId, list] of Object.entries(src.driverDesignatedZones as Record<string, unknown>)) {
      if (!driverId.trim() || !Array.isArray(list)) continue;
      const checked = normalizeDriverDesignatedZones(list, 2, 50);
      if (checked.valid && checked.zones.length > 0) {
        driverDesignatedZones[driverId.trim()] = checked.zones;
      }
    }
  }

  const lastRunRaw = src.lastRun && typeof src.lastRun === "object" && !Array.isArray(src.lastRun)
    ? (src.lastRun as Record<string, unknown>)
    : null;
  const lastRun: AutoParcelAssignmentLastRun | null = lastRunRaw && typeof lastRunRaw.ranAt === "string"
    ? {
        ranAt: lastRunRaw.ranAt,
        triggeredBy: String(lastRunRaw.triggeredBy || "manual"),
        actorName: lastRunRaw.actorName ? String(lastRunRaw.actorName) : null,
        assignedBatchCount: Number(lastRunRaw.assignedBatchCount || 0),
        assignedParcelCount: Number(lastRunRaw.assignedParcelCount || 0),
        unassignedCount: Number(lastRunRaw.unassignedCount || 0),
        skippedAlreadyAssignedCount: Number(lastRunRaw.skippedAlreadyAssignedCount || 0),
        solverEnginesUsed: Array.isArray(lastRunRaw.solverEnginesUsed)
          ? lastRunRaw.solverEnginesUsed.map(String)
          : [],
        errors: Array.isArray(lastRunRaw.errors) ? lastRunRaw.errors.map(String) : [],
      }
    : null;

  const targetRaw = Number(src.dailyParcelTarget);
  const dailyParcelTarget =
    Number.isFinite(targetRaw) && targetRaw >= 20 && targetRaw <= 150
      ? Math.round(targetRaw)
      : DEFAULT_MOTORCYCLE_DAILY_TARGET;
  const limitRaw = Number(src.suggestedDailyParcelLimit);
  const suggestedDailyParcelLimit =
    Number.isFinite(limitRaw) && limitRaw >= dailyParcelTarget && limitRaw <= 150
      ? Math.round(limitRaw)
      : Math.max(dailyParcelTarget, DEFAULT_MOTORCYCLE_SUGGESTED_LIMIT);
  const maxRaw = Number(src.maxVeryHighDailyParcels);
  const maxVeryHighDailyParcels =
    Number.isFinite(maxRaw) && maxRaw >= suggestedDailyParcelLimit && maxRaw <= 150
      ? Math.round(maxRaw)
      : Math.max(suggestedDailyParcelLimit, DEFAULT_MOTORCYCLE_VERY_HIGH_MAX);

  return {
    enabled: Boolean(src.enabled),
    maxDistanceKmFromZoneCentroid,
    respectPriorityOrder: src.respectPriorityOrder !== false,
    autoSyncOnFreightImport: src.autoSyncOnFreightImport !== false,
    dailyParcelTarget,
    suggestedDailyParcelLimit,
    maxVeryHighDailyParcels,
    allowAutomaticReplenishment: src.allowAutomaticReplenishment !== false,
    driverDesignatedZones,
    updatedAt: typeof src.updatedAt === "string" ? src.updatedAt : null,
    updatedBy: typeof src.updatedBy === "string" ? src.updatedBy : null,
    lastRun,
  };
}

export function matchParcelToDesignatedZones(
  parcel: Pick<AutoAssignableParcel, "destinationAddress" | "city" | "lat" | "lng">,
  zones: DriverDesignatedZone[],
  maxDistanceKm = 3.5
): ZoneMatchResult {
  if (!zones.length) {
    return { matched: false, matchType: null, distanceKm: null, matchedZone: null, scorePenalty: Infinity };
  }

  const parsed = extractBarangayArea(
    parcel.destinationAddress || "",
    parcel.city || null,
    parcel.lat,
    parcel.lng
  );
  const parcelAreaKey = String(parsed.areaKey || "").trim().toLowerCase();
  const parcelBrgyNorm = normalizeTextKey(parsed.barangay || "");
  const parcelAddrNorm = normalizeTextKey(parcel.destinationAddress || "");
  const hasParcelCoords = isValidCoord(parcel.lat, parcel.lng);

  let best: ZoneMatchResult | null = null;

  const consider = (candidate: ZoneMatchResult) => {
    if (!candidate.matched) return;
    if (!best || !best.matched) {
      best = candidate;
      return;
    }
    if (candidate.scorePenalty < best.scorePenalty) {
      best = candidate;
    } else if (candidate.scorePenalty === best.scorePenalty && candidate.distanceKm < best.distanceKm) {
      best = candidate;
    }
  };

  for (const zone of zones) {
    const zoneKey = String(zone.areaKey || "").trim().toLowerCase();
    const zoneBrgyNorm = normalizeTextKey(zone.barangay || "");
    const zoneCityNorm = normalizeTextKey(zone.city || "");
    const hasZoneCoords = isValidCoord(zone.lat, zone.lng);
    const distanceKm = hasParcelCoords && hasZoneCoords
      ? Number(
          haversineKm(
            { lat: Number(parcel.lat), lng: Number(parcel.lng) },
            { lat: Number(zone.lat), lng: Number(zone.lng) }
          ).toFixed(2)
        )
      : 0;

    if (zoneKey && parcelAreaKey && zoneKey === parcelAreaKey) {
      consider({ matched: true, matchType: "exact_barangay", distanceKm, matchedZone: zone, scorePenalty: 0 });
      continue;
    }

    if (zoneBrgyNorm && zoneBrgyNorm.length >= 3) {
      const sameBarangayName =
        parcelBrgyNorm === zoneBrgyNorm ||
        (parcelAddrNorm.includes(zoneBrgyNorm) && (!zoneCityNorm || parcelAddrNorm.includes(zoneCityNorm) || normalizeTextKey(parsed.city || "") === zoneCityNorm));
      if (sameBarangayName) {
        consider({ matched: true, matchType: "barangay_name", distanceKm, matchedZone: zone, scorePenalty: 0.5 });
        continue;
      }
    }

    if (hasParcelCoords && hasZoneCoords && distanceKm <= maxDistanceKm) {
      consider({ matched: true, matchType: "zone_proximity", distanceKm, matchedZone: zone, scorePenalty: 1 + distanceKm / 10 });
    }
  }

  return (
    best || {
      matched: false,
      matchType: null,
      distanceKm: null,
      matchedZone: null,
      scorePenalty: Infinity,
    }
  );
}

export function planAutomaticParcelAssignments(
  parcels: AutoAssignableParcel[],
  drivers: DriverZoneCandidate[],
  settings: AutoParcelAssignmentSettings,
  motorcycleConfig: MotorcycleOperationsConfig = DEFAULT_MOTORCYCLE_CONFIG,
  roadDistanceLookup?: (parcel: AutoAssignableParcel, zone: DriverDesignatedZone) => number | null
): AutoAssignmentPlanResult {
  const unassigned: UnassignedParcelDecision[] = [];
  let skippedAlreadyAssignedCount = 0;

  const eligibleParcels: AutoAssignableParcel[] = [];
  for (const parcel of parcels) {
    const alreadyLinked = Boolean(parcel.bookingId || parcel.routePlanId || parcel.tripId || parcel.driverId);
    if (alreadyLinked) {
      skippedAlreadyAssignedCount += 1;
      continue;
    }
    if (!isEligibleParcelStatusForAutoAssign(parcel.status)) {
      const area = extractBarangayArea(parcel.destinationAddress || "", parcel.city, parcel.lat, parcel.lng);
      unassigned.push({
        parcelId: parcel.id,
        trackingNumber: parcel.trackingNumber,
        areaKey: area.areaKey,
        areaLabel: area.label,
        priority: parcel.priority || "Normal",
        reasonCode: "ineligible_status",
        reason: `Parcel status "${parcel.status}" is not ready for automatic dispatch.`,
      });
      continue;
    }
    eligibleParcels.push(parcel);
  }

  const orderedParcels = [...eligibleParcels].sort((a, b) => {
    if (settings.respectPriorityOrder) {
      const pDiff = getPriorityRank(b.priority) - getPriorityRank(a.priority);
      if (pDiff !== 0) return pDiff;
    }
    const aTime = a.createdAt ? Date.parse(a.createdAt) : 0;
    const bTime = b.createdAt ? Date.parse(b.createdAt) : 0;
    return aTime - bTime;
  });

  const mcDrivers = drivers.filter(
    (d) =>
      d.isActive &&
      d.designatedVehicle?.vehicleCategory === "motorcycle" &&
      d.designatedZones.length > 0
  );

  const planMap = new Map<
    string,
    DriverAssignmentPlan & { distanceSum: number }
  >();
  const maxWorkMinutes = Math.max(60, motorcycleConfig.maxWorkingHoursPerDay * 60);

  for (const parcel of orderedParcels) {
    const area = extractBarangayArea(parcel.destinationAddress || "", parcel.city, parcel.lat, parcel.lng);
    const hasAddress = Boolean(parcel.destinationAddress && parcel.destinationAddress.trim().length > 0);
    const hasCoords = isValidCoord(parcel.lat, parcel.lng);

    if (!hasAddress && !hasCoords) {
      unassigned.push({
        parcelId: parcel.id,
        trackingNumber: parcel.trackingNumber,
        areaKey: area.areaKey,
        areaLabel: area.label,
        priority: parcel.priority || "Normal",
        reasonCode: "missing_location",
        reason: "Missing destination address and coordinates — complete address details before assignment.",
      });
      continue;
    }

    const geoCheck = isMetroManilaLocation({
      lat: parcel.lat,
      lng: parcel.lng,
      city: parcel.city,
      address: parcel.destinationAddress,
    });
    if (!geoCheck.ok) {
      unassigned.push({
        parcelId: parcel.id,
        trackingNumber: parcel.trackingNumber,
        areaKey: area.areaKey,
        areaLabel: area.label,
        priority: parcel.priority || "Normal",
        reasonCode: "outside_metro_manila",
        reason: geoCheck.reason || "Destination is outside Metro Manila (NCR) — Airship Express operates in Metro Manila only.",
      });
      continue;
    }

    const safety = checkMotorcycleParcelSafety(
      {
        id: parcel.id,
        weight_kg: parcel.weightKg,
        dimensions: parcel.dimensions ?? null,
      },
      motorcycleConfig
    );
    if (!safety.eligible) {
      unassigned.push({
        parcelId: parcel.id,
        trackingNumber: parcel.trackingNumber,
        areaKey: area.areaKey,
        areaLabel: area.label,
        priority: parcel.priority || "Normal",
        reasonCode: "oversized_or_overweight",
        reason: `Exceeds motorcycle safety/capacity limits (${safety.reasons.join(" ")}) — assign a Car/Van/Truck in Route Planning.`,
      });
      continue;
    }

    const allMatchingDrivers = mcDrivers
      .map((driver) => ({
        driver,
        match: matchParcelToDesignatedZones(
          parcel,
          driver.designatedZones,
          settings.maxDistanceKmFromZoneCentroid
        ),
      }))
      .filter((entry): entry is { driver: DriverZoneCandidate; match: Extract<ZoneMatchResult, { matched: true }> } => entry.match.matched);

    // Prefer riders explicitly designated for this exact barangay over proximity fallback
    const explicitBarangayMatches = allMatchingDrivers.filter(
      (entry) => entry.match.matchType === "exact_barangay" || entry.match.matchType === "barangay_name"
    );
    const matchingDrivers =
      explicitBarangayMatches.length > 0 ? explicitBarangayMatches : allMatchingDrivers;

    if (matchingDrivers.length === 0) {
      unassigned.push({
        parcelId: parcel.id,
        trackingNumber: parcel.trackingNumber,
        areaKey: area.areaKey,
        areaLabel: area.label,
        priority: parcel.priority || "Normal",
        reasonCode: "no_matching_driver_zone",
        reason: `No motorcycle driver is designated for ${area.label}. Kept in Unassigned Queue for dispatcher review.`,
      });
      continue;
    }

    const freeDrivers = matchingDrivers.filter(
      ({ driver }) => Boolean(driver.designatedVehicle?.isAvailable) && !driver.hasActiveTrip
    );

    if (freeDrivers.length === 0) {
      unassigned.push({
        parcelId: parcel.id,
        trackingNumber: parcel.trackingNumber,
        areaKey: area.areaKey,
        areaLabel: area.label,
        priority: parcel.priority || "Normal",
        reasonCode: "drivers_busy_active_trip",
        reason: `Designated rider(s) for ${area.label} are currently on an active trip — queued for next batch.`,
      });
      continue;
    }

    const capacityEligible = freeDrivers.filter(({ driver }) => {
      const existing = planMap.get(driver.driverId);
      const vehicleCap = Number(driver.designatedVehicle?.capacityKg || 0);
      const effectiveMaxWeight =
        vehicleCap > 0
          ? Math.min(vehicleCap, motorcycleConfig.maxBatchWeightKg)
          : motorcycleConfig.maxBatchWeightKg;
      const currentWeight = existing?.totalWeightKg ?? 0;
      const currentBatchMinutes = existing?.estimatedMinutes ?? 0;
      const nextMinutes = driver.todayEstimatedMinutes + currentBatchMinutes + motorcycleConfig.estimatedMinutesPerStop;
      const nextDailyTotal =
        driver.todayCompletedParcels +
        driver.todayAssignedParcels +
        (existing?.parcels.length ?? 0) +
        1;
      const maxDailyCap = settings.maxVeryHighDailyParcels || DEFAULT_MOTORCYCLE_VERY_HIGH_MAX;

      return (
        currentWeight + safety.weightKg <= effectiveMaxWeight &&
        nextMinutes <= maxWorkMinutes &&
        nextDailyTotal <= maxDailyCap
      );
    });

    if (capacityEligible.length === 0) {
      unassigned.push({
        parcelId: parcel.id,
        trackingNumber: parcel.trackingNumber,
        areaKey: area.areaKey,
        areaLabel: area.label,
        priority: parcel.priority || "Normal",
        reasonCode: "capacity_or_hours_exhausted",
        reason: `Designated rider(s) for ${area.label} reached current motorcycle batch weight or working-hour limit — queued for next batch.`,
      });
      continue;
    }

    // Fair distribution using J&T-inspired targets (default 80 target, 100 suggested limit, 150 very-high cap):
    // 1. Riders below daily target first  2. Riders below suggested limit  3. Least total daily parcels  4. Least batch weight  5. Shortest road distance
    const target = settings.dailyParcelTarget || DEFAULT_MOTORCYCLE_DAILY_TARGET;
    const suggestedLimit = settings.suggestedDailyParcelLimit || DEFAULT_MOTORCYCLE_SUGGESTED_LIMIT;
    const scored = capacityEligible.map((entry) => {
      const existing = planMap.get(entry.driver.driverId);
      const totalDayLoad =
        entry.driver.todayCompletedParcels +
        entry.driver.todayAssignedParcels +
        (existing?.parcels.length ?? 0);
      const targetBand = totalDayLoad < target ? 0 : totalDayLoad < suggestedLimit ? 1 : 2;
      const batchWeight = existing?.totalWeightKg ?? 0;
      const lookedUpRoadKm = roadDistanceLookup ? roadDistanceLookup(parcel, entry.match.matchedZone) : null;
      const roadKm =
        typeof lookedUpRoadKm === "number" && Number.isFinite(lookedUpRoadKm)
          ? lookedUpRoadKm
          : entry.match.distanceKm;
      return {
        ...entry,
        targetBand,
        totalDayLoad,
        batchWeight,
        roadKm,
      };
    });

    scored.sort((a, b) => {
      if (a.targetBand !== b.targetBand) return a.targetBand - b.targetBand;
      if (a.totalDayLoad !== b.totalDayLoad) return a.totalDayLoad - b.totalDayLoad;
      if (a.batchWeight !== b.batchWeight) return a.batchWeight - b.batchWeight;
      if (a.roadKm !== b.roadKm) return a.roadKm - b.roadKm;
      if (a.match.scorePenalty !== b.match.scorePenalty) return a.match.scorePenalty - b.match.scorePenalty;
      return a.driver.driverName.localeCompare(b.driver.driverName);
    });

    const winner = scored[0]!;
    const v = winner.driver.designatedVehicle!;
    let plan = planMap.get(winner.driver.driverId);
    if (!plan) {
      plan = {
        workflowMode: "motorcycle_last_mile",
        driverId: winner.driver.driverId,
        driverName: winner.driver.driverName,
        vehicleId: v.id,
        vehiclePlate: v.plateNumber,
        vehicleType: v.vehicleType,
        designatedZones: winner.driver.designatedZones,
        matchedAreas: [],
        parcels: [],
        totalWeightKg: 0,
        estimatedMinutes: 0,
        roadDistanceKmFromCentroidAvg: 0,
        workloadTier: classifyMotorcycleWorkloadTier(winner.totalDayLoad + 1),
        projectedDailyParcels: winner.totalDayLoad,
        dailyParcelTarget: target,
        suggestedDailyParcelLimit: suggestedLimit,
        distanceSum: 0,
      };
      planMap.set(winner.driver.driverId, plan);
    }

    plan.parcels.push(parcel);
    plan.projectedDailyParcels = winner.totalDayLoad + 1;
    plan.workloadTier = classifyMotorcycleWorkloadTier(plan.projectedDailyParcels);
    plan.totalWeightKg = Number((plan.totalWeightKg + safety.weightKg).toFixed(2));
    plan.estimatedMinutes += motorcycleConfig.estimatedMinutesPerStop;
    plan.distanceSum += winner.roadKm;
    plan.roadDistanceKmFromCentroidAvg = Number((plan.distanceSum / plan.parcels.length).toFixed(2));
    if (!plan.matchedAreas.includes(winner.match.matchedZone.label)) {
      plan.matchedAreas.push(winner.match.matchedZone.label);
    }
  }

  const plans: DriverAssignmentPlan[] = Array.from(planMap.values()).map(
    ({ distanceSum: _unused, ...rest }) => rest
  );

  return {
    plans,
    unassigned,
    skippedAlreadyAssignedCount,
  };
}
