/**
 * Pure FVM Fleet Overview & Recorded Cargo Load Monitoring domain module.
 *
 * Strictly operational: derived solely from recorded Supabase operational data
 * and Driver App updates. No telemetry, IoT sensors, cameras, fabricated readings,
 * or financial/payroll/incentive fields.
 */

import {
  determineWorkflowForVehicle,
  WORKFLOW_SHORT_LABELS,
  type TransportationWorkflowMode,
} from "./transportationWorkflows";
import {
  deriveTripWorkflowState,
  getTripDisplayStatus,
  isTripActiveWorkflow,
  isTripCancelledWorkflow,
  isTripCompletedWorkflow,
  isTripReturnedWorkflow,
  isTripReturningWorkflow,
  normalizeWorkflowStopStatus,
  stripStopMeta,
} from "./tripWorkflow";

export type FvmVisualVehicleKind = "motorcycle" | "car" | "van" | "l300" | "truck";
export type FvmCargoItemState = "loaded" | "pending" | "delivered" | "returned" | "failed";
export type FvmMaintenanceBadgeStatus = "in_progress" | "overdue" | "due_soon" | "scheduled" | "clear";
export type FvmFleetVehicleOperationalStatus =
  | "Available"
  | "On Trip"
  | "Under Maintenance"
  | "Inactive"
  | "Unverified";

export type FvmCargoManifestEvent = {
  status: string;
  remarks: string | null;
  createdAt: string | null;
};

export type FvmCargoManifestItem = {
  id: string;
  displayRef: string;
  kind: "parcel" | "supply";
  title: string;
  description: string | null;
  category: string | null;
  quantity: number;
  unit: string;
  weightKg: number | null;
  dimensions: string | null;
  status: string;
  state: FvmCargoItemState;
  isFragileOrSpecial: boolean;
  handlingNotes: string | null;
  pickupLocation: string | null;
  deliveryLocation: string | null;
  recipientOrDepartment: string | null;
  scanned: boolean;
  updatedAt: string | null;
  events: FvmCargoManifestEvent[];
};

export type FvmCargoStopItem = {
  sequence: number;
  name: string;
  address: string | null;
  stopType: string;
  status: string;
  displayStatus: string;
  completedAt: string | null;
  parcelCount: number;
  isCurrent: boolean;
  isReturned: boolean;
};

export type FvmCargoTimelineEntry = {
  id: string;
  status: string;
  message: string;
  source: "trip" | "supply" | "pod" | "inspection" | "acknowledgment";
  createdAt: string | null;
};

export type FvmVehicleCargoSnapshot = {
  hasActiveCargo: boolean;
  cargoType: "business_parcel" | "company_supply" | "mixed" | "none";
  tripId: string | null;
  tripStatus: string | null;
  tripDisplayStatus: string | null;
  routeName: string | null;
  pickupLocation: string | null;
  deliveryDestination: string | null;
  currentStop: string | null;
  nextDestination: string | null;
  totalAssignedCount: number;
  loadedCount: number;
  pendingCount: number;
  deliveredCount: number;
  remainingInVehicleCount: number;
  returnedCount: number;
  failedCount: number;
  fragileOrSpecialCount: number;
  recordedWeightKg: number | null;
  remainingWeightKg: number | null;
  capacityKg: number | null;
  remainingCapacityKg: number | null;
  utilizationPct: number | null;
  completedStops: number;
  totalStops: number;
  remainingStops: number;
  deliveryProgressPct: number | null;
  scannedBarcodesCount: number;
  vehicleInspection: Record<string, unknown> | null;
  cargoAcknowledgment: Record<string, unknown> | null;
  pickupConfirmed: boolean;
  podRecorded: boolean;
  supplyStorageAvailable: boolean;
  items: FvmCargoManifestItem[];
  stops: FvmCargoStopItem[];
  timeline: FvmCargoTimelineEntry[];
};

export type FvmFleetOverviewVehicle = {
  id: string;
  plateNumber: string;
  vehicleType: string;
  visualKind: FvmVisualVehicleKind;
  manufacturer: string | null;
  model: string | null;
  year: number | null;
  fuelType: string | null;
  mileage: number | null;
  capacityKg: number | null;
  status: string;
  operationalStatus: FvmFleetVehicleOperationalStatus;
  isAssigned: boolean;
  isPermanentDesignated: boolean;
  workflowMode: TransportationWorkflowMode;
  workflowLabel: string;
  driverId: string | null;
  driverName: string | null;
  driverPhone: string | null;
  designatedBarangays: string[];
  maintenanceStatus: FvmMaintenanceBadgeStatus;
  maintenanceLabel: string;
  nextMaintenanceDate: string | null;
  lastMaintenanceDate: string | null;
  registrationExpiry: string | null;
  insuranceExpiry: string | null;
  documentAttention: boolean;
  completedTripsCount: number;
  pendingTripsCount: number;
  activeTripsCount: number;
  activeTripId: string | null;
  activeTripDestination: string | null;
  activeTripStatus: string | null;
  assignedParcelsCount: number;
  deliveredParcelsCount: number;
  remainingParcelsCount: number;
  failedParcelsCount: number;
  returnedParcelsCount: number;
  cargo: FvmVehicleCargoSnapshot;
};

export type FvmFleetOverviewSummary = {
  total: number;
  available: number;
  assigned: number;
  active: number;
  underMaintenance: number;
  unavailable: number;
  withActiveCargo: number;
  totalAssignedItems: number;
  totalInVehicleItems: number;
  totalDeliveredItems: number;
  totalFailedItems: number;
  totalReturnedItems: number;
  totalFragileItems: number;
  motorcycleCount: number;
  bulkVehicleCount: number;
  permanentDesignatedCount: number;
  maintenanceAttentionCount: number;
  documentAttentionCount: number;
};

