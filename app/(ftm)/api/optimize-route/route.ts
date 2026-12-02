import { NextRequest, NextResponse } from "next/server";
import {
  hasCompleteParcelEventPairs,
  hasValidParcelEventOrder,
  OptimizeRequest,
  OptimizeResponse,
  OptimizeStop,
} from "../../lib/optimize";
import { solveHeuristic } from "../../lib/heuristicSolver";
import { isWithinMetroManila } from "../../lib/metroManilaGeo";
import { runFtmPythonOptimizer } from "../../lib/server/ftmPythonOptimizer";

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
  return typeof stop.id === "string"
    && Boolean(stop.id.trim())
    && isValidLatLng(value)
    && (
      stop.weightKg === undefined
      || (typeof stop.weightKg === "number" && Number.isFinite(stop.weightKg) && stop.weightKg >= 0)
    )
    && (
      stop.parcelEvents === undefined
      || (Array.isArray(stop.parcelEvents) && stop.parcelEvents.every(isValidParcelEvent))
    );
}

async function fetchOsrmPolyline(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
  stops: Array<{ lat: number; lng: number }>
): Promise<Array<{ lat: number; lng: number }> | null> {
  try {
    const safeStops = stops.filter((stop) => isValidLatLng(stop));
    const coords = [
      [origin.lng, origin.lat],
      ...safeStops.map((stop) => [stop.lng, stop.lat]),
      [destination.lng, destination.lat],
    ].filter(([lng, lat]) => Number.isFinite(lng) && Number.isFinite(lat) && !(lat === 0 && lng === 0));

    if (coords.length < 2) return null;

    const url = new URL("https://router.project-osrm.org/route/v1/driving/" + coords.map((coord) => coord.join(",")).join(";"));
    url.searchParams.set("geometries", "geojson");
    url.searchParams.set("overview", "full");
    url.searchParams.set("steps", "false");

    const res = await fetch(url.toString(), {
      headers: {
        Accept: "application/json",
      },
      cache: "no-store",
    });

    if (!res.ok) return null;

    const json = await res.json();
    const geometry = json?.routes?.[0]?.geometry;
    if (!geometry || geometry.type !== "LineString") return null;

    return geometry.coordinates.map(([lng, lat]: [number, number]) => ({ lat, lng }));
  } catch {
    return null;
  }
}

