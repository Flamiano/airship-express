"""
Route optimization service backed by Google OR-Tools.

Formulates FTM transportation planning as a Capacitated Vehicle Routing Problem
with Pickup-and-Delivery Precedence and Time Windows (CVRP-PDPTW-VRPTW):
- Consumes real road distance (miles) and duration (minutes) matrices from OSRM.
- Enforces vehicle payload capacities (grams), parcel pickup-before-delivery
  pairing on the same vehicle, single-vehicle warehouse-before-parcel ordering,
  per-stop service dwell times, optional stop time windows [earliest, latest],
  and vehicle shift / maximum route duration bounds.
- Supports fastest (road duration), shortest/fuel (road distance), and balanced
  (normalized road duration + road distance) optimization objectives using
  OR-Tools first-solution heuristics + Guided Local Search metaheuristic.
"""

import hashlib
import json
import math
import sys
import time

from ortools.constraint_solver import pywrapcp, routing_enums_pb2

STATUS_NAMES = {
    0: "ROUTING_NOT_SOLVED",
    1: "ROUTING_SUCCESS",
    2: "ROUTING_PARTIAL_SUCCESS_LOCAL_OPTIMUM_NOT_REACHED",
    3: "ROUTING_FAIL",
    4: "ROUTING_FAIL_TIMEOUT",
    5: "ROUTING_INVALID",
    6: "ROUTING_INFEASIBLE",
    7: "ROUTING_OPTIMAL",
}


def matrix_is_valid(matrix, size):
    if not isinstance(matrix, list) or len(matrix) != size:
        return False
    try:
        return all(
            isinstance(row, list)
            and len(row) == size
            and all(math.isfinite(float(value)) and float(value) >= 0 for value in row)
            for row in matrix
        )
    except (TypeError, ValueError):
        return False


def parcel_event_pairs(stops):
    events_by_parcel = {}
    for stop_index, stop in enumerate(stops):
        events = stop.get("parcelEvents")
        if events is None:
            continue
        if not isinstance(events, list):
            raise ValueError("parcelEvents must be an array")
        for event in events:
            if not isinstance(event, dict):
                raise ValueError("Every parcel route event must be an object")
            parcel_id = event.get("parcelId")
            kind = event.get("kind")
            if not isinstance(parcel_id, str) or not parcel_id.strip() or kind not in {"pickup", "delivery"}:
                raise ValueError("Every parcel route event needs a parcel ID and a pickup or delivery kind")
            raw_weight = event.get("weightKg", stop.get("weightKg", 0))
            if isinstance(raw_weight, bool):
                raise ValueError("Parcel event weights must be non-negative finite numbers")
            try:
                weight = float(raw_weight)
            except (TypeError, ValueError):
                raise ValueError("Parcel event weights must be non-negative finite numbers")
            if not math.isfinite(weight) or weight < 0:
                raise ValueError("Parcel event weights must be non-negative finite numbers")
            pair = events_by_parcel.setdefault(parcel_id, {"pickup": None, "delivery": None})
            if pair[kind] is not None:
                raise ValueError(f"Parcel {parcel_id} has more than one {kind} stop")
            pair[kind] = (stop_index + 1, weight)
    if any(pair["pickup"] is None or pair["delivery"] is None for pair in events_by_parcel.values()):
        raise ValueError("Every parcel route needs exactly one pickup and one delivery stop")
    if any(
        not math.isclose(pair["pickup"][1], pair["delivery"][1], rel_tol=1e-9, abs_tol=1e-6)
        for pair in events_by_parcel.values()
    ):
        raise ValueError("Parcel pickup and delivery weights must match")
    return events_by_parcel


def parse_non_negative_number(value, label, default=0.0):
    if value is None:
        return default
    if isinstance(value, bool):
        raise ValueError(f"{label} must be a non-negative finite number")
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        raise ValueError(f"{label} must be a non-negative finite number")
    if not math.isfinite(parsed) or parsed < 0:
        raise ValueError(f"{label} must be a non-negative finite number")
    return parsed


def compute_input_hash(payload):
    canonical = json.dumps(
        {
            "origin": payload.get("origin"),
            "destination": payload.get("destination"),
            "driverLocation": payload.get("driverLocation"),
            "stopIds": [s.get("id") for s in payload.get("stops") or []],
            "vehicleCount": payload.get("vehicleCount"),
            "optimizationMode": payload.get("optimizationMode"),
            "maxRouteDurationMin": payload.get("maxRouteDurationMin"),
        },
        sort_keys=True,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]


