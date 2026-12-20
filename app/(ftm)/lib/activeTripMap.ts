import type { deriveTripWorkflowState } from "./tripWorkflow";

type Row = Record<string, unknown>;
const status = (value: unknown) => String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
const activeStatuses = new Set(["assigned", "accepted", "pickup_assigned", "pickup_confirmed", "dispatched", "in_transit", "in_progress", "started", "active", "en_route", "delivering", "moving", "delayed", "returning"]);
const closedStatuses = new Set(["cancelled", "canceled", "completed", "delivered", "returned", "returned_to_origin", "rejected", "finished"]);

// Map-only projection. Keep the complete trip and stop records for management/history.
export function buildActiveTripMapState(
  trip: Row,
  workflow: ReturnType<typeof deriveTripWorkflowState>,
  vehicle?: Row | null,
  driver?: Row | null,
  assignment?: Row | null,
  plan?: Row | null,
) {
  const vehicleId = String(trip.vehicle_id || assignment?.vehicle_id || "");
  const driverId = String(trip.driver_id || assignment?.driver_id || "");
  const assignmentValid = !assignment || (
    ["assigned", "accepted", "in_progress", "active"].includes(status(assignment.status)) &&
    String(assignment.vehicle_id || "") === vehicleId && String(assignment.driver_id || "") === driverId
  );
  const eligible = Boolean(trip.id && vehicleId && driverId &&
    vehicle && String(vehicle.id) === vehicleId && driver && String(driver.id) === driverId &&
    status(driver.role) === "driver" && assignmentValid &&
    activeStatuses.has(status(trip.status)) && !closedStatuses.has(status(workflow.display_status)) &&
    workflow.is_active_trip && (!plan || activeStatuses.has(status(plan.status))));
  const activeStops = workflow.active_stops.filter((stop) =>
    !["completed", "failed", "skipped"].includes(status(stop.status)));
  const returns = workflow.active_return_tasks.flatMap((task) => task.return_destination ? [{
    ...task.return_destination, name: task.return_destination.name || "Authorized return destination",
    stop_type: "return", status: "returning",
  }] : []);
  return {
    active_map_eligible: eligible,
    active_map_stops: [...activeStops, ...returns],
    active_map_route_changed: workflow.stops.some((stop) => !activeStops.includes(stop)) || returns.length > 0,
  };
}

export function isActiveMapTrip(trip: Row): boolean {
  return trip.active_map_eligible === true;
}
