// Optimization route types and utilities
export type LatLng = {
  lat: number;
  lng: number;
};

export type OptimizationMode = "fastest" | "shortest" | "balanced" | "fuel";

export type ParcelRouteEvent = {
  parcelId: string;
  kind: "pickup" | "delivery";
  weightKg?: number;
};

export type OptimizeStop = {
  id: string;
  lat: number;
  lng: number;
  name?: string;
  label?: string;
  kind?: string;
  weightKg?: number;
  serviceTimeMinutes?: number;
  timeWindowStartMin?: number;
  timeWindowEndMin?: number;
  parcelEvents?: ParcelRouteEvent[];
};

export type OptimizeVehicleConfig = {
  id: string;
  capacityKg?: number;
  maxDurationMin?: number;
  shiftStartMin?: number;
  shiftEndMin?: number;
  fuelEfficiencyKmPerL?: number | null;
  [key: string]: unknown;
};

export type DriverLocationInput = {
  lat: number;
  lng: number;
  label?: string;
  driverName?: string;
  vehicleId?: string;
};

export type DriverToPickupLeg = {
  calculatedFirst: true;
  from: { lat: number; lng: number; label: string };
  to: { lat: number; lng: number; label: string };
  distanceMi: number;
  distanceKm: number;
  etaMinutes: number;
  polyline: LatLng[] | null;
  source: "osrm" | "estimated";
  withinGeofence: boolean;
  geofenceRadiusKm: number;
};

export type OptimizeRequest = {
  origin: LatLng;
  originLabel?: string;
  destination: LatLng;
  stops: OptimizeStop[];
  baselineStopIds?: string[];
  driverLocation?: DriverLocationInput | null;
  driverToPickup?: DriverToPickupLeg | null;
  vehicleCount?: number;
  availableVehicles?: OptimizeVehicleConfig[];
  prioritizeFuelEfficiency?: boolean;
  optimizationMode?: OptimizationMode;
  cargoWeightKg?: number;
  vehicleCapacityKg?: number;
  maxRouteDurationMin?: number;
  timeLimitSecs?: number;
  requireOrTools?: boolean;
  initialDistanceMi?: number;
  initialEtaMinutes?: number;
  fuelEfficiencyKmPerL?: number;
  distanceMatrix?: number[][];
  durationMatrix?: number[][];
};

export function hasCompleteParcelEventPairs(stops: OptimizeStop[]): boolean {
  const eventsByParcel = new Map<string, { pickups: number; deliveries: number }>();
  for (const stop of stops) {
    for (const event of stop.parcelEvents ?? []) {
      if (
        typeof event.parcelId !== "string"
        || !event.parcelId.trim()
        || (event.kind !== "pickup" && event.kind !== "delivery")
      ) {
        return false;
      }
      const counts = eventsByParcel.get(event.parcelId) ?? { pickups: 0, deliveries: 0 };
      if (event.kind === "pickup") counts.pickups++;
      else counts.deliveries++;
      eventsByParcel.set(event.parcelId, counts);
    }
  }
  return Array.from(eventsByParcel.values()).every(
    ({ pickups, deliveries }) => pickups === 1 && deliveries === 1
  );
}

export function hasValidParcelEventOrder(
  stops: OptimizeStop[],
  orderedStopIds: string[]
): boolean {
  if (!hasCompleteParcelEventPairs(stops)) return false;
  const stopIds = new Set(stops.map((stop) => stop.id));
  if (
    orderedStopIds.length !== stops.length
    || new Set(orderedStopIds).size !== orderedStopIds.length
    || orderedStopIds.some((id) => !stopIds.has(id))
  ) {
    return false;
  }
  const orderIndex = new Map(orderedStopIds.map((id, index) => [id, index]));
  const pickupPosition = new Map<string, number>();
  const deliveryPosition = new Map<string, number>();

  for (const stop of stops) {
    for (const event of stop.parcelEvents ?? []) {
      const position = orderIndex.get(stop.id);
      if (position === undefined) return false;
      if (event.kind === "pickup") pickupPosition.set(event.parcelId, position);
      else deliveryPosition.set(event.parcelId, position);
    }
  }

  return Array.from(pickupPosition.entries()).every(([parcelId, pickup]) => {
    const delivery = deliveryPosition.get(parcelId);
    return delivery !== undefined && pickup < delivery;
  });
}

export type StopScheduleItem = {
  stopId: string;
  sequence: number;
  arrivalMin: number;
  departureMin: number;
  serviceTimeMin: number;
  cumulativeLoadKg?: number | null;
  distanceFromPrevKm?: number;
  travelMinutesFromPrev?: number;
};

export type RouteLegGeometry = {
  distanceKm: number | null;
  etaMinutes: number | null;
  polyline: LatLng[];
};