async function fetchOsrmDirectRoute(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number }
): Promise<{
  distanceMi: number;
  etaMinutes: number;
  polyline: Array<{ lat: number; lng: number }>;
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
      url.searchParams.set("steps", "false");
      const response = await fetch(url, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(9000),
      });
      if (!response.ok) continue;

      const result = await response.json();
      const route = result?.routes?.[0];
      const routeCoordinates = route?.geometry?.coordinates;
      if (
        result?.code !== "Ok"
        || typeof route?.distance !== "number"
        || !Number.isFinite(route.distance)
        || route.distance < 0
        || typeof route?.duration !== "number"
        || !Number.isFinite(route.duration)
        || route.duration < 0
        || route?.geometry?.type !== "LineString"
        || !Array.isArray(routeCoordinates)
        || routeCoordinates.length < 2
      ) continue;

      const polyline = routeCoordinates.flatMap((coordinate: unknown) => {
        if (!Array.isArray(coordinate) || coordinate.length < 2) return [];
        const [lng, lat] = coordinate;
        return typeof lat === "number" && Number.isFinite(lat)
          && typeof lng === "number" && Number.isFinite(lng)
          ? [{ lat, lng }]
          : [];
      });
      if (polyline.length < 2) continue;

      return {
        distanceMi: route.distance / 1609.344,
        etaMinutes: route.duration / 60,
        polyline,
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

async function fetchOsrmCostMatrix(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
  stops: Array<{ lat: number; lng: number }>
): Promise<{ distanceMatrix: number[][]; durationMatrix: number[][] } | null> {
  const points = [origin, ...stops, destination];
  const coordinates = points.map((point) => `${point.lng},${point.lat}`).join(";");
  const tableEndpoints = [
    "https://router.project-osrm.org/table/v1/driving/",
    "https://routing.openstreetmap.de/routed-car/table/v1/driving/",
  ];

  for (const endpoint of tableEndpoints) {
    const url = new URL(`${endpoint}${coordinates}`);
    url.searchParams.set("annotations", "distance,duration");

    try {
      const response = await fetch(url, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(7000),
      });
      const responseText = await response.text();
      if (!response.ok) {
        console.warn("[optimize-route] OSRM table endpoint failed", {
          endpoint,
          status: response.status,
          details: responseText.slice(0, 1000),
        });
        continue;
      }

      const result = JSON.parse(responseText);
      if (result.code !== "Ok" || !Array.isArray(result.distances) || !Array.isArray(result.durations)) {
        console.warn("[optimize-route] OSRM returned an invalid cost matrix", {
          endpoint,
          code: result.code,
          details: responseText.slice(0, 1000),
        });
        continue;
      }

      const validMatrix = (matrix: unknown[]) => matrix.length === points.length
        && matrix.every((row) => Array.isArray(row)
          && row.length === points.length
          && row.every((value) => typeof value === "number" && Number.isFinite(value) && value >= 0));
      if (!validMatrix(result.distances) || !validMatrix(result.durations)) {
        console.warn("[optimize-route] OSRM returned null, negative, or non-finite matrix costs", { endpoint });
        continue;
      }
      const distanceMatrix = result.distances.map((row: number[]) => row.map((value) => value / 1609.344));
      const durationMatrix = result.durations.map((row: number[]) => row.map((value) => value / 60));
      return { distanceMatrix, durationMatrix };
    } catch (error) {
      console.warn("[optimize-route] OSRM table endpoint failed", {
        endpoint,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return null;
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
    body.vehicleCount === 1
    && body.cargoWeightKg !== undefined
    && body.vehicleCapacityKg !== undefined
    && body.cargoWeightKg > body.vehicleCapacityKg
  ) {
    return NextResponse.json(
      { error: `Cargo load (${body.cargoWeightKg} kg) exceeds vehicle capacity (${body.vehicleCapacityKg} kg).` },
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

  const normalizedBody = {
    ...body,
    origin: safeOrigin,
    destination: safeDestination,
    stops: safeStops,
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
      fallbackReason = error instanceof Error ? error.message : String(error);
      console.warn("[optimize-route] Using the local heuristic optimizer.", fallbackReason);
      solved = solveHeuristic(normalizedBody.origin, normalizedBody.destination, normalizedBody.stops, {
        vehicleCount: normalizedBody.vehicleCount,
        availableVehicles: normalizedBody.availableVehicles,
        cargoWeightKg: normalizedBody.cargoWeightKg,
        vehicleCapacityKg: normalizedBody.vehicleCapacityKg,
        fuelEfficiencyKmPerL: normalizedBody.fuelEfficiencyKmPerL,
        optimizationMode: normalizedBody.optimizationMode,
        distanceMatrix: costMatrices.distanceMatrix,
        durationMatrix: costMatrices.durationMatrix,
      });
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
    if (solved.routes.length === 1) {
      const baselineStopIds = normalizedBody.stops.map((stop) => stop.id);
      const baselineTimeCost = matrixObjectiveCost(baselineStopIds, costMatrices.durationMatrix, 60);
      const optimizedTimeCost = matrixObjectiveCost(solved.orderedStopIds, costMatrices.durationMatrix, 60);
      const baselineDistanceCost = matrixObjectiveCost(baselineStopIds, costMatrices.distanceMatrix, 1609.344);
      const optimizedDistanceCost = matrixObjectiveCost(solved.orderedStopIds, costMatrices.distanceMatrix, 1609.344);
      const optimizationMode = normalizedBody.optimizationMode || "fastest";
      const keepBaseline = optimizationMode === "balanced"
        ? optimizedTimeCost > baselineTimeCost || optimizedDistanceCost > baselineDistanceCost
        : optimizationMode === "shortest" || optimizationMode === "fuel"
          ? optimizedDistanceCost > baselineDistanceCost
            || (optimizedDistanceCost === baselineDistanceCost && optimizedTimeCost > baselineTimeCost)
          : optimizedTimeCost > baselineTimeCost
            || (optimizedTimeCost === baselineTimeCost && optimizedDistanceCost > baselineDistanceCost);
      if (keepBaseline && hasValidParcelEventOrder(normalizedBody.stops, baselineStopIds)) {
        const baselineDistanceMi = matrixRouteCost(baselineStopIds, costMatrices.distanceMatrix);
        const baselineDurationMinutes = matrixRouteCost(baselineStopIds, costMatrices.durationMatrix);
        solved = {
          ...solved,
          orderedStopIds: baselineStopIds,
          routes: solved.routes.map((route) => ({
            ...route,
            orderedStopIds: baselineStopIds,
            distanceMi: baselineDistanceMi,
            etaMinutes: baselineDurationMinutes,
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

        const osrmRoutePolyline = await fetchOsrmPolyline(normalizedBody.origin, normalizedBody.destination, routeStops);
        return {
          ...route,
          polyline: osrmRoutePolyline,
        };
      })
    );

    const allOrderedStopIds = solved.routes.flatMap((route) => route.orderedStopIds || []);

    const allOrderedStops = (allOrderedStopIds || [])
      .map((id) => normalizedBody.stops.find((s) => s.id === id))
      .filter((stop): stop is OptimizeStop => stop !== undefined)
      .map((stop) => ({ lat: stop.lat, lng: stop.lng }));

    const polyline = await fetchOsrmPolyline(normalizedBody.origin, normalizedBody.destination, allOrderedStops);
    const matrixRouteTotal = (matrix: number[][]) => solved.routes.reduce(
      (total, route) => total + matrixRouteCost(route.orderedStopIds || [], matrix),
      0
    );
    const baselineRoadDistanceMi = matrixRouteCost(normalizedBody.stops.map((stop) => stop.id), costMatrices.distanceMatrix);
    const displayedRoadDistanceMi = matrixRouteTotal(costMatrices.distanceMatrix);
    const baselineRoadDurationMin = matrixRouteCost(normalizedBody.stops.map((stop) => stop.id), costMatrices.durationMatrix);
    const displayedRoadDurationMin = Math.max(...solved.routes.map((route) => matrixRouteCost(route.orderedStopIds || [], costMatrices.durationMatrix)));
    const baselineDistanceMi = baselineRoadDistanceMi;
    const selectedRoadDistanceMi = displayedRoadDistanceMi;
    const distanceSavedMi = baselineDistanceMi - selectedRoadDistanceMi;
    const requestedEfficiency = Number(body.fuelEfficiencyKmPerL);
    const vehicleId = typeof body.availableVehicles?.[0]?.id === "string"
      ? body.availableVehicles[0].id
      : null;
    const fuelEfficiencyKmPerL = Number.isFinite(requestedEfficiency) && requestedEfficiency > 0
      ? requestedEfficiency
      : null;
    const baselineFuelLiters = fuelEfficiencyKmPerL === null
      ? null
      : baselineDistanceMi * 1.609344 / fuelEfficiencyKmPerL;
    const optimizedFuelLiters = fuelEfficiencyKmPerL === null
      ? null
      : selectedRoadDistanceMi * 1.609344 / fuelEfficiencyKmPerL;
    const fuelSavedLiters = baselineFuelLiters === null || optimizedFuelLiters === null
      ? null
      : baselineFuelLiters - optimizedFuelLiters;
    const baselineEtaMinutes = baselineRoadDurationMin;
    const baselineDisplayEtaMinutes = Math.round(baselineRoadDurationMin);
    const selectedRoadEtaMinutes = Math.round(displayedRoadDurationMin);
    const fuelSavingsPct = computeFuelSavingsPct(baselineDistanceMi, selectedRoadDistanceMi);
    const baselineRoute = {
      orderedStopIds: selectedStopIds,
      stops: normalizedBody.stops.map((stop) => ({ id: stop.id, name: stop.name || stop.label || stop.id, lat: stop.lat, lng: stop.lng })),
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
      etaImprovementMin: Math.max(0, baselineDisplayEtaMinutes - selectedRoadEtaMinutes),
      baselineDistanceMi,
      baselineEtaMinutes,
      engine: solved.engine,
      fallback: solved.engine === "heuristic-fallback",
      fallbackReason: fallbackReason || undefined,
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
