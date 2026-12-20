import {
  hasCompleteParcelEventPairs,
  hasValidParcelEventOrder,
} from "./optimize";
import type {
  LatLng,
  OptimizeRequest,
  OptimizeResponse,
  OptimizeStop,
  StopScheduleItem,
  VehicleRouteResult,
} from "./optimize";

type HeuristicOptions = Pick<
  OptimizeRequest,
  | "vehicleCount"
  | "availableVehicles"
  | "cargoWeightKg"
  | "vehicleCapacityKg"
  | "maxRouteDurationMin"
  | "distanceMatrix"
  | "durationMatrix"
  | "fuelEfficiencyKmPerL"
  | "optimizationMode"
>;
type CostMatrices = { distanceMatrix: number[][]; durationMatrix: number[][] };
type RouteMetrics = { distanceMi: number; etaMinutes: number };

function haversineMiles(from: LatLng, to: LatLng) {
  const radians = Math.PI / 180;
  const latitudeDelta = (to.lat - from.lat) * radians;
  const longitudeDelta = (to.lng - from.lng) * radians;
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(from.lat * radians) *
      Math.cos(to.lat * radians) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 2 * 3958.7613 * Math.asin(Math.sqrt(Math.min(1, haversine)));
}

function estimateCostMatrices(points: LatLng[]): CostMatrices {
  const distanceMatrix = points.map((from, fromIndex) =>
    points.map((to, toIndex) => {
      if (fromIndex === toIndex) return 0;
      return haversineMiles(from, to) * 1.3;
    })
  );
  const durationMatrix = distanceMatrix.map((row) =>
    row.map((distanceMiles) => (distanceMiles * 60) / 30)
  );
  return { distanceMatrix, durationMatrix };
}

function isValidMatrix(matrix: number[][], size: number) {
  return (
    matrix.length === size &&
    matrix.every(
      (row) =>
        row.length === size &&
        row.every((value) => Number.isFinite(value) && value >= 0)
    )
  );
}

function getCostMatrices(
  points: LatLng[],
  options?: HeuristicOptions
): CostMatrices {
  const distanceMatrix = options?.distanceMatrix;
  const durationMatrix = options?.durationMatrix;
  if ((distanceMatrix === undefined) !== (durationMatrix === undefined)) {
    throw new Error("Distance and duration matrices must be supplied together.");
  }
  if (distanceMatrix === undefined || durationMatrix === undefined) {
    return estimateCostMatrices(points);
  }
  if (
    !isValidMatrix(distanceMatrix, points.length) ||
    !isValidMatrix(durationMatrix, points.length)
  ) {
    throw new Error("The optimizer cost matrices are invalid.");
  }
  return { distanceMatrix, durationMatrix };
}

function stopWeightDeltaKg(stop: OptimizeStop): number {
  const events = stop.parcelEvents ?? [];
  if (events.length > 0) {
    return events.reduce(
      (sum, event) =>
        sum + (event.kind === "pickup" ? 1 : -1) * Number(event.weightKg ?? stop.weightKg ?? 0),
      0
    );
  }
  return Math.max(0, Number(stop.weightKg ?? 0) || 0);
}