export type VehicleRouteResult = {
  vehicleId: string;
  orderedStopIds: string[];
  polyline?: LatLng[] | null;
  legPolylines?: RouteLegGeometry[] | null;
  geometrySource?: "osrm" | null;
  distanceMi: number;
  etaMinutes: number;
  serviceTimeMinutes?: number;
  returnToDestinationKm?: number;
  returnToDestinationMin?: number;
  loadKg?: number;
  capacityKg?: number | null;
  utilizationPct?: number | null;
  stopSchedule?: StopScheduleItem[];
};

export type RouteCalculationSnapshot = {
  orderedStopIds: string[];
  stops: Array<{ id: string; name: string; lat: number; lng: number }>;
  distanceMi: number;
  durationMinutes: number;
  polyline?: LatLng[] | null;
};

export type SolverMetadata = {
  solver: string;
  formulation: string;
  status: string;
  statusCode?: number;
  objectiveValue?: number;
  optimizationMode?: string;
  firstSolutionStrategy?: string;
  metaheuristic?: string;
  timeLimitSecs?: number;
  solveTimeMs?: number;
  vehiclesUsed?: number;
  vehicleCount?: number;
  constraintsApplied?: string[];
  inputHash?: string;
};

export type OptimizeResponse = {
  costSource?: "osrm" | "estimated";
  fallback?: boolean;
  fallbackReason?: string;
  isOrToolsOptimized?: boolean;
  infeasible?: boolean;
  diagnostics?: string[];
  solverMetadata?: SolverMetadata;
  vehiclesUsed?: number;
  fleetUtilizationPct?: number | null;
  driverToPickup?: DriverToPickupLeg | null;
  totalWithApproachDistanceMi?: number;
  totalWithApproachEtaMinutes?: number;
  orderedStopIds: string[];
  polyline?: LatLng[] | null;
  legPolylines?: RouteLegGeometry[] | null;
  geometrySource?: "osrm" | null;
  routes?: VehicleRouteResult[];
  baselineRoute?: RouteCalculationSnapshot;
  optimizedRoute?: RouteCalculationSnapshot;
  depot?: LatLng;
  destination?: LatLng;
  vehicleId?: string | null;
  distanceMi: number;
  etaMinutes: number;
  fuelSavingsPct: number;
  distanceSavedMi?: number;
  fuelEfficiencyKmPerL?: number | null;
  baselineFuelLiters?: number | null;
  optimizedFuelLiters?: number | null;
  fuelSavedLiters?: number | null;
  etaImprovementMin: number;
  engine: "or-tools" | "heuristic-fallback";
  baselineDistanceMi?: number;
  baselineEtaMinutes?: number;
};

// Sample payload for testing
export const SAMPLE_OPTIMIZATION_PAYLOAD: OptimizeRequest = {
  origin: { lat: 14.5995, lng: 120.9745 },
  destination: { lat: 14.5995, lng: 120.9745 },
  stops: [
    { id: "stop-1", lat: 14.6120, lng: 120.9842, serviceTimeMinutes: 5 },
    { id: "stop-2", lat: 14.5880, lng: 121.0244, serviceTimeMinutes: 5 },
  ],
};

