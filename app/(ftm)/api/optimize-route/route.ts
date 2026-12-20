import { NextRequest, NextResponse } from "next/server";
import {
  DriverLocationInput,
  DriverToPickupLeg,
  extractOsrmRouteGeometry,
  hasCompleteParcelEventPairs,
  hasValidParcelEventOrder,
  OptimizeRequest,
  OptimizeResponse,
  OptimizeStop,
  RouteLegGeometry,
  StopScheduleItem,
} from "../../lib/optimize";
import { solveHeuristic } from "../../lib/heuristicSolver";
import { isWithinMetroManila } from "../../lib/metroManilaGeo";
import { runFtmPythonOptimizer } from "../../lib/server/ftmPythonOptimizer";
import { fetchOsrmCostMatrix, fetchOsrmRouteGeometry } from "../../lib/server/ftmOsrmClient";

export const runtime = "nodejs";
export const maxDuration = 60;


function isValidLatLng(value: unknown): value is { lat: number; lng: number } {
  if (!value || typeof value !== "object") return false;
  const point = value as { lat?: number; lng?: number };
  const lat = Number(point.lat);
  const lng = Number(point.lng);
  return Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

function isValidParcelEvent(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const event = value as Record<string, unknown>;
  return typeof event.parcelId === "string"
    && Boolean(event.parcelId.trim())
    && (event.kind === "pickup" || event.kind === "delivery")
    && (
      event.weightKg === undefined
      || (typeof event.weightKg === "number" && Number.isFinite(event.weightKg) && event.weightKg >= 0)
    );
}

function isValidOptimizeStop(value: unknown): value is OptimizeStop {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const stop = value as Record<string, unknown>;
  const validServiceTime =
    stop.serviceTimeMinutes === undefined
    || (typeof stop.serviceTimeMinutes === "number" && Number.isFinite(stop.serviceTimeMinutes) && stop.serviceTimeMinutes >= 0);
  const validTwStart =
    stop.timeWindowStartMin === undefined
    || (typeof stop.timeWindowStartMin === "number" && Number.isFinite(stop.timeWindowStartMin) && stop.timeWindowStartMin >= 0);
  const validTwEnd =
    stop.timeWindowEndMin === undefined
    || (typeof stop.timeWindowEndMin === "number" && Number.isFinite(stop.timeWindowEndMin) && stop.timeWindowEndMin >= 0);
  const validWindowBounds =
    stop.timeWindowStartMin === undefined
    || stop.timeWindowEndMin === undefined
    || Number(stop.timeWindowEndMin) >= Number(stop.timeWindowStartMin);

  return typeof stop.id === "string"
    && Boolean(stop.id.trim())
    && isValidLatLng(value)
    && validServiceTime
    && validTwStart
    && validTwEnd
    && validWindowBounds
    && (
      stop.weightKg === undefined
      || (typeof stop.weightKg === "number" && Number.isFinite(stop.weightKg) && stop.weightKg >= 0)
    )
    && (
      stop.parcelEvents === undefined
      || (Array.isArray(stop.parcelEvents) && stop.parcelEvents.every(isValidParcelEvent))
    );
}

async function fetchOsrmDirectRoute(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number }
): Promise<{
  distanceMi: number;
  etaMinutes: number;
  polyline: Array<{ lat: number; lng: number }>;
  legPolylines: RouteLegGeometry[];
} | null> {
  const coordinates = `${origin.lng},${origin.lat};${destination.lng},${destination.lat}`;
  const endpoints = [
    "https://router.project-osrm.org/route/v1/driving/",
    "https://routing.openstreetmap.de/routed-car/route/v1/driving/",
  ];

  for (const endpoint of endpoints) {
    try {
      const url = new URL(`${endpoint}${coordinates}`);
      url.searchParams.set("overview", "full");
      url.searchParams.set("geometries", "geojson");
      url.searchParams.set("steps", "true");
      const response = await fetch(url, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(9000),
      });
      if (!response.ok) continue;

      const result = await response.json();
      const route = result?.routes?.[0];
      if (
        result?.code !== "Ok"
        || typeof route?.distance !== "number"
        || !Number.isFinite(route.distance)
        || route.distance < 0
        || typeof route?.duration !== "number"
        || !Number.isFinite(route.duration)
        || route.duration < 0
      ) continue;

      const extracted = extractOsrmRouteGeometry(route);
      if (!extracted) continue;

      const distanceKm = Number((route.distance / 1000).toFixed(2));
      const etaMinutes = route.distance < 50 ? 0 : Math.max(1, Math.round(route.duration / 60));
      const legPolylines: RouteLegGeometry[] =
        extracted.legPolylines.length > 0
          ? extracted.legPolylines
          : [{ distanceKm, etaMinutes, polyline: extracted.polyline }];

      return {
        distanceMi: route.distance / 1609.344,
        etaMinutes: route.duration / 60,
        polyline: extracted.polyline,
        legPolylines,
      };
    } catch (error) {
      console.warn("[optimize-route] Direct OSRM route endpoint failed", {
        endpoint,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return null;
}

const DRIVER_PICKUP_GEOFENCE_KM = 2.0;

function haversineDistanceKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat
    + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinDLng * sinDLng;
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

async function computeDriverToPickupLeg(
  driverLocation: DriverLocationInput | null | undefined,
  pickupPoint: { lat: number; lng: number },
  pickupLabel: string
): Promise<DriverToPickupLeg | null> {
  if (!isValidLatLng(driverLocation)) return null;
  const safeDriver = {
    lat: Number(driverLocation.lat),
    lng: Number(driverLocation.lng),
  };
  if (!isWithinMetroManila(safeDriver.lat, safeDriver.lng)) {
    return null;
  }

  const straightKm = haversineDistanceKm(safeDriver, pickupPoint);
  const direct = await fetchOsrmDirectRoute(safeDriver, pickupPoint);
  if (direct) {
    const distanceKm = Number((direct.distanceMi * 1.609344).toFixed(2));
    return {
      calculatedFirst: true,
      from: {
        lat: safeDriver.lat,
        lng: safeDriver.lng,
        label: String(driverLocation.label || driverLocation.driverName || "Driver Location"),
      },
      to: {
        lat: pickupPoint.lat,
        lng: pickupPoint.lng,
        label: pickupLabel,
      },
      distanceMi: Number(direct.distanceMi.toFixed(3)),
      distanceKm,
      etaMinutes: distanceKm < 0.05 ? 0 : Math.max(1, Math.round(direct.etaMinutes)),
      polyline: direct.polyline,
      source: "osrm",
      withinGeofence: straightKm <= DRIVER_PICKUP_GEOFENCE_KM,
      geofenceRadiusKm: DRIVER_PICKUP_GEOFENCE_KM,
    };
  }

  const fallbackKm = Number(straightKm.toFixed(2));
  return {
    calculatedFirst: true,
    from: {
      lat: safeDriver.lat,
      lng: safeDriver.lng,
      label: String(driverLocation.label || driverLocation.driverName || "Driver Location"),
    },
    to: {
      lat: pickupPoint.lat,
      lng: pickupPoint.lng,
      label: pickupLabel,
    },
    distanceMi: Number((fallbackKm / 1.609344).toFixed(3)),
    distanceKm: fallbackKm,
    etaMinutes: fallbackKm < 0.05 ? 0 : Math.max(1, Math.round((fallbackKm / 25) * 60)),
    polyline: null,
    source: "estimated",
    withinGeofence: fallbackKm <= DRIVER_PICKUP_GEOFENCE_KM,
    geofenceRadiusKm: DRIVER_PICKUP_GEOFENCE_KM,
  };
}

function computeFuelSavingsPct(baselineDistanceMi: number, optimizedDistanceMi: number): number {
  if (!Number.isFinite(baselineDistanceMi) || baselineDistanceMi <= 0) return 0;
  const savingsPct = ((baselineDistanceMi - optimizedDistanceMi) / baselineDistanceMi) * 100;
  return Number.isFinite(savingsPct) ? savingsPct : 0;
}

async function runOrTools(
  payload: OptimizeRequest
): Promise<OptimizeResponse & { routes: NonNullable<OptimizeResponse["routes"]> }> {
  const result = await runFtmPythonOptimizer(payload);
  if (!Array.isArray(result.routes)) {
    throw Object.assign(new Error("Python OR-Tools did not return vehicle routes."), { status: 502 });
  }
  return { ...result, routes: result.routes };
}

export async function POST(req: NextRequest) {
  let body: OptimizeRequest;
  try {
    body = (await req.json()) as OptimizeRequest;
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }
  const safeOrigin = isValidLatLng(body?.origin) ? body.origin : null;
  const safeDestination = isValidLatLng(body?.destination) ? body.destination : null;
  if (body?.stops !== undefined && !Array.isArray(body.stops)) {
    return NextResponse.json({ error: "stops must be an array when provided." }, { status: 400 });
  }
  const requestedStops = Array.isArray(body?.stops) ? body.stops : [];
  const safeStops = requestedStops.filter(isValidOptimizeStop);

  if (!safeOrigin || !safeDestination) {
    return NextResponse.json(
      { error: "origin and destination are required" },
      { status: 400 }
    );
  }
  if (safeStops.length !== requestedStops.length) {
    return NextResponse.json({ error: "Every selected stop must have valid coordinates, weight, and parcel event data." }, { status: 400 });
  }
  if (new Set(safeStops.map((stop) => stop.id)).size !== safeStops.length) {
    return NextResponse.json({ error: "Selected stop IDs must be unique." }, { status: 400 });
  }
  if (!hasCompleteParcelEventPairs(safeStops)) {
    return NextResponse.json(
      { error: "Every parcel route needs exactly one pickup and one delivery stop." },
      { status: 400 }
    );
  }
  if (
    (body.cargoWeightKg !== undefined
      && (typeof body.cargoWeightKg !== "number" || !Number.isFinite(body.cargoWeightKg) || body.cargoWeightKg < 0))
    || (body.vehicleCapacityKg !== undefined
      && (typeof body.vehicleCapacityKg !== "number" || !Number.isFinite(body.vehicleCapacityKg) || body.vehicleCapacityKg <= 0))
  ) {
    return NextResponse.json(
      { error: "Cargo weight must be non-negative and vehicle capacity must be positive." },
      { status: 400 }
    );
  }
  if (
    body.maxRouteDurationMin !== undefined
    && (typeof body.maxRouteDurationMin !== "number" || !Number.isFinite(body.maxRouteDurationMin) || body.maxRouteDurationMin <= 0)
  ) {
    return NextResponse.json(
      { error: "maxRouteDurationMin must be a positive number of minutes." },
      { status: 400 }
    );
  }
  const availableCaps = Array.isArray(body.availableVehicles)
    ? body.availableVehicles.map((v) => Number(v.capacityKg)).filter((c) => Number.isFinite(c) && c > 0)
    : [];
  const requestedVehicleCount = Math.max(1, Number(body.vehicleCount || body.availableVehicles?.length || 1));
  const totalFleetCapacity = availableCaps.length
    ? availableCaps.reduce((a, b) => a + b, 0)
    : body.vehicleCapacityKg !== undefined
      ? Number(body.vehicleCapacityKg) * requestedVehicleCount
      : null;

  if (
    body.cargoWeightKg !== undefined
    && totalFleetCapacity !== null
    && body.cargoWeightKg > totalFleetCapacity
  ) {
    return NextResponse.json(
      {
        error: `Cargo load (${body.cargoWeightKg} kg) exceeds vehicle capacity (${totalFleetCapacity} kg).`,
        infeasible: true,
        diagnostics: [`Cargo load ${body.cargoWeightKg} kg > total vehicle capacity ${totalFleetCapacity} kg.`],
      },
      { status: 400 }
    );
  }
  const routeLocations = [
    { label: "Origin", point: safeOrigin },
    { label: "Destination", point: safeDestination },
    ...safeStops.map((point: OptimizeStop) => ({ label: "Stop", point })),
  ];
  const outsideLocation = routeLocations.find(({ point }) =>
    !isWithinMetroManila(Number(point.lat), Number(point.lng))
  );
  if (outsideLocation) {
    return NextResponse.json({
      error: `${outsideLocation.label} must be inside Metro Manila.`,
    }, { status: 400 });
  }

  // Step 0: Calculate Driver Location -> First Pickup Point FIRST before the route plan
  const firstPickupLabel =
    (typeof body.originLabel === "string" && body.originLabel.trim())
    || "Pickup Point";
  const driverToPickup = await computeDriverToPickupLeg(
    body.driverLocation,
    safeOrigin,
    firstPickupLabel
  );

  const normalizedBody = {
    ...body,
    origin: safeOrigin,
    destination: safeDestination,
    stops: safeStops,
    ...(driverToPickup ? { driverToPickup } : {}),
  };

  if (safeStops.length === 0) {
    try {
      const directRoute = await fetchOsrmDirectRoute(safeOrigin, safeDestination);
      if (!directRoute) {
        return NextResponse.json({
          error: "Road-network routing is unavailable for this direct route. No distance, ETA, or route line was fabricated.",
          code: "ROAD_ROUTING_UNAVAILABLE",
        }, { status: 503 });
      }

      return NextResponse.json({
        costSource: "osrm",
        engine: "osrm-direct",
        directRoute: true,
        fallback: false,
        orderedStopIds: [],
        polyline: directRoute.polyline,
        legPolylines: directRoute.legPolylines,
        geometrySource: "osrm",
        distanceMi: directRoute.distanceMi,
        etaMinutes: directRoute.etaMinutes,
        baselineDistanceMi: directRoute.distanceMi,
        baselineEtaMinutes: directRoute.etaMinutes,
        distanceSavedMi: 0,
        fuelSavingsPct: 0,
        etaImprovementMin: 0,
        depot: safeOrigin,
        destination: safeDestination,
        ...(driverToPickup
          ? {
              driverToPickup,
              totalWithApproachDistanceMi: Number((directRoute.distanceMi + driverToPickup.distanceMi).toFixed(2)),
              totalWithApproachEtaMinutes: Math.round(directRoute.etaMinutes + driverToPickup.etaMinutes),
            }
          : {}),
      });
    } catch (error) {
      console.error("[optimize-route] Direct route calculation failed", error);
      return NextResponse.json({
        error: "Road-network routing failed for this direct route.",
        code: "ROAD_ROUTING_FAILED",
      }, { status: 502 });
    }
  }

  let result: OptimizeResponse;

  try {
    const costMatrices = await fetchOsrmCostMatrix(normalizedBody.origin, normalizedBody.destination, normalizedBody.stops);
    if (!costMatrices) {
      return NextResponse.json({
        error: "Road-network routing is unavailable. Optimization needs real OSRM road distances and travel times; try again when routing is available.",
        code: "ROAD_ROUTING_UNAVAILABLE",
      }, { status: 503 });
    }
    const costSource = "osrm";
    const solverPayload = {
      ...normalizedBody,
      distanceMatrix: costMatrices.distanceMatrix,
      durationMatrix: costMatrices.durationMatrix,
    };
    const selectedStopIds = normalizedBody.stops.map((stop) => stop.id);
    const hasEveryStopOnce = (
      candidate: OptimizeResponse & { routes: NonNullable<OptimizeResponse["routes"]> }
    ) => {
      const routeStopIds = candidate.routes.flatMap((route) => route.orderedStopIds || []);
      return candidate.orderedStopIds.length === selectedStopIds.length
        && new Set(candidate.orderedStopIds).size === selectedStopIds.length
        && candidate.orderedStopIds.every((id) => selectedStopIds.includes(id))
        && hasValidParcelEventOrder(normalizedBody.stops, candidate.orderedStopIds)
        && routeStopIds.length === selectedStopIds.length
        && new Set(routeStopIds).size === selectedStopIds.length
        && routeStopIds.every((id, index) => id === candidate.orderedStopIds[index]);
    };
    let solved: OptimizeResponse & { routes: NonNullable<OptimizeResponse["routes"]> };
    let fallbackReason: string | undefined;
    try {
      solved = await runOrTools(solverPayload);
      if (!hasEveryStopOnce(solved)) {
        throw Object.assign(new Error("OR-Tools did not return every selected stop exactly once."), { status: 502 });
      }
    } catch (error) {
      const failure = error as Error & { status?: number };
      const message = failure instanceof Error ? failure.message : String(error);
      const isInfeasibleOrInvalid = failure?.status === 400 || failure?.status === 422 || /could not find a feasible|exceeds|invalid time window|infeasible/i.test(message);
      if (isInfeasibleOrInvalid) {
        return NextResponse.json({
          error: message,
          infeasible: true,
          diagnostics: [message],
        }, { status: 422 });
      }
      if (normalizedBody.requireOrTools === true) {
        return NextResponse.json({
          error: "OR-Tools runtime is required and currently unavailable.",
          details: message,
          code: "ORTOOLS_UNAVAILABLE",
        }, { status: failure?.status || 503 });
      }
      fallbackReason = message;
      console.warn("[optimize-route] Using the local heuristic optimizer fallback (not OR-Tools).", fallbackReason);
      try {
        solved = solveHeuristic(normalizedBody.origin, normalizedBody.destination, normalizedBody.stops, {
          vehicleCount: normalizedBody.vehicleCount,
          availableVehicles: normalizedBody.availableVehicles,
          cargoWeightKg: normalizedBody.cargoWeightKg,
          vehicleCapacityKg: normalizedBody.vehicleCapacityKg,
          maxRouteDurationMin: normalizedBody.maxRouteDurationMin,
          fuelEfficiencyKmPerL: normalizedBody.fuelEfficiencyKmPerL,
          optimizationMode: normalizedBody.optimizationMode,
          distanceMatrix: costMatrices.distanceMatrix,
          durationMatrix: costMatrices.durationMatrix,
        });
      } catch (heuristicErr) {
        const hMsg = heuristicErr instanceof Error ? heuristicErr.message : String(heuristicErr);
        return NextResponse.json({
          error: hMsg,
          infeasible: true,
          diagnostics: [hMsg],
          fallbackReason,
        }, { status: 422 });
      }
    }
    if (!hasEveryStopOnce(solved)) {
      throw Object.assign(new Error("The local optimizer did not return every selected stop exactly once."), { status: 502 });
    }
    const stopIndex = new Map(normalizedBody.stops.map((stop, index) => [stop.id, index + 1]));
    const matrixRouteCost = (orderedIds: string[], matrix: number[][]) => {
      const indexes = [0, ...orderedIds.map((id) => stopIndex.get(id)!), normalizedBody.stops.length + 1];
      return indexes.slice(0, -1).reduce((total, from, index) => total + (matrix[from][indexes[index + 1]] ?? 0), 0);
    };
    const matrixObjectiveCost = (orderedIds: string[], matrix: number[][], scale: number) => {
      const indexes = [0, ...orderedIds.map((id) => stopIndex.get(id)!), normalizedBody.stops.length + 1];
      return indexes.slice(0, -1).reduce(
        (total, from, index) => total + Math.round(matrix[from][indexes[index + 1]] * scale),
        0
      );
    };
    const balancedCostScale = 1_000_000;
    const maxTimeArcCost = Math.max(
      1,
      ...costMatrices.durationMatrix.flatMap((row) => row.map((v) => Math.round(v * 60)))
    );
    const maxDistanceArcCost = Math.max(
      1,
      ...costMatrices.distanceMatrix.flatMap((row) => row.map((v) => Math.round(v * 1609.344)))
    );
    const scalarBalancedCost = (orderedIds: string[], distWeight: number, timeWeight: number) => {
      const indexes = [0, ...orderedIds.map((id) => stopIndex.get(id)!), normalizedBody.stops.length + 1];
      return indexes.slice(0, -1).reduce((total, from, idx) => {
        const to = indexes[idx + 1];
        const t = Math.round(costMatrices.durationMatrix[from][to] * 60);
        const d = Math.round(costMatrices.distanceMatrix[from][to] * 1609.344);
        const normT = Math.floor((t * balancedCostScale + Math.floor(maxTimeArcCost / 2)) / maxTimeArcCost);
        const normD = Math.floor((d * balancedCostScale + Math.floor(maxDistanceArcCost / 2)) / maxDistanceArcCost);
        return total + distWeight * normD + timeWeight * normT;
      }, 0);
    };
    const buildScheduleForOrder = (orderedIds: string[], shiftStartMin = 0) => {
      const stopsById = new Map(normalizedBody.stops.map((s) => [s.id, s]));
      const approachEtaMin = driverToPickup ? Math.round(driverToPickup.etaMinutes || 0) : 0;
      let prevNode = 0;
      let currentTime = shiftStartMin;
      let currentLoadKg = 0;
      let serviceTimeMinutes = 0;
      const schedule: StopScheduleItem[] = [];
      for (let i = 0; i < orderedIds.length; i += 1) {
        const id = orderedIds[i];
        const stop = stopsById.get(id)!;
        const node = stopIndex.get(id)!;
        const legDistKm = Number((costMatrices.distanceMatrix[prevNode][node] * 1.609344).toFixed(2));
        const legDurMin = Number(costMatrices.durationMatrix[prevNode][node].toFixed(1));
        let arrivalMin = currentTime + Math.round(legDurMin);
        if (stop.timeWindowStartMin != null && arrivalMin < stop.timeWindowStartMin) {
          arrivalMin = Math.round(stop.timeWindowStartMin);
        }
        const dwell = Math.max(0, Math.round(Number(stop.serviceTimeMinutes ?? 0)));
        const departureMin = arrivalMin + dwell;
        serviceTimeMinutes += dwell;
        const events = stop.parcelEvents ?? [];
        const deltaKg = events.length
          ? events.reduce((s, e) => s + (e.kind === "pickup" ? 1 : -1) * Number(e.weightKg ?? stop.weightKg ?? 0), 0)
          : Math.max(0, Number(stop.weightKg ?? 0) || 0);
        currentLoadKg = Math.max(0, Number((currentLoadKg + deltaKg).toFixed(2)));
        schedule.push({
          stopId: id,
          sequence: i + 1,
          arrivalMin: arrivalMin + approachEtaMin,
          departureMin: departureMin + approachEtaMin,
          serviceTimeMin: dwell,
          cumulativeLoadKg: currentLoadKg,
          distanceFromPrevKm: legDistKm,
          travelMinutesFromPrev: legDurMin,
        });
        currentTime = departureMin;
        prevNode = node;
      }
      const destNode = normalizedBody.stops.length + 1;
      return {
        schedule,
        serviceTimeMinutes,
        returnToDestinationKm: Number((costMatrices.distanceMatrix[prevNode][destNode] * 1.609344).toFixed(2)),
        returnToDestinationMin: Number(costMatrices.durationMatrix[prevNode][destNode].toFixed(1)),
      };
    };

    const rawBaselineStopIds = Array.isArray(body.baselineStopIds)
      ? body.baselineStopIds.filter((id): id is string => typeof id === "string")
      : null;
    const isValidBaselinePermutation = Boolean(
      rawBaselineStopIds
      && rawBaselineStopIds.length === selectedStopIds.length
      && new Set(rawBaselineStopIds).size === selectedStopIds.length
      && rawBaselineStopIds.every((id) => stopIndex.has(id))
    );
    const comparisonBaselineIds = isValidBaselinePermutation && rawBaselineStopIds
      ? rawBaselineStopIds
      : selectedStopIds;

    if (solved.routes.length === 1) {
      const submittedStopIds = normalizedBody.stops.map((stop) => stop.id);
      const baselineTimeCost = matrixObjectiveCost(submittedStopIds, costMatrices.durationMatrix, 60);
      const optimizedTimeCost = matrixObjectiveCost(solved.orderedStopIds, costMatrices.durationMatrix, 60);
      const baselineDistanceCost = matrixObjectiveCost(submittedStopIds, costMatrices.distanceMatrix, 1609.344);
      const optimizedDistanceCost = matrixObjectiveCost(solved.orderedStopIds, costMatrices.distanceMatrix, 1609.344);
      const optimizationMode = normalizedBody.optimizationMode || "fastest";
      const keepBaseline = optimizationMode === "balanced"
        ? scalarBalancedCost(solved.orderedStopIds, 1, 1) > scalarBalancedCost(submittedStopIds, 1, 1)
        : optimizationMode === "fuel"
          ? scalarBalancedCost(solved.orderedStopIds, 3, 1) > scalarBalancedCost(submittedStopIds, 3, 1)
          : optimizationMode === "shortest"
            ? optimizedDistanceCost > baselineDistanceCost
              || (optimizedDistanceCost === baselineDistanceCost && optimizedTimeCost > baselineTimeCost)
            : optimizedTimeCost > baselineTimeCost
              || (optimizedTimeCost === baselineTimeCost && optimizedDistanceCost > baselineDistanceCost);
      if (keepBaseline && hasValidParcelEventOrder(normalizedBody.stops, submittedStopIds)) {
        const submittedDistanceMi = matrixRouteCost(submittedStopIds, costMatrices.distanceMatrix);
        const submittedDurationMinutes = matrixRouteCost(submittedStopIds, costMatrices.durationMatrix);
        const rebuilt = buildScheduleForOrder(submittedStopIds);
        solved = {
          ...solved,
          orderedStopIds: submittedStopIds,
          routes: solved.routes.map((route) => ({
            ...route,
            orderedStopIds: submittedStopIds,
            distanceMi: submittedDistanceMi,
            etaMinutes: submittedDurationMinutes,
            serviceTimeMinutes: rebuilt.serviceTimeMinutes,
            returnToDestinationKm: rebuilt.returnToDestinationKm,
            returnToDestinationMin: rebuilt.returnToDestinationMin,
            stopSchedule: rebuilt.schedule,
          })),
        };
        console.warn("[optimize-route] Keeping the submitted stop order because the solver result scored worse.");
      } else if (keepBaseline) {
        console.warn("[optimize-route] Retaining the precedence-safe solver order instead of the submitted parcel order.");
      }
    }
    const orderedStops = solved.orderedStopIds.map((id) => {
      const stop = normalizedBody.stops.find((candidate) => candidate.id === id);
      if (!stop) throw Object.assign(new Error("OR-Tools returned an unknown stop ID."), { status: 502 });
      return stop;
    });

    const routeResults = await Promise.all(
      solved.routes.map(async (route) => {
        const routeStops = (route.orderedStopIds || [])
          .map((id) => normalizedBody.stops.find((s) => s.id === id))
          .filter((stop): stop is OptimizeStop => stop !== undefined)
          .map((stop) => ({ lat: stop.lat, lng: stop.lng }));

        const osrmGeometry = await fetchOsrmRouteGeometry(normalizedBody.origin, normalizedBody.destination, routeStops);
        return {
          ...route,
          polyline: osrmGeometry?.polyline ?? null,
          legPolylines: osrmGeometry?.legPolylines ?? null,
          geometrySource: osrmGeometry?.polyline ? ("osrm" as const) : null,
        };
      })
    );

    const allOrderedStopIds = solved.routes.flatMap((route) => route.orderedStopIds || []);

    const allOrderedStops = (allOrderedStopIds || [])
      .map((id) => normalizedBody.stops.find((s) => s.id === id))
      .filter((stop): stop is OptimizeStop => stop !== undefined)
      .map((stop) => ({ lat: stop.lat, lng: stop.lng }));

    const combinedGeometry =
      routeResults.length === 1
        ? {
            polyline: routeResults[0].polyline ?? null,
            legPolylines: routeResults[0].legPolylines ?? null,
          }
        : await fetchOsrmRouteGeometry(normalizedBody.origin, normalizedBody.destination, allOrderedStops);
    const polyline = combinedGeometry?.polyline ?? null;
    const legPolylines = combinedGeometry?.legPolylines ?? null;
    const matrixRouteTotal = (matrix: number[][]) => solved.routes.reduce(
      (total, route) => total + matrixRouteCost(route.orderedStopIds || [], matrix),
      0
    );
    const baselineRoadDistanceMi = matrixRouteCost(comparisonBaselineIds, costMatrices.distanceMatrix);
    const displayedRoadDistanceMi = matrixRouteTotal(costMatrices.distanceMatrix);
    const baselineRoadDurationMin = matrixRouteCost(comparisonBaselineIds, costMatrices.durationMatrix);
    const displayedRoadDurationMin = Math.max(...solved.routes.map((route) => matrixRouteCost(route.orderedStopIds || [], costMatrices.durationMatrix)));
    const baselineDistanceMi = baselineRoadDistanceMi;
    const selectedRoadDistanceMi = displayedRoadDistanceMi;
    const rawDistanceSavedMi = baselineDistanceMi - selectedRoadDistanceMi;
    const distanceSavedMi = Math.abs(rawDistanceSavedMi) < 1e-6 ? 0 : rawDistanceSavedMi;
    const requestedEfficiency = Number(body.fuelEfficiencyKmPerL);
    const vehicleId = typeof body.availableVehicles?.[0]?.id === "string"
      ? body.availableVehicles[0].id
      : null;
    const fuelEfficiencyKmPerL = Number.isFinite(requestedEfficiency) && requestedEfficiency > 0
      ? requestedEfficiency
      : null;
    const baselineFuelLiters = fuelEfficiencyKmPerL === null
      ? null
      : (baselineDistanceMi * 1.609344) / fuelEfficiencyKmPerL;
    const optimizedFuelLiters = fuelEfficiencyKmPerL === null
      ? null
      : (selectedRoadDistanceMi * 1.609344) / fuelEfficiencyKmPerL;
    const rawFuelSavedLiters = baselineFuelLiters === null || optimizedFuelLiters === null
      ? null
      : baselineFuelLiters - optimizedFuelLiters;
    const fuelSavedLiters = rawFuelSavedLiters === null
      ? null
      : Math.abs(rawFuelSavedLiters) < 1e-6
        ? 0
        : rawFuelSavedLiters;
    const baselineEtaMinutes = baselineRoadDurationMin;
    const etaImprovementMin = Math.max(0, Math.round(baselineRoadDurationMin - displayedRoadDurationMin));
    const fuelSavingsPct = computeFuelSavingsPct(baselineDistanceMi, selectedRoadDistanceMi);
    const stopsByIdForBaseline = new Map(normalizedBody.stops.map((stop) => [stop.id, stop]));
    const baselineRoute = {
      orderedStopIds: comparisonBaselineIds,
      stops: comparisonBaselineIds
        .map((id) => stopsByIdForBaseline.get(id))
        .filter((stop): stop is OptimizeStop => stop !== undefined)
        .map((stop) => ({ id: stop.id, name: stop.name || stop.label || stop.id, lat: stop.lat, lng: stop.lng })),
      distanceMi: baselineDistanceMi,
      durationMinutes: baselineRoadDurationMin,
    };
    const optimizedRoute = {
      orderedStopIds: solved.orderedStopIds,
      stops: orderedStops.map((stop: OptimizeStop & { name?: string; label?: string }) => {
        return { id: stop.id, name: stop.name || stop.label || stop.id, lat: stop.lat, lng: stop.lng };
      }),
      distanceMi: selectedRoadDistanceMi,
      durationMinutes: displayedRoadDurationMin,
      polyline,
    };

    console.info("[optimize-route] Route comparison", {
      costSource,
      vehicleId,
      stopCount: selectedStopIds.length,
      optimizedOrderChanged: solved.orderedStopIds.some((id, index) => id !== selectedStopIds[index]),
      baselineDistanceMi,
      optimizedDistanceMi: selectedRoadDistanceMi,
      baselineDurationMinutes: baselineRoadDurationMin,
      optimizedDurationMinutes: displayedRoadDurationMin,
      distanceSavedMi,
      fuelEfficiencyKmPerL,
      baselineFuelLiters,
      optimizedFuelLiters,
      fuelSavedLiters,
    });

    result = {
      costSource,
      orderedStopIds: solved.orderedStopIds,
      routes: routeResults,
      vehicleId,
      polyline,
      legPolylines,
      distanceMi: selectedRoadDistanceMi,
      etaMinutes: displayedRoadDurationMin,
      baselineRoute,
      optimizedRoute,
      depot: normalizedBody.origin,
      destination: normalizedBody.destination,
      fuelSavingsPct,
      distanceSavedMi,
      fuelEfficiencyKmPerL,
      baselineFuelLiters,
      optimizedFuelLiters,
      fuelSavedLiters,
      geometrySource: polyline ? "osrm" : null,
      etaImprovementMin,
      baselineDistanceMi,
      baselineEtaMinutes,
      engine: solved.engine,
      isOrToolsOptimized: solved.engine === "or-tools",
      solverMetadata: solved.solverMetadata,
      vehiclesUsed: solved.vehiclesUsed ?? routeResults.length,
      fleetUtilizationPct: solved.fleetUtilizationPct ?? null,
      fallback: solved.engine !== "or-tools",
      fallbackReason: fallbackReason || undefined,
      ...(driverToPickup
        ? {
            driverToPickup,
            totalWithApproachDistanceMi: Number((selectedRoadDistanceMi + driverToPickup.distanceMi).toFixed(2)),
            totalWithApproachEtaMinutes: Math.round(displayedRoadDurationMin + driverToPickup.etaMinutes),
          }
        : {}),
    };
  } catch (err) {
    const failure = err as Error & { status?: number; details?: unknown; upstreamStatus?: number };
    const status = failure.status || 502;
    console.error("[optimize-route] Route optimization failed", {
      message: failure.message || String(err),
      status,
      upstreamStatus: failure.upstreamStatus,
      details: failure.details,
    });
    return NextResponse.json({
      error: "OR-Tools optimization failed.",
      details: failure.message || "The Python OR-Tools request failed.",
      upstreamStatus: failure.upstreamStatus,
    }, { status });
  }

  return NextResponse.json(result);
}