function evaluateRouteSchedule(
  orderedStopIds: string[],
  stopsById: Map<string, OptimizeStop>,
  stopIndex: Map<string, number>,
  distanceMatrix: number[][],
  durationMatrix: number[][],
  destinationIndex: number,
  shiftStartMin = 0,
  maxRouteDurationMin?: number
): {
  schedule: StopScheduleItem[];
  serviceTimeMinutes: number;
  totalEndMin: number;
  returnToDestinationKm: number;
  returnToDestinationMin: number;
  peakLoadKg: number;
  feasible: boolean;
  reason?: string;
} {
  let currentNode = 0;
  let currentTime = shiftStartMin;
  let currentLoadKg = 0;
  let peakLoadKg = 0;
  let serviceTimeMinutes = 0;
  const schedule: StopScheduleItem[] = [];

  for (let seqIdx = 0; seqIdx < orderedStopIds.length; seqIdx++) {
    const id = orderedStopIds[seqIdx];
    const stop = stopsById.get(id)!;
    const node = stopIndex.get(id)!;
    const travelExactMin = Number(durationMatrix[currentNode][node] ?? 0);
    const travel = Math.round(travelExactMin);
    const distanceFromPrevKm = Number(((distanceMatrix[currentNode][node] ?? 0) * 1.609344).toFixed(2));
    const travelMinutesFromPrev = Number(travelExactMin.toFixed(1));
    let arrivalMin = currentTime + travel;
    const twStart = stop.timeWindowStartMin != null ? Number(stop.timeWindowStartMin) : null;
    const twEnd = stop.timeWindowEndMin != null ? Number(stop.timeWindowEndMin) : null;

    if (twStart != null && arrivalMin < twStart) {
      arrivalMin = twStart;
    }
    if (twEnd != null && arrivalMin > twEnd) {
      return {
        schedule,
        serviceTimeMinutes,
        totalEndMin: arrivalMin,
        returnToDestinationKm: 0,
        returnToDestinationMin: 0,
        peakLoadKg,
        feasible: false,
        reason: `Arrival (${arrivalMin} min) exceeds time window end (${twEnd} min) at stop '${stop.name || stop.id}'.`,
      };
    }

    const dwell = Math.max(0, Math.round(Number(stop.serviceTimeMinutes ?? 0)));
    const departureMin = arrivalMin + dwell;
    serviceTimeMinutes += dwell;
    currentLoadKg = Math.max(0, Number((currentLoadKg + stopWeightDeltaKg(stop)).toFixed(2)));
    peakLoadKg = Math.max(peakLoadKg, currentLoadKg);

    schedule.push({
      stopId: id,
      sequence: seqIdx + 1,
      arrivalMin,
      departureMin,
      serviceTimeMin: dwell,
      cumulativeLoadKg: currentLoadKg,
      distanceFromPrevKm,
      travelMinutesFromPrev,
    });

    currentTime = departureMin;
    currentNode = node;
  }

  const returnToDestinationKm = Number(((distanceMatrix[currentNode][destinationIndex] ?? 0) * 1.609344).toFixed(2));
  const returnToDestinationMin = Number(Number(durationMatrix[currentNode][destinationIndex] ?? 0).toFixed(1));
  const returnTravel = Math.round(returnToDestinationMin);
  const totalEndMin = currentTime + returnTravel;
  if (maxRouteDurationMin != null && totalEndMin - shiftStartMin > maxRouteDurationMin) {
    return {
      schedule,
      serviceTimeMinutes,
      totalEndMin,
      returnToDestinationKm,
      returnToDestinationMin,
      peakLoadKg,
      feasible: false,
      reason: `Route duration (${totalEndMin - shiftStartMin} min) exceeds maximum allowed (${maxRouteDurationMin} min).`,
    };
  }

  return {
    schedule,
    serviceTimeMinutes,
    totalEndMin,
    returnToDestinationKm,
    returnToDestinationMin,
    peakLoadKg,
    feasible: true,
  };
}