export function extractOsrmRouteGeometry(
  route: unknown
): { polyline: LatLng[]; legPolylines: RouteLegGeometry[] } | null {
  if (!route || typeof route !== "object" || Array.isArray(route)) return null;
  const r = route as {
    geometry?: { type?: unknown; coordinates?: unknown };
    legs?: unknown;
  };
  if (r.geometry?.type !== "LineString" || !Array.isArray(r.geometry.coordinates)) {
    return null;
  }

  const toLatLng = (coord: unknown): LatLng | null => {
    if (!Array.isArray(coord) || coord.length < 2) return null;
    const [lng, lat] = coord;
    if (
      typeof lat !== "number"
      || !Number.isFinite(lat)
      || typeof lng !== "number"
      || !Number.isFinite(lng)
      || (lat === 0 && lng === 0)
      || Math.abs(lat) > 90
      || Math.abs(lng) > 180
    ) {
      return null;
    }
    return { lat, lng };
  };

  const polyline: LatLng[] = [];
  for (const coord of r.geometry.coordinates) {
    const pt = toLatLng(coord);
    if (!pt) continue;
    const prev = polyline[polyline.length - 1];
    if (prev && prev.lat === pt.lat && prev.lng === pt.lng) continue;
    polyline.push(pt);
  }
  if (polyline.length < 2) return null;

  const legPolylines: RouteLegGeometry[] = [];
  if (Array.isArray(r.legs)) {
    for (const rawLeg of r.legs) {
      if (!rawLeg || typeof rawLeg !== "object" || Array.isArray(rawLeg)) {
        legPolylines.push({ distanceKm: null, etaMinutes: null, polyline: [] });
        continue;
      }
      const leg = rawLeg as {
        distance?: unknown;
        duration?: unknown;
        steps?: unknown;
      };
      const distanceMeters =
        typeof leg.distance === "number" && Number.isFinite(leg.distance) && leg.distance >= 0
          ? leg.distance
          : null;
      const durationSecs =
        typeof leg.duration === "number" && Number.isFinite(leg.duration) && leg.duration >= 0
          ? leg.duration
          : null;

      const legPoints: LatLng[] = [];
      if (Array.isArray(leg.steps)) {
        for (const rawStep of leg.steps) {
          if (!rawStep || typeof rawStep !== "object" || Array.isArray(rawStep)) continue;
          const step = rawStep as {
            geometry?: { type?: unknown; coordinates?: unknown };
          };
          if (
            step.geometry?.type !== "LineString"
            || !Array.isArray(step.geometry.coordinates)
          ) {
            continue;
          }
          for (const coord of step.geometry.coordinates) {
            const pt = toLatLng(coord);
            if (!pt) continue;
            const prev = legPoints[legPoints.length - 1];
            if (prev && prev.lat === pt.lat && prev.lng === pt.lng) continue;
            legPoints.push(pt);
          }
        }
      }

      legPolylines.push({
        distanceKm: distanceMeters != null ? Number((distanceMeters / 1000).toFixed(2)) : null,
        etaMinutes:
          durationSecs != null
            ? (distanceMeters != null && distanceMeters < 50 ? 0 : Math.max(1, Math.round(durationSecs / 60)))
            : null,
        polyline: legPoints.length >= 2 ? legPoints : [],
      });
    }
  }

  return { polyline, legPolylines };
}

export function sliceOsrmPolylineForLegs(
  fullPolyline: LatLng[],
  waypoints: Array<LatLng | null>
): LatLng[][] {
  const legCount = Math.max(0, waypoints.length - 1);
  if (fullPolyline.length < 2 || waypoints.length < 2) {
    return Array.from({ length: legCount }, () => []);
  }

  const distSq = (a: LatLng, b: LatLng) => {
    const dLat = a.lat - b.lat;
    const dLng = a.lng - b.lng;
    return dLat * dLat + dLng * dLng;
  };

  let firstValid = -1;
  let lastValid = -1;
  for (let i = 0; i < waypoints.length; i += 1) {
    if (waypoints[i]) {
      if (firstValid === -1) firstValid = i;
      lastValid = i;
    }
  }

  const vertexIndices: Array<number | null> = new Array(waypoints.length).fill(null);
  let cursor = 0;
  for (let i = 0; i < waypoints.length; i += 1) {
    const wp = waypoints[i];
    if (!wp) continue;
    if (i === firstValid) {
      vertexIndices[i] = 0;
      cursor = 0;
      continue;
    }
    if (i === lastValid) {
      vertexIndices[i] = fullPolyline.length - 1;
      cursor = fullPolyline.length - 1;
      continue;
    }

    let bestIdx = cursor;
    let bestDist = distSq(fullPolyline[cursor], wp);
    for (let j = cursor + 1; j < fullPolyline.length; j += 1) {
      const d = distSq(fullPolyline[j], wp);
      if (d <= bestDist) {
        bestDist = d;
        bestIdx = j;
      }
    }
    vertexIndices[i] = bestIdx;
    cursor = bestIdx;
  }

  const legs: LatLng[][] = [];
  for (let i = 0; i < legCount; i += 1) {
    const startIdx = vertexIndices[i];
    const endIdx = vertexIndices[i + 1];
    if (startIdx == null || endIdx == null || endIdx <= startIdx) {
      legs.push([]);
      continue;
    }
    const slice = fullPolyline.slice(startIdx, endIdx + 1);
    legs.push(slice.length >= 2 ? slice : []);
  }
  return legs;
}

// Client-side optimization function
export async function optimizeRoute(
  payload: OptimizeRequest
): Promise<OptimizeResponse> {
  const response = await fetch("/api/optimize-route", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await response.json().catch(() => ({})) as Partial<OptimizeResponse> & { error?: string; details?: string };
  if (!response.ok) {
    throw new Error(result.details || result.error || `Optimization failed: ${response.statusText}`);
  }
  const expectedIds = payload.stops.map((stop) => stop.id);
  if ((result.engine !== "or-tools" && result.engine !== "heuristic-fallback")
    || !Array.isArray(result.orderedStopIds)
    || result.orderedStopIds.length !== expectedIds.length
    || new Set(result.orderedStopIds).size !== expectedIds.length
    || result.orderedStopIds.some((id) => !expectedIds.includes(id))) {
    throw new Error("The optimizer did not return a valid route for every selected stop.");
  }
  return result as OptimizeResponse;
}