def solve(payload):
    started_at = time.perf_counter()
    origin = payload["origin"]
    destination = payload["destination"]
    stops = payload.get("stops", [])
    available_vehicles = payload.get("availableVehicles") or []
    vehicle_count = max(1, payload.get("vehicleCount") or len(available_vehicles) or min(3, max(1, len(stops))))
    optimization_mode = payload.get("optimizationMode") or "fastest"
    if optimization_mode not in {"fastest", "shortest", "fuel", "balanced"}:
        optimization_mode = "fastest"

    if not stops:
        raise ValueError("At least one stop is required")

    stop_ids = [stop.get("id") for stop in stops]
    if any(not isinstance(stop_id, str) or not stop_id for stop_id in stop_ids):
        raise ValueError("Every stop must have a non-empty string ID")
    if len(set(stop_ids)) != len(stop_ids):
        raise ValueError("Stop IDs must be unique")

    parcel_pairs = parcel_event_pairs(stops)
    vehicle_capacity_kg = payload.get("vehicleCapacityKg")
    cargo_weight_kg = payload.get("cargoWeightKg")
    if vehicle_capacity_kg is not None:
        if isinstance(vehicle_capacity_kg, bool):
            raise ValueError("vehicleCapacityKg must be a positive finite number")
        try:
            vehicle_capacity_kg = float(vehicle_capacity_kg)
        except (TypeError, ValueError):
            raise ValueError("vehicleCapacityKg must be a positive finite number")
        if not math.isfinite(vehicle_capacity_kg) or vehicle_capacity_kg <= 0:
            raise ValueError("vehicleCapacityKg must be a positive finite number")
    if cargo_weight_kg is not None:
        cargo_weight_kg = parse_non_negative_number(cargo_weight_kg, "cargoWeightKg")
        if vehicle_count == 1 and vehicle_capacity_kg is not None and cargo_weight_kg > vehicle_capacity_kg:
            raise ValueError(
                f"Cargo load ({cargo_weight_kg:g} kg) exceeds vehicle capacity ({vehicle_capacity_kg:g} kg)"
            )

    location_count = len(stops) + 2
    distance_matrix = payload.get("distanceMatrix")
    duration_matrix = payload.get("durationMatrix")
    has_distance_matrix = distance_matrix is not None
    has_duration_matrix = duration_matrix is not None
    if has_distance_matrix != has_duration_matrix:
        raise ValueError("distanceMatrix and durationMatrix must be supplied together")
    if not has_distance_matrix:
        raise ValueError("OSRM distanceMatrix and durationMatrix are required for route optimization")
    if not matrix_is_valid(distance_matrix, location_count) or not matrix_is_valid(duration_matrix, location_count):
        raise ValueError(f"distanceMatrix and durationMatrix must both be finite {location_count}x{location_count} matrices")

    distance_matrix = [[float(value) for value in row] for row in distance_matrix]
    duration_matrix = [[float(value) for value in row] for row in duration_matrix]

    # Vehicle capacities in grams (supports single or multi-vehicle configs)
    if available_vehicles:
        if len(available_vehicles) < vehicle_count:
            raise ValueError("A capacity must be provided for every configured vehicle")
        vehicle_capacities_kg = [
            float(v.get("capacityKg") or vehicle_capacity_kg or 500)
            for v in available_vehicles[:vehicle_count]
        ]
    elif vehicle_capacity_kg is not None:
        vehicle_capacities_kg = [float(vehicle_capacity_kg)] * vehicle_count
    else:
        vehicle_capacities_kg = []

    vehicle_capacity_grams = [max(1, int(math.ceil(cap * 1000))) for cap in vehicle_capacities_kg]

    max_route_duration_min = payload.get("maxRouteDurationMin")
    if max_route_duration_min is not None:
        max_route_duration_min = parse_non_negative_number(max_route_duration_min, "maxRouteDurationMin")
        if max_route_duration_min <= 0:
            raise ValueError("maxRouteDurationMin must be positive")

    stop_weights = []
    stop_service_mins = [0]
    stop_windows = []
    has_explicit_time_windows = False

    for idx, stop in enumerate(stops):
        events = stop.get("parcelEvents") or []
        if events:
            weight = sum(
                (1 if event["kind"] == "pickup" else -1)
                * float(event.get("weightKg", stop.get("weightKg", 0)))
                for event in events
            )
        else:
            raw_weight = stop.get("weightKg", stop.get("weight", 1))
            weight = parse_non_negative_number(raw_weight, f"Stop {idx + 1} weightKg")

        service_min = int(round(parse_non_negative_number(stop.get("serviceTimeMinutes"), f"Stop {idx + 1} serviceTimeMinutes", default=0.0)))
        tw_start = stop.get("timeWindowStartMin")
        tw_end = stop.get("timeWindowEndMin")
        if tw_start is not None or tw_end is not None:
            has_explicit_time_windows = True
            start_min = int(round(parse_non_negative_number(tw_start, f"Stop {idx + 1} timeWindowStartMin", default=0.0)))
            end_min = int(round(parse_non_negative_number(tw_end, f"Stop {idx + 1} timeWindowEndMin", default=1440.0)))
            if end_min < start_min:
                raise ValueError(f"Stop '{stop.get('name') or stop['id']}' has an invalid time window (end < start).")
            stop_windows.append((start_min, end_min))
        else:
            stop_windows.append(None)

        stop_service_mins.append(service_min)
        stop_weights.append({**stop, "weightKg": weight, "serviceTimeMin": service_min})

    stop_service_mins.append(0)

    # Upfront capacity sanity check across total fleet
    total_positive_demand_kg = sum(max(0.0, float(s["weightKg"])) for s in stop_weights)
    if vehicle_capacity_grams and total_positive_demand_kg > sum(vehicle_capacities_kg) + 1e-6:
        raise ValueError(
            f"Total positive cargo demand ({total_positive_demand_kg:.1f} kg) exceeds total available fleet capacity ({sum(vehicle_capacities_kg):.1f} kg)."
        )

    manager = pywrapcp.RoutingIndexManager(
        location_count,
        vehicle_count,
        [0] * vehicle_count,
        [location_count - 1] * vehicle_count,
    )
    routing = pywrapcp.RoutingModel(manager)

    max_distance_cost = max(int(round(value * 1_609.344)) for row in distance_matrix for value in row)
    max_route_arcs = len(stops) + vehicle_count
    distance_tiebreak_scale = max_distance_cost * max_route_arcs + 1
    balanced_cost_scale = 1_000_000
    max_time_cost = max(int(round(value * 60)) for row in duration_matrix for value in row)
    time_tiebreak_scale = max_time_cost * max_route_arcs + 1

    if optimization_mode == "balanced":
        max_encoded_cost = balanced_cost_scale * 2
    elif optimization_mode == "fuel":
        max_encoded_cost = balanced_cost_scale * 4
    elif optimization_mode == "shortest":
        max_encoded_cost = max_distance_cost * time_tiebreak_scale + max_time_cost
    else:
        max_encoded_cost = max_time_cost * distance_tiebreak_scale + max_distance_cost
    if max_encoded_cost * max_route_arcs > 2**63 - 1:
        raise ValueError("The supplied route costs exceed OR-Tools' supported integer range")

    def cost_callback(from_index, to_index):
        from_node = manager.IndexToNode(from_index)
        to_node = manager.IndexToNode(to_index)
        time_cost = int(round(duration_matrix[from_node][to_node] * 60))
        distance_cost = int(round(distance_matrix[from_node][to_node] * 1_609.344))
        if optimization_mode == "balanced":
            normalized_time = (time_cost * balanced_cost_scale + max(max_time_cost, 1) // 2) // max(max_time_cost, 1)
            normalized_distance = (distance_cost * balanced_cost_scale + max(max_distance_cost, 1) // 2) // max(max_distance_cost, 1)
            return normalized_time + normalized_distance
        if optimization_mode == "fuel":
            # 75% road distance + 25% road duration to curb both mileage and stop-and-go idling fuel burn
            normalized_time = (time_cost * balanced_cost_scale + max(max_time_cost, 1) // 2) // max(max_time_cost, 1)
            normalized_distance = (distance_cost * balanced_cost_scale + max(max_distance_cost, 1) // 2) // max(max_distance_cost, 1)
            return normalized_distance * 3 + normalized_time
        if optimization_mode == "shortest":
            return distance_cost * time_tiebreak_scale + time_cost
        return time_cost * distance_tiebreak_scale + distance_cost

    transit_callback_index = routing.RegisterTransitCallback(cost_callback)
    routing.SetArcCostEvaluatorOfAllVehicles(transit_callback_index)

    constraints_applied = [f"objective:{optimization_mode}"]
    driver_to_pickup = payload.get("driverToPickup") if isinstance(payload.get("driverToPickup"), dict) else None
    approach_distance_mi = 0.0
    approach_eta_min = 0
    if driver_to_pickup is not None:
        try:
            raw_d_mi = float(driver_to_pickup.get("distanceMi") or 0.0)
            raw_eta = float(driver_to_pickup.get("etaMinutes") or 0.0)
            if math.isfinite(raw_d_mi) and raw_d_mi >= 0:
                approach_distance_mi = raw_d_mi
            if math.isfinite(raw_eta) and raw_eta >= 0:
                approach_eta_min = int(round(raw_eta))
            constraints_applied.append("driver_to_pickup_approach")
        except (TypeError, ValueError):
            driver_to_pickup = None

    demands = [0] + [int(round(stop["weightKg"] * 1000)) for stop in stop_weights] + [0]

    def demand_callback(index):
        return demands[manager.IndexToNode(index)]

    if vehicle_capacity_grams:
        demand_callback_index = routing.RegisterUnaryTransitCallback(demand_callback)
        routing.AddDimensionWithVehicleCapacity(
            demand_callback_index,
            0,
            vehicle_capacity_grams,
            True,
            "Capacity",
        )
        constraints_applied.append("capacity_grams")

    # Time Dimension (VRPTW): road travel minutes + service dwell minutes
    horizon_min = int(max(1440, round(max_route_duration_min or 1440)))

    def time_callback(from_index, to_index):
        from_node = manager.IndexToNode(from_index)
        to_node = manager.IndexToNode(to_index)
        travel = int(round(duration_matrix[from_node][to_node]))
        service = stop_service_mins[from_node] if 0 < from_node < location_count - 1 else 0
        return travel + service

    time_callback_index = routing.RegisterTransitCallback(time_callback)
    routing.AddDimension(
        time_callback_index,
        horizon_min,  # waiting slack allowed for early arrival
        int(round(max_route_duration_min)) if max_route_duration_min else horizon_min,
        False,
        "Time",
    )
    time_dimension = routing.GetDimensionOrDie("Time")
    if max_route_duration_min:
        constraints_applied.append(f"max_duration:{int(round(max_route_duration_min))}m")

    for v in range(vehicle_count):
        v_cfg = available_vehicles[v] if v < len(available_vehicles) else {}
        shift_start = int(round(parse_non_negative_number(v_cfg.get("shiftStartMin"), "shiftStartMin", default=0.0)))
        shift_end = int(round(parse_non_negative_number(v_cfg.get("shiftEndMin"), "shiftEndMin", default=float(horizon_min))))
        if max_route_duration_min:
            shift_end = min(shift_end, shift_start + int(round(max_route_duration_min)))
        time_dimension.CumulVar(routing.Start(v)).SetRange(shift_start, shift_end)
        time_dimension.CumulVar(routing.End(v)).SetRange(shift_start, shift_end)

    for idx, window in enumerate(stop_windows):
        if window is not None:
            node_index = manager.NodeToIndex(idx + 1)
            time_dimension.CumulVar(node_index).SetRange(window[0], window[1])
    if has_explicit_time_windows:
        constraints_applied.append("time_windows")

    # Stop sequence & Pickup-and-Delivery Precedence (PDPTW)
    warehouse_nodes = [index + 1 for index, stop in enumerate(stops) if stop.get("kind") == "warehouse"]
    parcel_nodes = [index + 1 for index, stop in enumerate(stops) if stop.get("kind") != "warehouse"]
    if parcel_pairs or (vehicle_count == 1 and warehouse_nodes and parcel_nodes):
        order_callback_index = routing.RegisterTransitCallback(lambda _from, _to: 1)
        routing.AddDimension(order_callback_index, 0, location_count, True, "StopOrder")
        stop_order = routing.GetDimensionOrDie("StopOrder")
        if vehicle_count == 1 and warehouse_nodes and parcel_nodes:
            for warehouse_node in warehouse_nodes:
                for parcel_node in parcel_nodes:
                    warehouse_index = manager.NodeToIndex(warehouse_node)
                    parcel_index = manager.NodeToIndex(parcel_node)
                    routing.solver().Add(
                        stop_order.CumulVar(warehouse_index) < stop_order.CumulVar(parcel_index)
                    )
            constraints_applied.append("warehouse_before_parcel")
        for pair in parcel_pairs.values():
            pickup_index = manager.NodeToIndex(pair["pickup"][0])
            delivery_index = manager.NodeToIndex(pair["delivery"][0])
            routing.AddPickupAndDelivery(pickup_index, delivery_index)
            routing.solver().Add(
                routing.VehicleVar(pickup_index) == routing.VehicleVar(delivery_index)
            )
            routing.solver().Add(
                stop_order.CumulVar(pickup_index) < stop_order.CumulVar(delivery_index)
            )
            routing.solver().Add(
                time_dimension.CumulVar(pickup_index) <= time_dimension.CumulVar(delivery_index)
            )
        if parcel_pairs:
            constraints_applied.append(f"pickup_delivery_pairs:{len(parcel_pairs)}")

    search_parameters = pywrapcp.DefaultRoutingSearchParameters()
    first_strategy_name = "PARALLEL_CHEAPEST_INSERTION" if parcel_pairs or has_explicit_time_windows else "PATH_CHEAPEST_ARC"
    search_parameters.first_solution_strategy = getattr(
        routing_enums_pb2.FirstSolutionStrategy,
        first_strategy_name,
    )
    search_parameters.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    default_time_limit = max(5, min(12, 3 + len(stops) // 4))
    time_limit_secs = max(1, min(30, int(payload.get("timeLimitSecs") or default_time_limit)))
    search_parameters.time_limit.seconds = time_limit_secs

    solution = routing.SolveWithParameters(search_parameters)
    solve_ms = round((time.perf_counter() - started_at) * 1000, 1)
    status_code = routing.status()
    status_name = STATUS_NAMES.get(status_code, f"STATUS_{status_code}")

    if solution is None:
        reasons = []
        if has_explicit_time_windows:
            reasons.append("time window bounds may be too tight for road travel + service duration")
        if vehicle_capacity_grams:
            reasons.append("stop load may exceed configured vehicle payload capacity")
        if max_route_duration_min:
            reasons.append(f"total route time may exceed maxRouteDurationMin ({int(round(max_route_duration_min))} min)")
        if parcel_pairs:
            reasons.append("pickup-before-delivery precedence + vehicle pairing constraints")
        detail = "; ".join(reasons) if reasons else "no feasible stop permutation within solver time limit"
        raise RuntimeError(
            f"OR-Tools solver status={status_name}: Could not find a feasible solution ({detail})."
        )

    capacity_dim = routing.GetDimensionOrDie("Capacity") if vehicle_capacity_grams else None

    routes = []
    flattened = []
    total_distance = 0.0
    total_eta = 0.0
    utilization_values = []

    for idx in range(vehicle_count):
        index = routing.Start(idx)
        route_ids = []
        route_distance_mi = 0.0
        route_eta_minutes = 0.0
        route_service_min = 0
        peak_load_kg = 0.0
        total_pickup_kg = 0.0
        schedule = []
        prev_node = 0
        return_to_dest_km = 0.0
        return_to_dest_min = 0.0

        while not routing.IsEnd(index):
            next_index = solution.Value(routing.NextVar(index))
            from_node = manager.IndexToNode(index)
            to_node = manager.IndexToNode(next_index)
            if 0 < from_node < location_count - 1:
                stop_obj = stop_weights[from_node - 1]
                route_ids.append(stop_obj["id"])
                arrival_min = solution.Min(time_dimension.CumulVar(index))
                service_min = stop_obj["serviceTimeMin"]
                route_service_min += service_min
                cum_load_kg = (
                    round(solution.Value(capacity_dim.CumulVar(index)) / 1000.0, 2)
                    if capacity_dim
                    else None
                )
                if cum_load_kg is not None:
                    peak_load_kg = max(peak_load_kg, cum_load_kg)
                total_pickup_kg += max(0.0, float(stop_obj["weightKg"]))
                leg_km = round(distance_matrix[prev_node][from_node] * 1.609344, 2)
                leg_min = round(duration_matrix[prev_node][from_node], 1)
                schedule.append({
                    "stopId": stop_obj["id"],
                    "sequence": len(route_ids),
                    "arrivalMin": int(arrival_min) + approach_eta_min,
                    "departureMin": int(arrival_min + service_min) + approach_eta_min,
                    "serviceTimeMin": int(service_min),
                    "cumulativeLoadKg": cum_load_kg,
                    "distanceFromPrevKm": leg_km,
                    "travelMinutesFromPrev": leg_min,
                })
                prev_node = from_node
            if routing.IsEnd(next_index):
                return_to_dest_km = round(distance_matrix[from_node][to_node] * 1.609344, 2)
                return_to_dest_min = round(duration_matrix[from_node][to_node], 1)
            route_distance_mi += distance_matrix[from_node][to_node]
            route_eta_minutes += duration_matrix[from_node][to_node]
            index = next_index

        if not route_ids:
            continue

        flattened.extend(route_ids)
        total_distance += route_distance_mi
        total_eta = max(total_eta, route_eta_minutes)
        ordered = [next(stop for stop in stops if stop["id"] == stop_id) for stop_id in route_ids]

        veh_cap_kg = vehicle_capacities_kg[idx] if idx < len(vehicle_capacities_kg) else None
        effective_load = round(max(peak_load_kg, total_pickup_kg), 2)
        util_pct = round(min(100.0, (effective_load / veh_cap_kg) * 100.0), 1) if veh_cap_kg else None
        if util_pct is not None:
            utilization_values.append(util_pct)

        routes.append({
            "vehicleId": (available_vehicles[idx]["id"] if idx < len(available_vehicles) else f"vehicle-{idx + 1}"),
            "orderedStopIds": route_ids,
            "polyline": [origin, *[{"lat": stop["lat"], "lng": stop["lng"]} for stop in ordered], destination],
            "distanceMi": round(route_distance_mi, 2),
            "etaMinutes": round(route_eta_minutes),
            "serviceTimeMinutes": route_service_min,
            "returnToDestinationKm": return_to_dest_km,
            "returnToDestinationMin": return_to_dest_min,
            "loadKg": effective_load,
            "capacityKg": veh_cap_kg,
            "utilizationPct": util_pct,
            "stopSchedule": schedule,
        })

    if not routes:
        raise RuntimeError("OR-Tools returned no route containing the selected stops")

    if len(flattened) != len(stop_ids) or set(flattened) != set(stop_ids):
        raise RuntimeError("OR-Tools did not visit every selected stop exactly once")

    fleet_util = round(sum(utilization_values) / len(utilization_values), 1) if utilization_values else None

    result = {
        "orderedStopIds": flattened,
        "routes": routes,
        "distanceMi": round(total_distance, 2),
        "etaMinutes": round(total_eta),
        "vehiclesUsed": len(routes),
        "fleetUtilizationPct": fleet_util,
        "engine": "or-tools",
        "isOrToolsOptimized": True,
        "solverMetadata": {
            "solver": "Google OR-Tools",
            "formulation": "CVRP-PDPTW-VRPTW",
            "status": status_name,
            "statusCode": int(status_code),
            "objectiveValue": int(solution.ObjectiveValue()),
            "optimizationMode": optimization_mode,
            "firstSolutionStrategy": first_strategy_name,
            "metaheuristic": "GUIDED_LOCAL_SEARCH",
            "timeLimitSecs": time_limit_secs,
            "solveTimeMs": solve_ms,
            "vehiclesUsed": len(routes),
            "vehicleCount": vehicle_count,
            "constraintsApplied": constraints_applied,
            "inputHash": compute_input_hash(payload),
        },
    }
    if driver_to_pickup is not None:
        result["driverToPickup"] = driver_to_pickup
        result["totalWithApproachDistanceMi"] = round(total_distance + approach_distance_mi, 2)
        result["totalWithApproachEtaMinutes"] = round(total_eta + approach_eta_min)
    return result


def main():
    raw = sys.stdin.read()
    payload = json.loads(raw)
    result = solve(payload)
    sys.stdout.write(json.dumps(result))


if __name__ == "__main__":
    main()