export function solveHeuristic(
  origin: LatLng,
  destination: LatLng,
  stops: OptimizeStop[],
  options?: HeuristicOptions
): OptimizeResponse & { routes: VehicleRouteResult[] } {
  if (!stops.length) throw new Error("At least one route stop is required.");
  if (new Set(stops.map((stop) => stop.id)).size !== stops.length) {
    throw new Error("Route stop IDs must be unique.");
  }
  if (!hasCompleteParcelEventPairs(stops)) {
    throw new Error("Every parcel route needs exactly one pickup and one delivery stop.");
  }

  const points = [origin, ...stops, destination];
  const { distanceMatrix, durationMatrix } = getCostMatrices(points, options);
  const stopIndex = new Map(stops.map((stop, index) => [stop.id, index + 1]));
  const stopsById = new Map(stops.map((stop) => [stop.id, stop]));
  const destinationIndex = points.length - 1;
  const baselineStopIds = stops.map((stop) => stop.id);

  const routeMetrics = (orderedStopIds: string[]): RouteMetrics => {
    const indexes = [
      0,
      ...orderedStopIds.map((id) => {
        const index = stopIndex.get(id);
        if (index === undefined) throw new Error(`Unknown route stop ID: ${id}`);
        return index;
      }),
      destinationIndex,
    ];
    return indexes.slice(0, -1).reduce(
      (metrics, from, index) => ({
        distanceMi: metrics.distanceMi + distanceMatrix[from][indexes[index + 1]],
        etaMinutes: metrics.etaMinutes + durationMatrix[from][indexes[index + 1]],
      }),
      { distanceMi: 0, etaMinutes: 0 }
    );
  };

  const baselineMetrics = routeMetrics(baselineStopIds);
  const mode = options?.optimizationMode || "fastest";
  const distanceScale = Math.max(baselineMetrics.distanceMi, 1);
  const durationScale = Math.max(baselineMetrics.etaMinutes, 1);
  const objective = (metrics: RouteMetrics) => {
    if (mode === "shortest") return metrics.distanceMi;
    if (mode === "fuel") {
      return 0.75 * (metrics.distanceMi / distanceScale) + 0.25 * (metrics.etaMinutes / durationScale);
    }
    if (mode === "balanced") {
      return metrics.distanceMi / distanceScale + metrics.etaMinutes / durationScale;
    }
    return metrics.etaMinutes;
  };
  const edgeObjective = (from: number, to: number) =>
    objective({
      distanceMi: distanceMatrix[from][to],
      etaMinutes: durationMatrix[from][to],
    });

  const vehicleCountInput = options?.vehicleCount ?? 1;
  const requestedVehicleCount = Number.isFinite(vehicleCountInput)
    ? Math.floor(vehicleCountInput)
    : 1;
  const vehicleCount = Math.min(stops.length, Math.max(1, requestedVehicleCount));

  const cargoWeightKg = Number(options?.cargoWeightKg);
  const configuredCapacities = Array.from({ length: vehicleCount }, (_, idx) => {
    const cap = Number(options?.availableVehicles?.[idx]?.capacityKg ?? options?.vehicleCapacityKg);
    return Number.isFinite(cap) && cap > 0 ? cap : null;
  });
  const totalFleetCapacity = configuredCapacities.every((c) => c != null)
    ? configuredCapacities.reduce((sum, c) => sum + Number(c), 0)
    : null;

  if (
    Number.isFinite(cargoWeightKg) &&
    cargoWeightKg > 0 &&
    totalFleetCapacity != null &&
    cargoWeightKg > totalFleetCapacity
  ) {
    throw new Error(
      `Cargo load (${cargoWeightKg} kg) exceeds vehicle capacity (${totalFleetCapacity} kg).`
    );
  }

  // Nearest-neighbor constructive heuristic respecting parcel pickup->delivery precedence & time windows
  const remaining = new Set(stops.map((stop) => stop.id));
  const nearestNeighborOrder: string[] = [];
  const pickedUpParcels = new Set<string>();
  let currentIndex = 0;

  while (remaining.size) {
    let nearestId: string | null = null;
    let nearestIndex = -1;
    let nearestScore = Number.POSITIVE_INFINITY;

    for (const stop of stops) {
      if (!remaining.has(stop.id)) continue;
      const eligible = (stop.parcelEvents ?? []).every(
        (event) => event.kind !== "delivery" || pickedUpParcels.has(event.parcelId)
      );
      if (!eligible) continue;
      const candidateIndex = stopIndex.get(stop.id)!;
      const baseCost = edgeObjective(currentIndex, candidateIndex);
      const twPenalty = stop.timeWindowEndMin != null ? Number(stop.timeWindowEndMin) * 0.001 : 0;
      const score = baseCost + twPenalty;
      if (score < nearestScore) {
        nearestId = stop.id;
        nearestIndex = candidateIndex;
        nearestScore = score;
      }
    }
    if (nearestId === null) throw new Error("Unable to order every route stop.");
    nearestNeighborOrder.push(nearestId);
    remaining.delete(nearestId);
    for (const event of stops[nearestIndex - 1].parcelEvents ?? []) {
      if (event.kind === "pickup") pickedUpParcels.add(event.parcelId);
    }
    currentIndex = nearestIndex;
  }

  if (!hasValidParcelEventOrder(stops, nearestNeighborOrder)) {
    throw new Error("Parcel pickup stops must appear before their corresponding delivery stops.");
  }

  // Partition across requested vehicles while keeping coupled parcel pickup/delivery stops together
  const routeOrders = Array.from({ length: vehicleCount }, () => [] as string[]);
  if (vehicleCount === 1) {
    routeOrders[0] = nearestNeighborOrder;
  } else {
    const parcelToVehicle = new Map<string, number>();
    let rr = 0;
    for (const stopId of nearestNeighborOrder) {
      const stop = stopsById.get(stopId)!;
      const linkedParcel = (stop.parcelEvents ?? [])
        .map((ev) => parcelToVehicle.get(ev.parcelId))
        .find((v) => v !== undefined);
      const chosenVehicle = linkedParcel !== undefined ? linkedParcel : rr++ % vehicleCount;
      routeOrders[chosenVehicle].push(stopId);
      for (const ev of stop.parcelEvents ?? []) {
        parcelToVehicle.set(ev.parcelId, chosenVehicle);
      }
    }
  }

  const improveRoute = (initialOrder: string[]) => {
    if (initialOrder.length <= 1) return initialOrder;
    let order = initialOrder;
    const subsetStops = order.map((id) => stopsById.get(id)!);
    const maxPasses = Math.min(20, order.length);
    for (let pass = 0; pass < maxPasses; pass++) {
      let bestOrder = order;
      let bestCost = objective(routeMetrics(order));
      for (let start = 0; start < order.length - 1; start++) {
        for (let end = start + 1; end < order.length; end++) {
          const candidate = [
            ...order.slice(0, start),
            ...order.slice(start, end + 1).reverse(),
            ...order.slice(end + 1),
          ];
          if (!hasValidParcelEventOrder(subsetStops, candidate)) continue;
          const evalRes = evaluateRouteSchedule(
            candidate,
            stopsById,
            stopIndex,
            distanceMatrix,
            durationMatrix,
            destinationIndex,
            0,
            options?.maxRouteDurationMin
          );
          if (!evalRes.feasible) continue;
          const candidateCost = objective(routeMetrics(candidate));
          if (candidateCost < bestCost - 1e-9) {
            bestCost = candidateCost;
            bestOrder = candidate;
          }
        }
      }
      if (bestOrder === order) break;
      order = bestOrder;
    }
    return order;
  };

  const optimizedOrders = routeOrders.map(improveRoute).filter((arr) => arr.length > 0);
  const utilizationValues: number[] = [];

  const routes: VehicleRouteResult[] = optimizedOrders.map((orderedStopIds, index) => {
    const metrics = routeMetrics(orderedStopIds);
    const orderedStops = orderedStopIds.map((id) => stopsById.get(id)!);
    const vehCfg = options?.availableVehicles?.[index];
    const capKg = Number(vehCfg?.capacityKg ?? options?.vehicleCapacityKg) || null;
    const evalRes = evaluateRouteSchedule(
      orderedStopIds,
      stopsById,
      stopIndex,
      distanceMatrix,
      durationMatrix,
      destinationIndex,
      Number(vehCfg?.shiftStartMin ?? 0),
      options?.maxRouteDurationMin
    );
    if (!evalRes.feasible) {
      throw new Error(evalRes.reason || "Route violates time window or duration limits.");
    }
    const positiveLoad = orderedStops.reduce((s, st) => s + Math.max(0, stopWeightDeltaKg(st)), 0);
    const effectiveLoadKg = Number(Math.max(evalRes.peakLoadKg, positiveLoad).toFixed(2));
    if (capKg && effectiveLoadKg > capKg + 1e-6) {
      throw new Error(
        `Assigned load (${effectiveLoadKg} kg) for ${vehCfg?.id || `vehicle-${index + 1}`} exceeds capacity (${capKg} kg).`
      );
    }
    const utilPct = capKg ? Number(Math.min(100, (effectiveLoadKg / capKg) * 100).toFixed(1)) : null;
    if (utilPct != null) utilizationValues.push(utilPct);

    return {
      vehicleId: vehCfg?.id ?? `vehicle-${index + 1}`,
      orderedStopIds,
      polyline: [origin, ...orderedStops, destination],
      distanceMi: Number(metrics.distanceMi.toFixed(2)),
      etaMinutes: Math.round(metrics.etaMinutes),
      serviceTimeMinutes: evalRes.serviceTimeMinutes,
      returnToDestinationKm: evalRes.returnToDestinationKm,
      returnToDestinationMin: evalRes.returnToDestinationMin,
      loadKg: effectiveLoadKg,
      capacityKg: capKg,
      utilizationPct: utilPct,
      stopSchedule: evalRes.schedule,
    };
  });

  const orderedStopIds = optimizedOrders.flat();
  const totalDistanceMi = Number(
    routes.reduce((total, route) => total + route.distanceMi, 0).toFixed(2)
  );
  const etaMinutes = Math.round(Math.max(...routes.map((route) => route.etaMinutes)));
  const fuelEfficiencyKmPerL = Number(
    options?.fuelEfficiencyKmPerL ?? options?.availableVehicles?.[0]?.fuelEfficiencyKmPerL
  );
  const validFuelEfficiency = Number.isFinite(fuelEfficiencyKmPerL) && fuelEfficiencyKmPerL > 0
    ? fuelEfficiencyKmPerL
    : null;
  const baselineFuelLiters = validFuelEfficiency === null
    ? null
    : (baselineMetrics.distanceMi * 1.609344) / validFuelEfficiency;
  const optimizedFuelLiters = validFuelEfficiency === null
    ? null
    : (totalDistanceMi * 1.609344) / validFuelEfficiency;
  const fleetUtil = utilizationValues.length
    ? Number((utilizationValues.reduce((a, b) => a + b, 0) / utilizationValues.length).toFixed(1))
    : null;

  return {
    orderedStopIds,
    routes,
    polyline: [origin, ...orderedStopIds.map((id) => stopsById.get(id)!), destination],
    distanceMi: totalDistanceMi,
    etaMinutes,
    baselineDistanceMi: baselineMetrics.distanceMi,
    baselineEtaMinutes: baselineMetrics.etaMinutes,
    distanceSavedMi: baselineMetrics.distanceMi - totalDistanceMi,
    fuelEfficiencyKmPerL: validFuelEfficiency,
    baselineFuelLiters,
    optimizedFuelLiters,
    fuelSavedLiters:
      baselineFuelLiters === null || optimizedFuelLiters === null
        ? null
        : baselineFuelLiters - optimizedFuelLiters,
    fuelSavingsPct:
      baselineMetrics.distanceMi > 0
        ? ((baselineMetrics.distanceMi - totalDistanceMi) / baselineMetrics.distanceMi) * 100
        : 0,
    etaImprovementMin: Math.max(0, Math.round(baselineMetrics.etaMinutes - etaMinutes)),
    vehiclesUsed: routes.length,
    fleetUtilizationPct: fleetUtil,
    engine: "heuristic-fallback",
    fallback: true,
    isOrToolsOptimized: false,
    solverMetadata: {
      solver: "Local Heuristic Fallback (Not OR-Tools)",
      formulation: "Nearest-Neighbor + 2-opt (Precedence/Capacity/TW Checked)",
      status: "FALLBACK_LOCAL_OPTIMUM",
      optimizationMode: mode,
      vehiclesUsed: routes.length,
      vehicleCount,
    },
  };
}