type AnyRow = Record<string, unknown>;

const FRAGILE_OR_SPECIAL_RE =
  /fragile|glass|perishable|delicate|handle\s+with\s+care|keep\s+upright|cold\s*chain|liquid|hazard|sensitive|break(able)?|this\s+side\s+up/i;

function str(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed ? trimmed : null;
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function positiveNum(value: unknown): number | null {
  const parsed = num(value);
  return parsed !== null && parsed > 0 ? parsed : null;
}

function normToken(value: unknown): string {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function firstNonEmpty(row: AnyRow | null | undefined, ...keys: string[]): string | null {
  if (!row) return null;
  for (const key of keys) {
    const val = str(row[key]);
    if (val) return val;
  }
  return null;
}

export function resolveVisualVehicleKind(
  vehicleType: unknown,
  model?: unknown
): FvmVisualVehicleKind {
  const combined = `${String(vehicleType || "")} ${String(model || "")}`.trim().toLowerCase();
  if (/l[\s-]?300|fb[\s-]?van|cab[\s-]?over|dropside|utility\s+van/i.test(combined)) {
    return "l300";
  }
  if (/motor|moto|scooter|bike|2[\s-]?wheel|yamaha|honda\s*(click|beat|pcx|adv|wave|tmx)|mio|nmax/i.test(combined)) {
    return "motorcycle";
  }
  if (/truck|elf|canter|wing\s*van|6[\s-]?wheel|10[\s-]?wheel|closed\s*van|isuzu|hino|fuso|cargo\s*truck|box\s*truck/i.test(combined)) {
    return "truck";
  }
  if (/van|hiace|urvan|transporter|multicab|mpv/i.test(combined)) {
    return "van";
  }
  if (/car|sedan|hatchback|suv|pickup|pick-up|coupe|wagon/i.test(combined)) {
    return "car";
  }
  return "van";
}

export function extractDimensions(record: AnyRow | null | undefined): string | null {
  if (!record) return null;
  const direct = firstNonEmpty(
    record,
    "dimensions",
    "package_dimensions",
    "parcel_dimensions",
    "size_cm"
  );
  if (direct) return direct;

  const length = positiveNum(record.length_cm ?? record.length);
  const width = positiveNum(record.width_cm ?? record.width);
  const height = positiveNum(record.height_cm ?? record.height);
  if (length !== null && width !== null && height !== null) {
    return `${length} × ${width} × ${height} cm`;
  }
  if (length !== null && width !== null) {
    return `${length} × ${width} cm`;
  }
  return null;
}

export function detectFragileOrSpecial(record: AnyRow | null | undefined): {
  isFragileOrSpecial: boolean;
  handlingNotes: string | null;
} {
  if (!record) return { isFragileOrSpecial: false, handlingNotes: null };

  const boolFlag =
    record.is_fragile === true ||
    record.fragile === true ||
    String(record.is_fragile || "").toLowerCase() === "true" ||
    String(record.fragile || "").toLowerCase() === "true";

  const handlingText = firstNonEmpty(
    record,
    "handling_instructions",
    "special_instructions",
    "special_requirements",
    "delivery_instructions"
  );

  const searchable = [
    record.parcel_type,
    record.notes,
    record.description,
    record.category,
    handlingText,
  ]
    .map((v) => String(v || ""))
    .join(" ");

  const regexMatch = FRAGILE_OR_SPECIAL_RE.test(searchable);
  const isFragileOrSpecial = boolFlag || regexMatch || Boolean(handlingText);

  let handlingNotes = handlingText;
  if (!handlingNotes && regexMatch) {
    const fallbackNote = firstNonEmpty(record, "notes", "description", "parcel_type");
    if (fallbackNote && FRAGILE_OR_SPECIAL_RE.test(fallbackNote)) {
      handlingNotes = fallbackNote;
    } else if (boolFlag) {
      handlingNotes = "Marked fragile";
    }
  } else if (!handlingNotes && boolFlag) {
    handlingNotes = "Marked fragile";
  }

  return { isFragileOrSpecial, handlingNotes };
}

export function classifyParcelCargoState(
  parcelStatus: unknown,
  tripStatus: unknown,
  isPickupCompleted: boolean,
  scanned: boolean,
  stopOutcome?: unknown
): FvmCargoItemState {
  const outcome = String(stopOutcome || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  const status = String(parcelStatus || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  const tripNorm = String(tripStatus || "").trim().toLowerCase().replace(/[\s-]+/g, "_");

  if (
    /deliver|completed|complete|received|drop_off_complete/.test(outcome) ||
    /^(delivered|completed|complete)$/.test(status)
  ) {
    return "delivered";
  }

  if (
    /return|returning|returned_to_origin/.test(outcome) ||
    /return|returning|returned_to_origin/.test(status)
  ) {
    return "returned";
  }

  if (
    /fail|missing|cancel|reject|undeliver|lost|damaged/.test(outcome) ||
    /fail|missing|cancel|reject|undeliver|lost/.test(status)
  ) {
    return "failed";
  }

  if (
    scanned ||
    /^(picked_up|in_transit|out_for_delivery|loaded|collected|on_the_way|en_route|dispatched_in_vehicle)$/.test(status)
  ) {
    return "loaded";
  }

  const tripStarted =
    isPickupCompleted ||
    /in_transit|in_progress|out_for_delivery|en_route|picked_up|on_the_way|arrived_at_dropoff|returning/.test(tripNorm);

  if (tripStarted && !/^(pending|ready|assigned|unassigned|new|created|scheduled|awaiting_pickup)$/.test(status)) {
    return "loaded";
  }

  return "pending";
}

export function classifySupplyCargoState(
  supplyStatus: unknown,
  tripHasReturnTasks = false
): FvmCargoItemState {
  const status = String(supplyStatus || "pending").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (status === "delivered" || status === "completed") return "delivered";
  if (status === "returned" || status === "returning") return "returned";
  if (status === "issue" || status === "failed" || status === "damaged") {
    return tripHasReturnTasks ? "returned" : "failed";
  }
  if (status === "loaded" || status === "in_transit" || status === "picked_up") return "loaded";
  return "pending";
}

function getSafeParcelRef(parcel: AnyRow): string {
  const tracking = firstNonEmpty(parcel, "tracking_number", "trackingNumber", "reference_number", "external_reference");
  if (tracking) return tracking;
  const rawId = str(parcel.id) || "";
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(rawId)) {
    return `Parcel ${rawId.slice(0, 6).toUpperCase()}`;
  }
  return rawId ? rawId.slice(0, 20) : "Parcel";
}

function hasDocumentAttention(vehicle: AnyRow, nowMs: number): boolean {
  const reg = str(vehicle.registration_expiry ?? vehicle.registrationExpiry);
  const ins = str(vehicle.insurance_expiry ?? vehicle.insuranceExpiry);
  const check = (value: string | null) => {
    if (!value) return true;
    const ms = Date.parse(value);
    if (!Number.isFinite(ms)) return true;
    return ms <= nowMs + 30 * 86_400_000;
  };
  return check(reg) || check(ins);
}

function deriveMaintenanceSummary(
  vehicle: AnyRow,
  records: AnyRow[],
  nowMs: number
): {
  status: FvmMaintenanceBadgeStatus;
  label: string;
  nextMaintenanceDate: string | null;
  lastMaintenanceDate: string | null;
} {
  let lastPerformed: string | null = null;
  let lastPerformedMs = 0;
  let nextDue: string | null = null;
  let nextDueMs = Infinity;
  let hasInProgress = false;
  let hasOverdue = false;
  let hasDueSoon = false;
  let hasScheduled = false;

  for (const record of records) {
    const rawStatus = normToken(record.status);
    if (rawStatus === "cancelled" || rawStatus === "canceled") continue;
    if (rawStatus === "inprogress") hasInProgress = true;

    const performedAt = str(record.performed_at ?? record.completed_at);
    if (performedAt && (rawStatus === "completed" || rawStatus === "complete")) {
      const ms = Date.parse(performedAt);
      if (Number.isFinite(ms) && ms > lastPerformedMs) {
        lastPerformedMs = ms;
        lastPerformed = performedAt;
      }
    }

    const dueCandidate =
      rawStatus === "completed" || rawStatus === "complete"
        ? str(record.next_due_date)
        : str(record.scheduled_at ?? record.next_due_date);

    if (dueCandidate) {
      const ms = Date.parse(dueCandidate);
      if (Number.isFinite(ms)) {
        if (ms < nowMs && rawStatus !== "completed" && rawStatus !== "complete") {
          hasOverdue = true;
        } else if (ms >= nowMs && ms <= nowMs + 7 * 86_400_000) {
          hasDueSoon = true;
        } else if (ms > nowMs && rawStatus === "scheduled") {
          hasScheduled = true;
        }
        if (ms >= nowMs - 86_400_000 && ms < nextDueMs && rawStatus !== "cancelled") {
          nextDueMs = ms;
          nextDue = dueCandidate;
        }
      }
    } else if (rawStatus === "scheduled") {
      hasScheduled = true;
    }
  }

  const vehAttention = String(vehicle.maintenance_attention_status || "").toLowerCase();
  if (vehAttention === "overdue" || vehAttention === "urgent_inspection_required") hasOverdue = true;
  if (vehAttention === "maintenance_due_soon" || vehAttention === "maintenance_due") hasDueSoon = true;

  if (hasInProgress) {
    return { status: "in_progress", label: "In Service", nextMaintenanceDate: nextDue, lastMaintenanceDate: lastPerformed };
  }
  if (hasOverdue) {
    return { status: "overdue", label: "Overdue", nextMaintenanceDate: nextDue, lastMaintenanceDate: lastPerformed };
  }
  if (hasDueSoon) {
    return { status: "due_soon", label: "Due Soon", nextMaintenanceDate: nextDue, lastMaintenanceDate: lastPerformed };
  }
  if (hasScheduled) {
    return { status: "scheduled", label: "Scheduled", nextMaintenanceDate: nextDue, lastMaintenanceDate: lastPerformed };
  }
  return { status: "clear", label: "Clear", nextMaintenanceDate: nextDue, lastMaintenanceDate: lastPerformed };
}

function deriveOperationalStatus(
  vehicle: AnyRow,
  hasActiveTrip: boolean,
  maintenanceStatus: FvmMaintenanceBadgeStatus,
  relationshipsReady: boolean
): FvmFleetVehicleOperationalStatus {
  if (hasActiveTrip) return "On Trip";
  const statusNorm = normToken(vehicle.status ?? vehicle.availability);
  if (maintenanceStatus === "in_progress" || /maintenance|service|repair|outofservice/.test(statusNorm)) {
    return "Under Maintenance";
  }
  if (/inactive|offline|unavailable|retired|decommission/.test(statusNorm)) {
    return "Inactive";
  }
  if (!relationshipsReady) return "Unverified";
  if (/available|ready|idle|standby|free/.test(statusNorm)) return "Available";
  return "Unverified";
}

function extractScannedTokens(trip: AnyRow, stops: AnyRow[], events: AnyRow[]): Set<string> {
  const tokens = new Set<string>();
  const add = (value: unknown) => {
    const clean = String(value || "").trim().toLowerCase();
    if (clean) tokens.add(clean);
  };

  if (Array.isArray(trip.scanned_barcodes)) trip.scanned_barcodes.forEach(add);
  for (const stop of stops) {
    if (Array.isArray(stop.scanned_barcodes)) stop.scanned_barcodes.forEach(add);
  }
  for (const ev of events) {
    const remarks = String(ev.remarks || "");
    const metaMatch = remarks.match(/\[stop_meta:(\{.*\})\]/i);
    if (metaMatch) {
      try {
        const meta = JSON.parse(metaMatch[1]) as { scanned_barcodes?: unknown[] };
        if (Array.isArray(meta.scanned_barcodes)) meta.scanned_barcodes.forEach(add);
      } catch {
        // Ignore malformed metadata
      }
    }
    const statusText = String(ev.status || "").toLowerCase();
    if (statusText.includes("scan")) {
      const bareMatch = remarks.match(/barcode[=:\s]+([^\s,;|]+)/i);
      if (bareMatch?.[1]) add(bareMatch[1]);
    }
  }
  return tokens;
}

export type BuildVehicleCargoSnapshotInput = {
  capacityKg: number | null;
  trip: AnyRow | null;
  booking?: AnyRow | null;
  routePlan?: AnyRow | null;
  stops?: AnyRow[];
  events?: AnyRow[];
  proofOfDelivery?: AnyRow | null;
  parcels?: AnyRow[];
  supplyItems?: AnyRow[];
  supplyEvents?: AnyRow[];
  supplyStorageAvailable?: boolean;
  vehicleInspection?: Record<string, unknown> | null;
  cargoAcknowledgment?: Record<string, unknown> | null;
};

export function emptyVehicleCargoSnapshot(capacityKg: number | null, supplyStorageAvailable = true): FvmVehicleCargoSnapshot {
  return {
    hasActiveCargo: false,
    cargoType: "none",
    tripId: null,
    tripStatus: null,
    tripDisplayStatus: null,
    routeName: null,
    pickupLocation: null,
    deliveryDestination: null,
    currentStop: null,
    nextDestination: null,
    totalAssignedCount: 0,
    loadedCount: 0,
    pendingCount: 0,
    deliveredCount: 0,
    remainingInVehicleCount: 0,
    returnedCount: 0,
    failedCount: 0,
    fragileOrSpecialCount: 0,
    recordedWeightKg: null,
    remainingWeightKg: null,
    capacityKg,
    remainingCapacityKg: null,
    utilizationPct: null,
    completedStops: 0,
    totalStops: 0,
    remainingStops: 0,
    deliveryProgressPct: null,
    scannedBarcodesCount: 0,
    vehicleInspection: null,
    cargoAcknowledgment: null,
    pickupConfirmed: false,
    podRecorded: false,
    supplyStorageAvailable,
    items: [],
    stops: [],
    timeline: [],
  };
}

export function buildVehicleCargoSnapshot(input: BuildVehicleCargoSnapshotInput): FvmVehicleCargoSnapshot {
  const {
    capacityKg,
    trip,
    booking = null,
    routePlan = null,
    stops = [],
    events = [],
    proofOfDelivery = null,
    parcels = [],
    supplyItems = [],
    supplyEvents = [],
    supplyStorageAvailable = true,
    vehicleInspection = null,
    cargoAcknowledgment = null,
  } = input;

  if (!trip) {
    return emptyVehicleCargoSnapshot(capacityKg, supplyStorageAvailable);
  }

  const tripId = str(trip.id);
  const routeDetails = ((routePlan?.route_details || routePlan?.routeDetails || {}) as AnyRow);
  const routeName =
    firstNonEmpty(routeDetails, "route_name", "routeName", "name") ||
    firstNonEmpty(routePlan, "name", "route_name", "routeName") ||
    firstNonEmpty(trip, "route_name", "routeName");
  const pickupLocation =
    firstNonEmpty(trip, "from_location", "fromLocation", "pickup_location") ||
    firstNonEmpty(booking, "pickup_location") ||
    firstNonEmpty(routePlan, "pickup_location");
  const deliveryDestination =
    firstNonEmpty(trip, "to_location", "toLocation", "destination_location") ||
    firstNonEmpty(booking, "dropoff_location");

  const derived = deriveTripWorkflowState(trip, stops, events);
  const workflowStops = (derived.stops || []) as Array<Record<string, unknown>>;
  const tripDisplayStatus = String(derived.display_status || getTripDisplayStatus(trip) || str(trip.status) || "Assigned");
  const tripHasReturnTasks = Array.isArray(derived.active_return_tasks) && derived.active_return_tasks.length > 0;

  const isPickupCompleted =
    Boolean(trip.pickup_confirmed_at || trip.pickupConfirmedAt) ||
    workflowStops.some((stop) => {
      const stopType = String(stop.stop_type || stop.stop_role || "").toLowerCase();
      return stopType.includes("pickup") && normalizeWorkflowStopStatus(stop.status) === "completed";
    }) ||
    /picked_up|in_transit|out_for_delivery|in_progress|returning|delivered|completed/.test(
      String(trip.status || "").toLowerCase().replace(/[\s-]+/g, "_")
    );

  const scannedTokens = extractScannedTokens(trip, stops, events);

  // Build parcel outcome map from stops (dropoff / return / missing / failed)
  const parcelStopOutcome = new Map<string, string>();
  const parcelStopLocation = new Map<string, string>();
  for (const stop of workflowStops) {
    const stopType = String(stop.stop_type || stop.stop_role || "").toLowerCase();
    const stopStatus = normalizeWorkflowStopStatus(stop.status);
    const stopLoc = firstNonEmpty(stop, "name", "address");
    const stopParcelIds = Array.isArray(stop.parcel_ids) ? stop.parcel_ids.map(String) : [];
    const missingIds = Array.isArray(stop.missing_parcel_ids) ? stop.missing_parcel_ids.map(String) : [];
    const returnedIds = Array.isArray(stop.returned_parcel_ids) ? stop.returned_parcel_ids.map(String) : [];

    for (const pid of missingIds) parcelStopOutcome.set(pid, "missing");
    for (const pid of returnedIds) parcelStopOutcome.set(pid, "returned");
    if (!stopType.includes("pickup")) {
      for (const pid of stopParcelIds) {
        if (stopLoc && !parcelStopLocation.has(pid)) parcelStopLocation.set(pid, stopLoc);
        if (!parcelStopOutcome.has(pid)) {
          if (stopStatus === "completed") parcelStopOutcome.set(pid, "delivered");
          else if (stopStatus === "returned") parcelStopOutcome.set(pid, "returned");
          else if (stopStatus === "return_in_progress") parcelStopOutcome.set(pid, "returning");
          else if (stopStatus === "failed") parcelStopOutcome.set(pid, "failed");
          else if (stopStatus === "cancelled") parcelStopOutcome.set(pid, "cancelled");
        }
      }
    }
  }

  const supplyEventsByItem = new Map<string, FvmCargoManifestEvent[]>();
  for (const ev of supplyEvents) {
    const key = str(ev.supply_item_id);
    if (!key) continue;
    const list = supplyEventsByItem.get(key) || [];
    list.push({
      status: String(ev.status || "updated").replace(/[_-]+/g, " "),
      remarks: str(ev.remarks),
      createdAt: str(ev.created_at),
    });
    supplyEventsByItem.set(key, list);
  }

  const items: FvmCargoManifestItem[] = [];
  let recordedWeightSum = 0;
  let hasRecordedWeight = false;
  let remainingWeightSum = 0;

  // Deduplicate parcels by id
  const seenParcels = new Set<string>();
  for (const parcel of parcels) {
    const id = str(parcel.id);
    if (!id || seenParcels.has(id)) continue;
    seenParcels.add(id);

    const tracking = firstNonEmpty(parcel, "tracking_number", "trackingNumber");
    const displayRef = getSafeParcelRef(parcel);
    const scanned =
      scannedTokens.has(id.toLowerCase()) ||
      (tracking ? scannedTokens.has(tracking.toLowerCase()) : false) ||
      (str(parcel.qr_code) ? scannedTokens.has(String(parcel.qr_code).toLowerCase()) : false);

    const outcome = parcelStopOutcome.get(id) || (tracking ? parcelStopOutcome.get(tracking) : undefined);
    const state = classifyParcelCargoState(parcel.status, trip.status, isPickupCompleted, scanned, outcome);
    const weightKg = positiveNum(parcel.weight_kg ?? parcel.weightKg ?? parcel.actual_weight_kg);
    const quantity = positiveNum(parcel.quantity ?? parcel.package_count ?? parcel.parcel_count ?? parcel.bulk_parcel_count) ?? 1;
    const { isFragileOrSpecial, handlingNotes } = detectFragileOrSpecial(parcel);

    if (weightKg !== null) {
      recordedWeightSum += weightKg;
      hasRecordedWeight = true;
      if (state === "loaded" || state === "pending") remainingWeightSum += weightKg;
    }

    items.push({
      id,
      displayRef,
      kind: "parcel",
      title: firstNonEmpty(parcel, "parcel_type", "parcelType", "description", "item_name") || "Business Parcel",
      description: firstNonEmpty(parcel, "description", "notes"),
      category: firstNonEmpty(parcel, "parcel_type", "parcelType") || "Parcel",
      quantity,
      unit: quantity === 1 ? "pc" : "pcs",
      weightKg,
      dimensions: extractDimensions(parcel),
      status: String(outcome || parcel.status || state).replace(/[_-]+/g, " "),
      state,
      isFragileOrSpecial,
      handlingNotes,
      pickupLocation: firstNonEmpty(parcel, "pickup_address", "pickup_location") || pickupLocation,
      deliveryLocation:
        firstNonEmpty(parcel, "delivery_address", "dropoff_location", "destination_address", "destination", "address") ||
        parcelStopLocation.get(id) ||
        deliveryDestination,
      recipientOrDepartment: firstNonEmpty(parcel, "recipient_name", "recipientName", "customer_name"),
      scanned,
      updatedAt: firstNonEmpty(parcel, "updated_at", "collected_at", "received_at", "created_at"),
      events: [],
    });
  }

  for (const supply of supplyItems) {
    const id = str(supply.id);
    if (!id) continue;
    const state = classifySupplyCargoState(supply.status, tripHasReturnTasks);
    const weightKg = positiveNum(supply.weight_kg ?? supply.weightKg);
    const quantity = positiveNum(supply.quantity) ?? 1;
    const { isFragileOrSpecial, handlingNotes } = detectFragileOrSpecial(supply);
    const reqRef = String(supply.notes || "").match(/(?:SC_REQ|REQ_REF|PR)[=:\s]+([^\s;|,]+)/i)?.[1] || null;

    if (weightKg !== null) {
      recordedWeightSum += weightKg;
      hasRecordedWeight = true;
      if (state === "loaded" || state === "pending") remainingWeightSum += weightKg;
    }

    items.push({
      id,
      displayRef: reqRef || `SUP-${id.slice(0, 6).toUpperCase()}`,
      kind: "supply",
      title: firstNonEmpty(supply, "item_name", "name") || "Company Supply",
      description: firstNonEmpty(supply, "description"),
      category: firstNonEmpty(routeDetails, "supply_category", "supplyCategory") || "Company Supply",
      quantity,
      unit: firstNonEmpty(supply, "unit") || "unit",
      weightKg,
      dimensions: extractDimensions(supply),
      status: String(supply.status || state).replace(/[_-]+/g, " "),
      state,
      isFragileOrSpecial,
      handlingNotes: handlingNotes || firstNonEmpty(supply, "notes"),
      pickupLocation,
      deliveryLocation: firstNonEmpty(supply, "delivery_location") || deliveryDestination,
      recipientOrDepartment: firstNonEmpty(supply, "receiving_department"),
      scanned: state === "loaded" || state === "delivered",
      updatedAt: firstNonEmpty(supply, "updated_at", "created_at"),
      events: supplyEventsByItem.get(id) || [],
    });
  }

  // Fallback recorded trip load_kg if no item-level weights exist
  const tripLoadKg = positiveNum(trip.load_kg ?? booking?.cargo_weight ?? routeDetails.cargo_weight_kg);
  const recordedWeightKg = hasRecordedWeight
    ? Math.round(recordedWeightSum * 100) / 100
    : tripLoadKg !== null
      ? Math.round(tripLoadKg * 100) / 100
      : null;

  const loadedCount = items.filter((i) => i.state === "loaded").length;
  const pendingCount = items.filter((i) => i.state === "pending").length;
  const deliveredCount = items.filter((i) => i.state === "delivered").length;
  const returnedCount = items.filter((i) => i.state === "returned").length;
  const failedCount = items.filter((i) => i.state === "failed").length;
  const fragileOrSpecialCount = items.filter((i) => i.isFragileOrSpecial).length;
  const totalAssignedCount = items.length;
  const remainingInVehicleCount = loadedCount;

  const remainingWeightKg = hasRecordedWeight
    ? Math.round(remainingWeightSum * 100) / 100
    : null;
  const activeWeightForUtil = hasRecordedWeight ? remainingWeightSum : recordedWeightKg;
  const remainingCapacityKg =
    capacityKg !== null && activeWeightForUtil !== null
      ? Math.max(0, Math.round((capacityKg - activeWeightForUtil) * 100) / 100)
      : null;
  const utilizationPct =
    capacityKg !== null && capacityKg > 0 && activeWeightForUtil !== null
      ? Math.min(100, Math.round((activeWeightForUtil / capacityKg) * 1000) / 10)
      : null;

  const cargoStops: FvmCargoStopItem[] = workflowStops.map((stop, idx) => {
    const statusNorm = normalizeWorkflowStopStatus(stop.status);
    const parcelIds = Array.isArray(stop.parcel_ids) ? stop.parcel_ids : [];
    return {
      sequence: Number(stop.sequence ?? idx + 1),
      name: firstNonEmpty(stop, "name", "label") || `Stop ${Number(stop.sequence ?? idx + 1)}`,
      address: firstNonEmpty(stop, "address"),
      stopType: firstNonEmpty(stop, "stop_type", "stop_role") || "delivery",
      status: statusNorm,
      displayStatus: String(stop.display_status || statusNorm.replace(/_/g, " ")),
      completedAt: firstNonEmpty(stop, "completed_at"),
      parcelCount: parcelIds.length,
      isCurrent: Boolean(stop.is_current),
      isReturned: statusNorm === "returned" || statusNorm === "return_in_progress",
    };
  });

  const completedStops = cargoStops.filter((s) => s.status === "completed").length;
  const totalStops = cargoStops.length;
  const remainingStops = cargoStops.filter((s) => !["completed", "cancelled", "returned", "skipped"].includes(s.status)).length;
  const currentStopObj = cargoStops.find((s) => s.isCurrent) || cargoStops.find((s) => ["arrived", "in_progress"].includes(s.status)) || null;
  const nextStopObj = cargoStops.find((s) => s.status === "upcoming" || (s.isCurrent && s.sequence !== currentStopObj?.sequence)) || null;

  const deliveryProgressPct = (() => {
    if (totalAssignedCount > 0) {
      return Math.round(((deliveredCount + returnedCount) / totalAssignedCount) * 100);
    }
    if (totalStops > 0) {
      return Math.round((completedStops / totalStops) * 100);
    }
    const rawProgress = num(trip.progress);
    return rawProgress !== null ? Math.min(100, Math.max(0, Math.round(rawProgress))) : null;
  })();

  const timeline: FvmCargoTimelineEntry[] = [];
  for (const ev of events) {
    const cleanMsg = stripStopMeta(ev.remarks || "");
    if (!cleanMsg && !ev.status) continue;
    timeline.push({
      id: str(ev.id) || `trip-${timeline.length}`,
      status: String(ev.status || "Update"),
      message: cleanMsg || String(ev.status || "Trip update"),
      source: "trip",
      createdAt: str(ev.created_at),
    });
  }
  for (const ev of supplyEvents) {
    timeline.push({
      id: str(ev.id) || `supply-${timeline.length}`,
      status: `Supply ${String(ev.status || "updated").replace(/_/g, " ")}`,
      message: str(ev.remarks) || `Item marked ${String(ev.status || "updated").replace(/_/g, " ")}`,
      source: "supply",
      createdAt: str(ev.created_at),
    });
  }
  if (vehicleInspection) {
    timeline.push({
      id: `inspection-${tripId || "trip"}`,
      status: "Vehicle Inspection",
      message: str(vehicleInspection.remarks) || (vehicleInspection.cargo_verified ? "Pre-trip inspection & cargo verified" : "Pre-trip inspection recorded"),
      source: "inspection",
      createdAt: str(vehicleInspection.inspected_at),
    });
  }
  if (cargoAcknowledgment) {
    timeline.push({
      id: `ack-${tripId || "trip"}`,
      status: "Cargo Acknowledgment",
      message: `Acknowledged by ${str(cargoAcknowledgment.recipient_name) || "recipient"} (${str(cargoAcknowledgment.cargo_condition) || "good"})`,
      source: "acknowledgment",
      createdAt: str(cargoAcknowledgment.acknowledged_at),
    });
  }
  if (proofOfDelivery && (proofOfDelivery.delivered_at || proofOfDelivery.receiver_name || proofOfDelivery.delivery_photo_url)) {
    timeline.push({
      id: `pod-${tripId || "trip"}`,
      status: "Proof of Delivery",
      message: `Delivered${str(proofOfDelivery.receiver_name) ? ` to ${str(proofOfDelivery.receiver_name)}` : ""}`,
      source: "pod",
      createdAt: str(proofOfDelivery.delivered_at),
    });
  }
  timeline.sort((a, b) => {
    const tA = a.createdAt ? Date.parse(a.createdAt) : 0;
    const tB = b.createdAt ? Date.parse(b.createdAt) : 0;
    return (Number.isFinite(tB) ? tB : 0) - (Number.isFinite(tA) ? tA : 0);
  });

  const hasParcels = items.some((i) => i.kind === "parcel");
  const hasSupplies = items.some((i) => i.kind === "supply");
  const purpose = `${String(routeDetails.transport_purpose || routeDetails.purpose || booking?.transport_purpose || "")}`.toLowerCase();
  const cargoType: FvmVehicleCargoSnapshot["cargoType"] =
    hasParcels && hasSupplies
      ? "mixed"
      : hasSupplies || purpose.includes("supply")
        ? "company_supply"
        : hasParcels || purpose.includes("parcel")
          ? "business_parcel"
          : "none";

  return {
    hasActiveCargo: Boolean(tripId) && (totalAssignedCount > 0 || recordedWeightKg !== null || cargoType !== "none"),
    cargoType,
    tripId,
    tripStatus: str(trip.status),
    tripDisplayStatus,
    routeName,
    pickupLocation,
    deliveryDestination,
    currentStop: currentStopObj?.name || null,
    nextDestination: nextStopObj?.name || deliveryDestination,
    totalAssignedCount,
    loadedCount,
    pendingCount,
    deliveredCount,
    remainingInVehicleCount,
    returnedCount,
    failedCount,
    fragileOrSpecialCount,
    recordedWeightKg,
    remainingWeightKg,
    capacityKg,
    remainingCapacityKg,
    utilizationPct,
    completedStops,
    totalStops,
    remainingStops,
    deliveryProgressPct,
    scannedBarcodesCount: scannedTokens.size,
    vehicleInspection,
    cargoAcknowledgment,
    pickupConfirmed: isPickupCompleted,
    podRecorded: Boolean(proofOfDelivery?.delivery_photo_url || proofOfDelivery?.receiver_signature_url || proofOfDelivery?.delivered_at),
    supplyStorageAvailable,
    items,
    stops: cargoStops,
    timeline: timeline.slice(0, 40),
  };
}

export type BuildFvmFleetOverviewInput = {
  vehicles: AnyRow[];
  trips: AnyRow[];
  maintenance: AnyRow[];
  designatedByVehicleId: Map<string, { driverId: string; driverName: string; source: string }>;
  barangaysByDriverId: Map<string, string[]>;
  driverPhoneById: Map<string, string>;
  driverNameById: Map<string, string>;
  canonicalDriverByVehicleId: Map<string, string>;
  cargoByVehicleId: Map<string, FvmVehicleCargoSnapshot>;
  relationshipsReady: boolean;
  nowMs?: number;
};

export function isAssignedPendingCargoTrip(trip: AnyRow | null | undefined): boolean {
  if (!trip) return false;
  if (
    isTripCompletedWorkflow(trip) ||
    isTripCancelledWorkflow(trip) ||
    isTripReturnedWorkflow(trip)
  ) {
    return false;
  }
  const status = String(trip.status || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  const isPendingOrAssigned = ["pending", "assigned", "accepted", "scheduled", "ready", "planned"].includes(status);
  return isPendingOrAssigned && Boolean(str(trip.driver_id ?? trip.driverId) && str(trip.vehicle_id ?? trip.vehicleId));
}

export function buildFvmFleetOverview(input: BuildFvmFleetOverviewInput): {
  summary: FvmFleetOverviewSummary;
  vehicles: FvmFleetOverviewVehicle[];
} {
  const nowMs = input.nowMs ?? Date.now();
  const overviewVehicles: FvmFleetOverviewVehicle[] = [];

  for (const vehicle of input.vehicles) {
    const id = str(vehicle.id ?? vehicle.vehicle_id);
    if (!id) continue;

    const plateNumber = firstNonEmpty(vehicle, "plate_number", "plateNumber", "registration_number") || id;
    const vehicleType = firstNonEmpty(vehicle, "vehicle_type", "vehicleType", "type") || "Unspecified";
    const model = firstNonEmpty(vehicle, "model");
    const capacityKg = positiveNum(vehicle.capacity_kg ?? vehicle.capacityKg ?? vehicle.capacity);
    const workflowMode = determineWorkflowForVehicle(vehicleType);
    const visualKind = resolveVisualVehicleKind(vehicleType, model);

    const isPendingTrip = (t: AnyRow) => {
      const s = String(t.status || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
      return ["pending", "draft", "planned", "unassigned", "queued", "created"].includes(s);
    };
    const isActuallyActiveTrip = (t: AnyRow) => isTripActiveWorkflow(t) && !isPendingTrip(t);

    const vehTrips = input.trips.filter((t) => String(t.vehicle_id ?? t.vehicleId ?? "") === id);
    const activeTrip = vehTrips.find(isActuallyActiveTrip) || null;
    const activeTripsCount = vehTrips.filter(isActuallyActiveTrip).length;
    const completedTripsCount = vehTrips.filter((t) => isTripCompletedWorkflow(t)).length;
    const pendingTripsCount = vehTrips.filter(
      (t) =>
        isPendingTrip(t) ||
        (!isTripCompletedWorkflow(t) &&
          !isTripActiveWorkflow(t) &&
          !isTripCancelledWorkflow(t) &&
          !isTripReturnedWorkflow(t) &&
          !isTripReturningWorkflow(t))
    ).length;

    const vehMaintenance = input.maintenance.filter((m) => String(m.vehicle_id ?? m.vehicleId ?? "") === id);
    const maint = deriveMaintenanceSummary(vehicle, vehMaintenance, nowMs);
    const operationalStatus = deriveOperationalStatus(vehicle, Boolean(activeTrip), maint.status, input.relationshipsReady);

    const designated = input.designatedByVehicleId.get(id) || null;
    const assignedDriverId =
      str(activeTrip?.driver_id ?? activeTrip?.driverId) ||
      designated?.driverId ||
      input.canonicalDriverByVehicleId.get(id) ||
      str(vehicle.driver_id);
    const driverName =
      (assignedDriverId ? input.driverNameById.get(assignedDriverId) : null) ||
      designated?.driverName ||
      firstNonEmpty(vehicle, "driver", "driver_name", "driverName") ||
      firstNonEmpty(activeTrip, "driver_name", "driverName");
    const driverPhone = assignedDriverId ? input.driverPhoneById.get(assignedDriverId) || null : null;
    const designatedBarangays = assignedDriverId ? input.barangaysByDriverId.get(assignedDriverId) || [] : [];

    const cargo = input.cargoByVehicleId.get(id) || emptyVehicleCargoSnapshot(capacityKg, true);
    const isAssigned = Boolean(activeTrip || designated || assignedDriverId || input.canonicalDriverByVehicleId.has(id));
    const documentAttention = hasDocumentAttention(vehicle, nowMs);

    overviewVehicles.push({
      id,
      plateNumber,
      vehicleType,
      visualKind,
      manufacturer: firstNonEmpty(vehicle, "manufacturer", "brand", "make"),
      model,
      year: positiveNum(vehicle.year),
      fuelType: firstNonEmpty(vehicle, "fuel_type", "fuelType"),
      mileage: num(vehicle.mileage ?? vehicle.odometer),
      capacityKg,
      status: firstNonEmpty(vehicle, "status") || operationalStatus,
      operationalStatus,
      isAssigned,
      isPermanentDesignated: Boolean(designated),
      workflowMode,
      workflowLabel: WORKFLOW_SHORT_LABELS[workflowMode],
      driverId: assignedDriverId,
      driverName,
      driverPhone,
      designatedBarangays,
      maintenanceStatus: maint.status,
      maintenanceLabel: maint.label,
      nextMaintenanceDate: maint.nextMaintenanceDate,
      lastMaintenanceDate: maint.lastMaintenanceDate,
      registrationExpiry: firstNonEmpty(vehicle, "registration_expiry", "registrationExpiry"),
      insuranceExpiry: firstNonEmpty(vehicle, "insurance_expiry", "insuranceExpiry"),
      documentAttention,
      completedTripsCount,
      pendingTripsCount,
      activeTripsCount,
      activeTripId: activeTrip ? str(activeTrip.id) : null,
      activeTripDestination: cargo.deliveryDestination || firstNonEmpty(activeTrip, "to_location", "toLocation"),
      activeTripStatus: activeTrip ? cargo.tripDisplayStatus || getTripDisplayStatus(activeTrip) : null,
      assignedParcelsCount: cargo.totalAssignedCount,
      deliveredParcelsCount: cargo.deliveredCount,
      remainingParcelsCount: cargo.loadedCount + cargo.pendingCount,
      failedParcelsCount: cargo.failedCount,
      returnedParcelsCount: cargo.returnedCount,
      cargo,
    });
  }

  const summary: FvmFleetOverviewSummary = {
    total: overviewVehicles.length,
    available: overviewVehicles.filter((v) => v.operationalStatus === "Available").length,
    assigned: overviewVehicles.filter((v) => v.isAssigned).length,
    active: overviewVehicles.filter((v) => v.operationalStatus === "On Trip").length,
    underMaintenance: overviewVehicles.filter((v) => v.operationalStatus === "Under Maintenance").length,
    unavailable: overviewVehicles.filter((v) => v.operationalStatus === "Inactive").length,
    withActiveCargo: overviewVehicles.filter((v) => v.cargo.hasActiveCargo).length,
    totalAssignedItems: overviewVehicles.reduce((sum, v) => sum + v.cargo.totalAssignedCount, 0),
    totalInVehicleItems: overviewVehicles.reduce((sum, v) => sum + v.cargo.remainingInVehicleCount, 0),
    totalDeliveredItems: overviewVehicles.reduce((sum, v) => sum + v.cargo.deliveredCount, 0),
    totalFailedItems: overviewVehicles.reduce((sum, v) => sum + v.cargo.failedCount, 0),
    totalReturnedItems: overviewVehicles.reduce((sum, v) => sum + v.cargo.returnedCount, 0),
    totalFragileItems: overviewVehicles.reduce((sum, v) => sum + v.cargo.fragileOrSpecialCount, 0),
    motorcycleCount: overviewVehicles.filter((v) => v.workflowMode === "motorcycle_last_mile").length,
    bulkVehicleCount: overviewVehicles.filter((v) => v.workflowMode === "truck_bulk_transport").length,
    permanentDesignatedCount: overviewVehicles.filter((v) => v.isPermanentDesignated).length,
    maintenanceAttentionCount: overviewVehicles.filter((v) =>
      ["in_progress", "overdue", "due_soon"].includes(v.maintenanceStatus)
    ).length,
    documentAttentionCount: overviewVehicles.filter((v) => v.documentAttention).length,
  };

  return { summary, vehicles: overviewVehicles };
}
