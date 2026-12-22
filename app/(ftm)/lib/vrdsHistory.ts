/**
 * Pure VRDS Transportation History & Audit Engine.
 *
 * Strictly operational: zero salary, incentive, bonus, payroll, or physical
 * telemetry/sensor/camera fields. Scoped to Metro Manila (NCR) operations.
 *
 * Deduplicates records deterministically by key:
 *   - trip:<tripId>        Closed trips (completed, returned, cancelled, failed/missing)
 *   - parcel:<parcelId>    Individual terminal parcels (included even when parent trip is active)
 *   - supply:<itemId>      Individual terminal supply items (from trip_supply_items / requests)
 *   - request:<requestId>  Terminal transportation requests not already represented by a closed trip
 */

import { classifyVehicleCategory, type VehicleCategoryKey } from "./driverIncentives";
import { isMetroManilaLocation } from "./metroManilaGeo";
import { extractBarangayArea } from "./motorcycleOperations";
import {
  determineWorkflowForVehicle,
  type TransportationWorkflowMode,
} from "./transportationWorkflows";
import {
  deriveTripWorkflowState,
  isTripCancelledWorkflow,
  isTripClosedHistoryWorkflow,
  isTripCompletedWorkflow,
  isTripMissingWorkflow,
  isTripReturnedWorkflow,
  stripStopMeta,
  type TripOutcomeSummary,
  type WorkflowStopRecord,
} from "./tripWorkflow";
import type { IncomingTransportRequest } from "./incomingTransportTypes";

export type VrdsHistoryTabId =
  | "all"
  | "completed_deliveries"
  | "completed_trips"
  | "failed_deliveries"
  | "returned_parcels"
  | "cancelled_requests"
  | "returned_supplies";

export type VrdsHistoryCategory = "Parcel Delivery" | "Company Supplies" | "Mixed Cargo";

export type VrdsHistoryStatus =
  | "Completed"
  | "Delivered"
  | "Failed"
  | "Returned"
  | "Cancelled"
  | "Rejected"
  | "Missing Parcel";

export type VrdsHistoryCargoItem = {
  id: string;
  reference: string;
  itemKind: "parcel" | "supply";
  name: string;
  category: string;
  quantity: number;
  unit: string;
  weightKg: number | null;
  dimensions: string | null;
  fragile: boolean;
  handlingInstructions: string | null;
  status: string;
  recipientName: string | null;
  destinationAddress: string | null;
  proofUrl: string | null;
  returnProofUrl: string | null;
  failureReason: string | null;
  updatedAt: string | null;
};

export type VrdsHistoryTimelineEntry = {
  id: string;
  status: string;
  message: string;
  actorName: string | null;
  source: "trip" | "stop" | "parcel" | "supply" | "request";
  timestamp: string | null;
};

export type VrdsHistoryVehicleInspection = {
  inspectedAt: string | null;
  brakesOk: boolean;
  tiresOk: boolean;
  lightsOk: boolean;
  cargoLocksOk: boolean;
  fuelChecked: boolean;
  cargoVerified: boolean;
  remarks: string | null;
};

export type VrdsHistoryCargoAcknowledgment = {
  acknowledgedAt: string | null;
  recipientName: string | null;
  cargoCondition: string;
  deliveredQuantity: number | null;
  remarks: string | null;
};

export type VrdsHistoryQuantities = {
  totalParcels: number;
  deliveredParcels: number;
  failedParcels: number;
  returnedParcels: number;
  totalSupplies: number;
  deliveredSupplies: number;
  failedSupplies: number;
  returnedSupplies: number;
};

export type VrdsHistoryRecord = {
  id: string;
  recordKind: "trip" | "parcel" | "supply" | "request";
  reference: string;
  parentTripId: string | null;
  requestReference: string | null;
  tripIsStillActive: boolean;
  transportationType: VrdsHistoryCategory;
  workflowMode: TransportationWorkflowMode;
  assignedDriverId: string | null;
  assignedDriverName: string;
  driverPhone: string | null;
  assignedVehicleId: string | null;
  assignedVehiclePlate: string;
  vehicleType: string;
  vehicleCategory: VehicleCategoryKey;
  branch: string;
  barangay: string;
  designatedBarangays: string[];
  deliveryBatchLabel: string | null;
  cargoQuantity: number;
  cargoUnitLabel: string;
  quantities: VrdsHistoryQuantities;
  deliveryStatus: VrdsHistoryStatus;
  rawStatus: string;
  completionDate: string | null;
  tabs: VrdsHistoryTabId[];
  pickupLocation: {
    name: string;
    address: string;
    contactName: string | null;
    contactPhone: string | null;
    timestamp: string | null;
  };
  deliveryLocations: Array<{
    name: string;
    address: string;
    recipientName: string | null;
    recipientPhone: string | null;
    status: string;
    timestamp: string | null;
  }>;
  requestDetails: {
    department: string | null;
    requesterName: string | null;
    requesterContact: string | null;
    priority: string | null;
    purpose: string | null;
    requestedDeliveryDate: string | null;
    notes: string | null;
  } | null;
  cargoManifest: VrdsHistoryCargoItem[];
  proofOfPickup: {
    photoUrl: string | null;
    signatureUrl: string | null;
    receiverName: string | null;
    timestamp: string | null;
    notes: string | null;
  } | null;
  proofOfDelivery: {
    photoUrl: string | null;
    signatureUrl: string | null;
    receiverName: string | null;
    timestamp: string | null;
    notes: string | null;
    scannedBarcodes: string[];
  } | null;
  returnProof: {
    photoUrl: string | null;
    signatureUrl: string | null;
    receiverName: string | null;
    scanResult: string | null;
    scanFallbackReason: string | null;
    scannedBarcodes: string[];
    timestamp: string | null;
    returnDestination: string | null;
    remarks: string | null;
  } | null;
  failureReason: string | null;
  cancellationReason: string | null;
  vehicleInspection: VrdsHistoryVehicleInspection | null;
  cargoAcknowledgment: VrdsHistoryCargoAcknowledgment | null;
  statusHistory: VrdsHistoryTimelineEntry[];
};

export type VrdsHistorySummary = {
  completedDeliveries: number;
  deliveredParcels: number;
  deliveredSupplies: number;
  completedTrips: number;
  failedDeliveries: number;
  returnedParcels: number;
  cancelledRequests: number;
  returnedSupplies: number;
  deliverySuccessRatePct: number | null;
  totalRecords: number;
};

export type VrdsHistoryFilterOptions = {
  drivers: string[];
  vehicles: string[];
  vehicleTypes: string[];
  branches: string[];
  barangays: string[];
  categories: VrdsHistoryCategory[];
  statuses: VrdsHistoryStatus[];
};

export type VrdsHistoryPayload = {
  summary: VrdsHistorySummary;
  tabCounts: Record<VrdsHistoryTabId, number>;
  filterOptions: VrdsHistoryFilterOptions;
  records: VrdsHistoryRecord[];
};

export const VRDS_HISTORY_TABS: Array<{ id: VrdsHistoryTabId; label: string }> = [
  { id: "all", label: "All History" },
  { id: "completed_deliveries", label: "Completed Deliveries" },
  { id: "completed_trips", label: "Completed Trips" },
  { id: "failed_deliveries", label: "Failed Deliveries" },
  { id: "returned_parcels", label: "Returned Parcels" },
  { id: "cancelled_requests", label: "Cancelled Requests" },
  { id: "returned_supplies", label: "Returned Supplies" },
];

type AnyRow = Record<string, unknown>;

export type BuildVrdsHistoryInput = {
  trips: AnyRow[];
  tripStopsByTripId: Map<string, AnyRow[]>;
  tripEventsByTripId: Map<string, AnyRow[]>;
  proofByTripId: Map<string, AnyRow>;
  bookingsById: Map<string, AnyRow>;
  routePlansById: Map<string, AnyRow>;
  routePlansByTripId: Map<string, AnyRow>;
  vehiclesById: Map<string, AnyRow>;
  driversById: Map<string, { fullName: string; phone: string | null }>;
  designatedByVehicleId: Map<string, { driverId: string; driverName: string }>;
  barangaysByDriverId: Map<string, string[]>;
  branches: Array<{ id: string; branch_code: string; branch_name: string; city_municipality?: string | null }>;
  parcels: AnyRow[];
  tripSupplyItems: AnyRow[];
  supplyEventsByTripId: Map<string, AnyRow[]>;
  incomingRequests: IncomingTransportRequest[];
};

function cleanStr(val: unknown): string | null {
  const s = String(val ?? "").trim();
  return s ? s : null;
}

function posNum(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseTripNotesMetadata(notesText: unknown): {
  vehicleInspection: VrdsHistoryVehicleInspection | null;
  cargoAcknowledgment: VrdsHistoryCargoAcknowledgment | null;
} {
  const text = String(notesText || "");
  let vehicleInspection: VrdsHistoryVehicleInspection | null = null;
  let cargoAcknowledgment: VrdsHistoryCargoAcknowledgment | null = null;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    const inspMatch = /^\[VEHICLE_INSPECTION\s+([^\]]+)\]\s*(.*)$/.exec(trimmed);
    if (inspMatch) {
      const rest = inspMatch[2] || "";
      const noteMatch = /\bnote=(.+)$/.exec(rest);
      vehicleInspection = {
        inspectedAt: inspMatch[1].trim() || null,
        brakesOk: /\bbrakes=OK\b/i.test(rest),
        tiresOk: /\btires=OK\b/i.test(rest),
        lightsOk: /\blights=OK\b/i.test(rest),
        cargoLocksOk: /\blocks=OK\b/i.test(rest),
        fuelChecked: /\bfuel=OK\b/i.test(rest),
        cargoVerified: /\bcargo=VERIFIED\b/i.test(rest),
        remarks: noteMatch ? noteMatch[1].trim() : null,
      };
    }
    const ackMatch = /^\[CARGO_ACK\s+([^\]]+)\]\s*(.*)$/.exec(trimmed);
    if (ackMatch) {
      const rest = ackMatch[2] || "";
      const recMatch = /\brecipient=(.+?)(?=\s+(?:condition|qty|note)=|$)/.exec(rest);
      const condMatch = /\bcondition=([^\s]+)/.exec(rest);
      const qtyMatch = /\bqty=([0-9.]+)/.exec(rest);
      const noteMatch = /\bnote=(.+)$/.exec(rest);
      cargoAcknowledgment = {
        acknowledgedAt: ackMatch[1].trim() || null,
        recipientName: recMatch ? recMatch[1].trim() : null,
        cargoCondition: condMatch ? condMatch[1].trim() : "good",
        deliveredQuantity: qtyMatch ? Number(qtyMatch[1]) : null,
        remarks: noteMatch ? noteMatch[1].trim() : null,
      };
    }
  }
  return { vehicleInspection, cargoAcknowledgment };
}

function normalizeStatusKey(raw: unknown): string {
  return String(raw ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function classifyTerminalParcelStatus(statusRaw: unknown): VrdsHistoryStatus | null {
  const s = normalizeStatusKey(statusRaw);
  if (!s) return null;
  if (/^(delivered|completed|complete)$/.test(s)) return "Delivered";
  if (/^(returned|returned_to_origin|return_completed)$/.test(s)) return "Returned";
  if (/^(cancelled|canceled)$/.test(s)) return "Cancelled";
  if (/^(rejected)$/.test(s)) return "Rejected";
  if (/missing/.test(s)) return "Missing Parcel";
  if (/fail|undeliver|damaged|lost/.test(s)) return "Failed";
  return null;
}

function classifyTerminalSupplyStatus(statusRaw: unknown): VrdsHistoryStatus | null {
  const s = normalizeStatusKey(statusRaw);
  if (!s) return null;
  if (/^(delivered|completed|complete)$/.test(s)) return "Delivered";
  if (/^(returned|returned_to_origin|return_completed)$/.test(s)) return "Returned";
  if (/^(cancelled|canceled)$/.test(s)) return "Cancelled";
  if (/^(rejected)$/.test(s)) return "Rejected";
  if (/^(failed|issue|damaged|missing|undeliverable)$/.test(s)) return "Failed";
  return null;
}

function isFragileText(...values: unknown[]): boolean {
  const combined = values.map((v) => String(v ?? "")).join(" ").toLowerCase();
  return /\b(fragile|glass|liquid|perishable|handle with care|breakables|electronics|hazardous)\b/.test(combined);
}

function extractDimensionsText(row: AnyRow): string | null {
  const direct = cleanStr(row.dimensions_text ?? row.dimensions_cm ?? row.dimensions);
  if (direct) return direct;
  const l = posNum(row.length_cm ?? row.length);
  const w = posNum(row.width_cm ?? row.width);
  const h = posNum(row.height_cm ?? row.height);
  if (l && w && h) return `${l}×${w}×${h} cm`;
  return null;
}

function formatQtyLabel(qty: number, unit: "parcel" | "supply" | "item"): string {
  const safe = Math.max(0, Math.round(qty));
  if (unit === "parcel") return `${safe} ${safe === 1 ? "parcel" : "parcels"}`;
  if (unit === "supply") return `${safe} ${safe === 1 ? "supply" : "supplies"}`;
  return `${safe} ${safe === 1 ? "item" : "items"}`;
}

function pickLatestIso(...values: unknown[]): string | null {
  let bestMs = -1;
  let bestIso: string | null = null;
  for (const val of values) {
    if (!val) continue;
    const raw = String(val).trim();
    if (!raw) continue;
    const ms = Date.parse(raw);
    if (Number.isFinite(ms) && ms > bestMs) {
      bestMs = ms;
      bestIso = raw;
    }
  }
  return bestIso;
}

function resolveBranchLabel(
  branches: BuildVrdsHistoryInput["branches"],
  ...hints: unknown[]
): string {
  const texts = hints.map((h) => String(h ?? "").trim()).filter(Boolean);
  if (!texts.length) return "Binondo Main Hub";
  const joined = texts.join(" ").toLowerCase();
  for (const b of branches) {
    if (b.branch_name && joined.includes(b.branch_name.toLowerCase())) return b.branch_name;
    if (b.branch_code && joined.includes(b.branch_code.toLowerCase())) return b.branch_name;
  }
  for (const b of branches) {
    if (b.city_municipality && joined.includes(b.city_municipality.toLowerCase())) return b.branch_name;
  }
  return texts[0]!.slice(0, 60);
}

function resolveBarangayLabel(
  address: string,
  city?: string | null,
  lat?: unknown,
  lng?: unknown
): string {
  const raw = address.trim();
  if (!raw && !city) return "Metro Manila";
  const nLat = Number(lat);
  const nLng = Number(lng);
  const area = extractBarangayArea(
    raw,
    city || null,
    Number.isFinite(nLat) ? nLat : null,
    Number.isFinite(nLng) ? nLng : null
  );
  if (!area.label || /demo\s+city/i.test(area.label)) return "Metro Manila";
  return area.label;
}

function emptyQuantities(): VrdsHistoryQuantities {
  return {
    totalParcels: 0,
    deliveredParcels: 0,
    failedParcels: 0,
    returnedParcels: 0,
    totalSupplies: 0,
    deliveredSupplies: 0,
    failedSupplies: 0,
    returnedSupplies: 0,
  };
}

function collectTripParcelIds(
  trip: AnyRow,
  booking: AnyRow | undefined,
  routePlan: AnyRow | undefined,
  stops: AnyRow[]
): string[] {
  const ids = new Set<string>();
  const add = (v: unknown) => {
    const clean = String(v ?? "").trim();
    if (clean) ids.add(clean);
  };
  for (const source of [trip.parcel_ids, booking?.parcel_ids]) {
    if (Array.isArray(source)) source.forEach(add);
  }
  const cargoDesc = String(booking?.cargo_description || "");
  const encoded = cargoDesc.match(/parcel_ids=([^;\s]+)/i)?.[1];
  if (encoded) encoded.split(",").forEach(add);
  const routeDetails = ((routePlan?.route_details || routePlan?.routeDetails || {}) as AnyRow);
  if (Array.isArray(routeDetails.included_parcel_ids)) {
    routeDetails.included_parcel_ids.forEach(add);
  }
  for (const stop of stops) {
    if (Array.isArray(stop.parcel_ids)) stop.parcel_ids.forEach(add);
    if (Array.isArray(stop.parcelEvents)) {
      for (const ev of stop.parcelEvents) {
        if (ev && typeof ev === "object") add((ev as AnyRow).parcelId ?? (ev as AnyRow).parcel_id);
      }
    }
  }
  return [...ids];
}

function sortTimeline(entries: VrdsHistoryTimelineEntry[]): VrdsHistoryTimelineEntry[] {
  return [...entries].sort((a, b) => {
    const ta = a.timestamp ? Date.parse(a.timestamp) : 0;
    const tb = b.timestamp ? Date.parse(b.timestamp) : 0;
    return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0);
  });
}

function isSupplyCategoryHint(value: unknown): boolean {
  return /suppl|transfer|warehouse|interdepartment/i.test(String(value ?? ""));
}

export function computeVrdsHistoryTabCounts(
  records: VrdsHistoryRecord[]
): Record<VrdsHistoryTabId, number> {
  const counts: Record<VrdsHistoryTabId, number> = {
    all: records.length,
    completed_deliveries: 0,
    completed_trips: 0,
    failed_deliveries: 0,
    returned_parcels: 0,
    cancelled_requests: 0,
    returned_supplies: 0,
  };
  for (const rec of records) {
    for (const tab of rec.tabs) {
      if (tab !== "all") counts[tab] += 1;
    }
  }
  return counts;
}

export function computeVrdsHistorySummary(records: VrdsHistoryRecord[]): VrdsHistorySummary {
  const parcelTripIds = new Set<string>();
  const supplyTripIds = new Set<string>();
  for (const rec of records) {
    if (rec.recordKind === "parcel" && rec.parentTripId) parcelTripIds.add(rec.parentTripId);
    if (rec.recordKind === "supply" && rec.parentTripId) supplyTripIds.add(rec.parentTripId);
  }

  let completedDeliveries = 0;
  let deliveredParcels = 0;
  let deliveredSupplies = 0;
  let completedTrips = 0;
  let failedDeliveries = 0;
  let returnedParcels = 0;
  let cancelledRequests = 0;
  let returnedSupplies = 0;

  for (const rec of records) {
    if (rec.recordKind === "trip") {
      const tripId = rec.id.replace(/^trip:/, "");
      if (rec.deliveryStatus === "Completed" || rec.deliveryStatus === "Delivered") {
        completedTrips += 1;
        if (!parcelTripIds.has(tripId) && !supplyTripIds.has(tripId)) {
          completedDeliveries += 1;
        }
      } else if (rec.deliveryStatus === "Cancelled" || rec.deliveryStatus === "Rejected") {
        cancelledRequests += 1;
      } else if (rec.deliveryStatus === "Returned") {
        if (!parcelTripIds.has(tripId) && !supplyTripIds.has(tripId)) {
          if (rec.transportationType === "Company Supplies") returnedSupplies += 1;
          else returnedParcels += 1;
        }
      } else if (rec.deliveryStatus === "Failed" || rec.deliveryStatus === "Missing Parcel") {
        if (!parcelTripIds.has(tripId) && !supplyTripIds.has(tripId)) {
          failedDeliveries += 1;
        }
      }
      if (!parcelTripIds.has(tripId)) deliveredParcels += rec.quantities.deliveredParcels;
      if (!supplyTripIds.has(tripId)) deliveredSupplies += rec.quantities.deliveredSupplies;
    } else if (rec.recordKind === "parcel") {
      if (rec.deliveryStatus === "Delivered" || rec.deliveryStatus === "Completed") {
        completedDeliveries += 1;
        deliveredParcels += Math.max(1, rec.cargoQuantity);
      } else if (rec.deliveryStatus === "Failed" || rec.deliveryStatus === "Missing Parcel") {
        failedDeliveries += 1;
      } else if (rec.deliveryStatus === "Returned") {
        returnedParcels += 1;
      } else if (rec.deliveryStatus === "Cancelled" || rec.deliveryStatus === "Rejected") {
        cancelledRequests += 1;
      }
    } else if (rec.recordKind === "supply") {
      if (rec.deliveryStatus === "Delivered" || rec.deliveryStatus === "Completed") {
        completedDeliveries += 1;
        deliveredSupplies += Math.max(1, rec.cargoQuantity);
      } else if (rec.deliveryStatus === "Failed" || rec.deliveryStatus === "Missing Parcel") {
        failedDeliveries += 1;
      } else if (rec.deliveryStatus === "Returned") {
        returnedSupplies += 1;
      } else if (rec.deliveryStatus === "Cancelled" || rec.deliveryStatus === "Rejected") {
        cancelledRequests += 1;
      }
    } else if (rec.recordKind === "request") {
      if (rec.deliveryStatus === "Cancelled" || rec.deliveryStatus === "Rejected") {
        cancelledRequests += 1;
      } else if (rec.deliveryStatus === "Returned") {
        if (rec.transportationType === "Company Supplies") returnedSupplies += 1;
        else returnedParcels += 1;
      } else if (rec.deliveryStatus === "Completed" || rec.deliveryStatus === "Delivered") {
        completedDeliveries += 1;
        deliveredSupplies += rec.quantities.deliveredSupplies;
      }
    }
  }

  const outcomeDenom = completedDeliveries + failedDeliveries + returnedParcels + returnedSupplies;
  const deliverySuccessRatePct =
    outcomeDenom > 0 ? Math.round((completedDeliveries / outcomeDenom) * 1000) / 10 : null;

  return {
    completedDeliveries,
    deliveredParcels,
    deliveredSupplies,
    completedTrips,
    failedDeliveries,
    returnedParcels,
    cancelledRequests,
    returnedSupplies,
    deliverySuccessRatePct,
    totalRecords: records.length,
  };
}

export function buildVrdsHistory(input: BuildVrdsHistoryInput): VrdsHistoryPayload {
  const tripById = new Map<string, AnyRow>();
  for (const t of input.trips) {
    if (t.id != null) tripById.set(String(t.id), t);
  }

  const parcelById = new Map<string, AnyRow>();
  for (const p of input.parcels) {
    if (p.id != null) parcelById.set(String(p.id), p);
  }

  // Index incoming requests by trip_id / booking_id / route_plan_id
  const requestByTripId = new Map<string, IncomingTransportRequest>();
  const requestByBookingId = new Map<string, IncomingTransportRequest>();
  const requestByRoutePlanId = new Map<string, IncomingTransportRequest>();
  for (const req of input.incomingRequests) {
    if (req.trip_id) requestByTripId.set(String(req.trip_id), req);
    if (req.booking_id) requestByBookingId.set(String(req.booking_id), req);
    if (req.route_plan_id) requestByRoutePlanId.set(String(req.route_plan_id), req);
  }

  const supplyItemsByTripId = new Map<string, AnyRow[]>();
  for (const item of input.tripSupplyItems) {
    const tid = String(item.trip_id ?? "").trim();
    if (!tid) continue;
    supplyItemsByTripId.set(tid, [...(supplyItemsByTripId.get(tid) || []), item]);
  }

  const recordsById = new Map<string, VrdsHistoryRecord>();
  const representedRequestIds = new Set<string>();
  const closedTripIds = new Set<string>();
  const emittedSupplyItemKeys = new Set<string>();

  const resolveDriverVehicle = (
    trip: AnyRow | undefined,
    fallbackDriverId?: unknown,
    fallbackVehicleId?: unknown,
    fallbackDriverName?: unknown,
    fallbackVehiclePlate?: unknown
  ) => {
    const vehicleId = cleanStr(trip?.vehicle_id ?? fallbackVehicleId);
    const vehicle = vehicleId ? input.vehiclesById.get(vehicleId) : undefined;
    const designated = vehicleId ? input.designatedByVehicleId.get(vehicleId) : undefined;
    const driverId = cleanStr(trip?.driver_id ?? fallbackDriverId ?? designated?.driverId);
    const driverInfo = driverId ? input.driversById.get(driverId) : undefined;
    const assignedDriverName =
      driverInfo?.fullName ||
      cleanStr(trip?.driver_name ?? trip?.driverName ?? fallbackDriverName ?? designated?.driverName) ||
      "Unassigned";
    const assignedVehiclePlate =
      cleanStr(vehicle?.plate_number ?? vehicle?.plateNumber ?? trip?.vehicle_plate ?? trip?.vehiclePlate ?? fallbackVehiclePlate) ||
      "Unassigned";
    const vehicleType =
      cleanStr(vehicle?.vehicle_type ?? vehicle?.vehicleType ?? vehicle?.type ?? trip?.vehicle_type) ||
      "Delivery Vehicle";
    const vehicleCategory = classifyVehicleCategory(vehicleType);
    const workflowMode = determineWorkflowForVehicle(vehicleType);
    const designatedBarangays = driverId ? input.barangaysByDriverId.get(driverId) || [] : [];
    return {
      driverId,
      assignedDriverName,
      driverPhone: driverInfo?.phone ?? null,
      vehicleId,
      assignedVehiclePlate,
      vehicleType,
      vehicleCategory,
      workflowMode,
      designatedBarangays,
    };
  };

  // 1. Closed Trips
  for (const trip of input.trips) {
    if (!isTripClosedHistoryWorkflow(trip)) continue;
    const tripId = String(trip.id ?? "").trim();
    if (!tripId) continue;
    closedTripIds.add(tripId);

    const booking = input.bookingsById.get(String(trip.booking_id ?? ""));
    const routePlan =
      input.routePlansById.get(String(trip.route_plan_id ?? booking?.route_plan_id ?? "")) ||
      input.routePlansByTripId.get(tripId);
    const stops = (input.tripStopsByTripId.get(tripId) || []) as WorkflowStopRecord[];
    const events = input.tripEventsByTripId.get(tripId) || [];
    const proof = input.proofByTripId.get(tripId);
    const supplyRows = supplyItemsByTripId.get(tripId) || [];
    const supplyEvents = input.supplyEventsByTripId.get(tripId) || [];

    const linkedRequest =
      requestByTripId.get(tripId) ||
      (trip.booking_id ? requestByBookingId.get(String(trip.booking_id)) : undefined) ||
      (trip.route_plan_id ? requestByRoutePlanId.get(String(trip.route_plan_id)) : undefined) ||
      undefined;
    if (linkedRequest) representedRequestIds.add(linkedRequest.id);

    const dv = resolveDriverVehicle(
      trip,
      linkedRequest?.assigned_driver_id,
      linkedRequest?.assigned_vehicle_id,
      linkedRequest?.assigned_driver_name,
      linkedRequest?.assigned_vehicle_plate
    );

    const workflow = deriveTripWorkflowState(trip, stops, events);
    const outcome = (workflow.outcome_summary || {}) as Partial<TripOutcomeSummary>;
    const { vehicleInspection, cargoAcknowledgment } = parseTripNotesMetadata(trip.notes);

    const parcelIds = collectTripParcelIds(trip, booking, routePlan, stops);
    const linkedParcels = parcelIds
      .map((pid) => parcelById.get(pid))
      .filter((p): p is AnyRow => Boolean(p))
      .filter((p) =>
        isMetroManilaLocation({
          lat: p.dest_lat ?? p.lat,
          lng: p.dest_lng ?? p.lng,
          city: p.city,
          region: p.region,
          address: p.delivery_address ?? p.dropoff_location ?? p.destination ?? p.address,
        }).ok
      );

    // Also include parcels referencing trip_id directly
    const seenParcelIds = new Set(linkedParcels.map((p) => String(p.id)));
    for (const p of input.parcels) {
      if (String(p.trip_id ?? "") !== tripId) continue;
      if (seenParcelIds.has(String(p.id))) continue;
      if (
        !isMetroManilaLocation({
          lat: p.dest_lat ?? p.lat,
          lng: p.dest_lng ?? p.lng,
          city: p.city,
          region: p.region,
          address: p.delivery_address ?? p.dropoff_location ?? p.destination ?? p.address,
        }).ok
      ) {
        continue;
      }
      linkedParcels.push(p);
      seenParcelIds.add(String(p.id));
    }

    const quantities = emptyQuantities();
    const manifest: VrdsHistoryCargoItem[] = [];

    for (const p of linkedParcels) {
      const term = classifyTerminalParcelStatus(p.status);
      quantities.totalParcels += 1;
      if (term === "Delivered" || term === "Completed") quantities.deliveredParcels += 1;
      else if (term === "Returned") quantities.returnedParcels += 1;
      else if (term === "Failed" || term === "Missing Parcel") quantities.failedParcels += 1;

      manifest.push({
        id: String(p.id),
        reference: cleanStr(p.tracking_number ?? p.trackingNumber) || "Parcel",
        itemKind: "parcel",
        name: cleanStr(p.parcel_description ?? p.description ?? p.parcel_type) || "Business Parcel",
        category: cleanStr(p.parcel_type ?? p.cargo_type) || "Parcel",
        quantity: Math.max(1, Number(p.parcel_count ?? p.package_count ?? p.quantity ?? 1) || 1),
        unit: "pcs",
        weightKg: posNum(p.weight_kg ?? p.weightKg),
        dimensions: extractDimensionsText(p),
        fragile: isFragileText(p.notes, p.special_instructions, p.parcel_description, p.description),
        handlingInstructions: cleanStr(p.special_instructions ?? p.handling_instructions ?? p.notes),
        status: String(p.status || "recorded"),
        recipientName: cleanStr(p.recipient_name ?? p.consignee),
        destinationAddress: cleanStr(p.delivery_address ?? p.destination_address ?? p.dropoff_location ?? p.destination),
        proofUrl: cleanStr(p.proof_of_delivery_url ?? p.pod_url ?? p.proof_url),
        returnProofUrl: cleanStr(p.return_proof_url),
        failureReason: cleanStr(p.failure_reason ?? p.return_reason ?? p.cancellation_reason),
        updatedAt: pickLatestIso(p.delivered_at, p.updated_at, p.created_at),
      });
    }

    for (const s of supplyRows) {
      const term = classifyTerminalSupplyStatus(s.status);
      const qty = Math.max(1, Number(s.quantity ?? s.requested_qty ?? 1) || 1);
      quantities.totalSupplies += qty;
      if (term === "Delivered" || term === "Completed") quantities.deliveredSupplies += qty;
      else if (term === "Returned") quantities.returnedSupplies += qty;
      else if (term === "Failed" || term === "Missing Parcel") quantities.failedSupplies += qty;

      manifest.push({
        id: String(s.id),
        reference: cleanStr(s.sc_request_number ?? s.item_code ?? s.sc_item_id) || "Supply Item",
        itemKind: "supply",
        name: cleanStr(s.item_name ?? s.name ?? s.description) || "Company Supply",
        category: cleanStr(s.item_category ?? s.category) || "Company Supplies",
        quantity: qty,
        unit: cleanStr(s.unit ?? s.unit_of_measurement) || "units",
        weightKg: posNum(s.weight_kg ?? s.weightKg),
        dimensions: extractDimensionsText(s),
        fragile: isFragileText(s.handling_requirements, s.notes, s.item_name, s.description),
        handlingInstructions: cleanStr(s.handling_instructions ?? s.notes),
        status: String(s.status || "recorded"),
        recipientName: cleanStr(s.receiver_name ?? s.recipient_name),
        destinationAddress: cleanStr(s.destination_address ?? s.delivery_location ?? linkedRequest?.delivery_complete_address),
        proofUrl: cleanStr(s.proof_url ?? s.delivery_proof_url),
        returnProofUrl: cleanStr(s.return_proof_url),
        failureReason: cleanStr(s.failure_reason ?? s.issue_reason ?? s.remarks),
        updatedAt: pickLatestIso(s.delivered_at, s.updated_at, s.created_at),
      });
    }

    if (supplyRows.length === 0 && linkedRequest?.items?.length) {
      for (const item of linkedRequest.items) {
        const term = classifyTerminalSupplyStatus(item.ftm_item_status);
        const qty = Math.max(1, Number(item.quantity) || 1);
        quantities.totalSupplies += qty;
        if (term === "Delivered" || term === "Completed") quantities.deliveredSupplies += qty;
        else if (term === "Returned") quantities.returnedSupplies += qty;
        else if (term === "Failed" || term === "Missing Parcel") quantities.failedSupplies += qty;

        manifest.push({
          id: item.id,
          reference: item.sc_request_number || linkedRequest.request_reference,
          itemKind: "supply",
          name: item.item_name,
          category: item.item_category || "Company Supplies",
          quantity: qty,
          unit: item.unit_of_measurement || "units",
          weightKg: posNum(item.total_weight_kg),
          dimensions: item.dimensions_text || null,
          fragile: isFragileText(item.handling_requirements?.join(" "), item.item_description),
          handlingInstructions: item.handling_requirements?.join(", ") || null,
          status: item.ftm_item_status,
          recipientName: linkedRequest.recipient_name || null,
          destinationAddress: linkedRequest.delivery_complete_address || null,
          proofUrl: linkedRequest.delivery_proof_url || null,
          returnProofUrl: null,
          failureReason: null,
          updatedAt: pickLatestIso(item.delivered_at, item.picked_up_at),
        });
      }
    }

    const hasParcels = quantities.totalParcels > 0;
    const hasSupplies = quantities.totalSupplies > 0 || Boolean(linkedRequest) || isSupplyCategoryHint(trip.trip_type ?? trip.cargo_type ?? booking?.cargo_type);
    const transportationType: VrdsHistoryCategory =
      hasParcels && hasSupplies
        ? "Mixed Cargo"
        : hasSupplies && !hasParcels
          ? "Company Supplies"
          : "Parcel Delivery";

    const returned = isTripReturnedWorkflow(trip);
    const cancelled = isTripCancelledWorkflow(trip);
    const completed = isTripCompletedWorkflow(trip);
    const hasMissing = isTripMissingWorkflow(trip);

    const deliveryStatus: VrdsHistoryStatus = cancelled
      ? "Cancelled"
      : returned
        ? "Returned"
        : hasMissing
          ? "Missing Parcel"
          : completed
            ? "Completed"
            : "Failed";

    const tabs: VrdsHistoryTabId[] = ["all"];
    if (completed) {
      tabs.push("completed_trips");
      tabs.push("completed_deliveries");
    } else if (cancelled) {
      tabs.push("cancelled_requests");
    } else if (returned) {
      tabs.push(transportationType === "Company Supplies" ? "returned_supplies" : "returned_parcels");
    } else {
      tabs.push("failed_deliveries");
    }

    const pickupStop = stops.find((s) => /pickup|origin/i.test(String(s.stop_type ?? s.stop_role ?? "")));
    const dropoffStops = stops.filter((s) => !/pickup|origin/i.test(String(s.stop_type ?? s.stop_role ?? "")));

    const pickupAddress =
      cleanStr(pickupStop?.address ?? trip.from_location ?? trip.fromLocation ?? linkedRequest?.pickup_complete_address) ||
      "Airship Express Hub - Binondo, Manila";
    const destAddress =
      cleanStr(dropoffStops[dropoffStops.length - 1]?.address ?? trip.to_location ?? trip.toLocation ?? linkedRequest?.delivery_complete_address) ||
      "Metro Manila";

    const branch = resolveBranchLabel(
      input.branches,
      linkedRequest?.destination_branch,
      linkedRequest?.pickup_branch_name,
      linkedRequest?.branch,
      pickupStop?.name,
      destAddress,
      pickupAddress
    );
    const barangay =
      dv.designatedBarangays[0] ||
      resolveBarangayLabel(destAddress, null, dropoffStops[0]?.latitude, dropoffStops[0]?.longitude);

    const deliveryBatchLabel =
      dv.workflowMode === "motorcycle_last_mile"
        ? cleanStr(trip.batch_label ?? trip.batch_number ?? (trip.notes ? String(trip.notes).match(/batch\s*#?\s*\d+/i)?.[0] : null))
        : null;

    const cargoQuantity = hasParcels && hasSupplies
      ? quantities.totalParcels + quantities.totalSupplies
      : hasSupplies
        ? quantities.totalSupplies
        : quantities.totalParcels || Math.max(0, Number(trip.parcel_count ?? 0));
    const cargoUnitLabel = hasParcels && hasSupplies
      ? formatQtyLabel(cargoQuantity, "item")
      : hasSupplies
        ? formatQtyLabel(cargoQuantity, "supply")
        : formatQtyLabel(cargoQuantity, "parcel");

    const completionDate = pickLatestIso(
      outcome.returned_at,
      outcome.cancelled_at,
      proof?.delivered_at,
      trip.completed_at,
      trip.delivered_at,
      trip.actual_arrival,
      trip.updated_at,
      trip.created_at
    );

    const statusHistory: VrdsHistoryTimelineEntry[] = [];
    for (const ev of events) {
      statusHistory.push({
        id: `trip-ev-${String(ev.id ?? statusHistory.length)}`,
        status: String(ev.status || "Updated"),
        message: stripStopMeta(ev.remarks || ev.message || ev.status || "Trip updated"),
        actorName: cleanStr(ev.actor_name ?? ev.created_by_name),
        source: "trip",
        timestamp: cleanStr(ev.created_at),
      });
    }
    for (const s of stops) {
      if (s.arrived_at || s.completed_at || s.failure_reason) {
        statusHistory.push({
          id: `stop-${String(s.sequence ?? statusHistory.length)}`,
          status: String(s.display_status || s.status || "Stop"),
          message: `Stop #${s.sequence ?? "?"}: ${s.name || s.address || "Stop"}${s.failure_reason ? ` — ${s.failure_reason}` : ""}`,
          actorName: cleanStr(s.receiver_name),
          source: "stop",
          timestamp: pickLatestIso(s.completed_at, s.event_at, s.arrived_at),
        });
      }
    }
    for (const sev of supplyEvents) {
      statusHistory.push({
        id: `sup-ev-${String(sev.id ?? statusHistory.length)}`,
        status: String(sev.new_status || sev.status || "Supply"),
        message: cleanStr(sev.remarks ?? sev.message) || "Supply status updated",
        actorName: cleanStr(sev.actor_name),
        source: "supply",
        timestamp: cleanStr(sev.created_at),
      });
    }
    if (linkedRequest?.events?.length) {
      for (const rev of linkedRequest.events) {
        statusHistory.push({
          id: `req-ev-${rev.id}`,
          status: rev.new_status || rev.event_type,
          message: rev.remarks || rev.event_type,
          actorName: rev.actor_name || null,
          source: "request",
          timestamp: rev.created_at || null,
        });
      }
    }

    const proofOfPickup =
      pickupStop?.proof_url || pickupStop?.completed_at || trip.actual_departure
        ? {
            photoUrl: cleanStr(pickupStop?.proof_url),
            signatureUrl: cleanStr(pickupStop?.signature_url),
            receiverName: cleanStr(pickupStop?.receiver_name ?? linkedRequest?.pickup_contact_person),
            timestamp: pickLatestIso(pickupStop?.completed_at, trip.actual_departure),
            notes: cleanStr(pickupStop?.remarks),
          }
        : null;

    const deliveredStop = dropoffStops.find((s) => /deliver|complete/i.test(String(s.status || "")));
    const proofOfDelivery =
      proof || deliveredStop?.proof_url || deliveredStop?.signature_url || cargoAcknowledgment
        ? {
            photoUrl: cleanStr(proof?.photo_url ?? proof?.proof_url ?? deliveredStop?.proof_url ?? linkedRequest?.delivery_proof_url),
            signatureUrl: cleanStr(proof?.signature_url ?? deliveredStop?.signature_url),
            receiverName: cleanStr(proof?.receiver_name ?? proof?.recipient_name ?? deliveredStop?.receiver_name ?? cargoAcknowledgment?.recipientName),
            timestamp: pickLatestIso(proof?.delivered_at, proof?.created_at, deliveredStop?.completed_at, cargoAcknowledgment?.acknowledgedAt),
            notes: cleanStr(proof?.notes ?? proof?.remarks ?? deliveredStop?.remarks ?? linkedRequest?.delivery_proof_notes),
            scannedBarcodes: Array.isArray(deliveredStop?.scanned_barcodes)
              ? deliveredStop.scanned_barcodes.map(String).filter(Boolean)
              : [],
          }
        : null;

    const hasReturnProof = Boolean(
      returned ||
      outcome.return_proof_url ||
      outcome.return_receiver_name ||
      outcome.return_scan_result
    );
    const returnProof = hasReturnProof
      ? {
          photoUrl: cleanStr(outcome.return_proof_url),
          signatureUrl: null,
          receiverName: cleanStr(outcome.return_receiver_name),
          scanResult: cleanStr(outcome.return_scan_result),
          scanFallbackReason: cleanStr(outcome.scan_fallback_reason),
          scannedBarcodes: Array.isArray(outcome.return_scanned_barcodes) ? outcome.return_scanned_barcodes : [],
          timestamp: cleanStr(outcome.returned_at),
          returnDestination: pickupAddress,
          remarks: cleanStr(outcome.delivery_issue_reason),
        }
      : null;

    const reference =
      cleanStr(trip.trip_code ?? trip.reference ?? linkedRequest?.request_reference) ||
      `TRIP-${tripId.slice(0, 8).toUpperCase()}`;

    recordsById.set(`trip:${tripId}`, {
      id: `trip:${tripId}`,
      recordKind: "trip",
      reference,
      parentTripId: tripId,
      requestReference: linkedRequest?.request_reference || null,
      tripIsStillActive: false,
      transportationType,
      workflowMode: dv.workflowMode,
      assignedDriverId: dv.driverId,
      assignedDriverName: dv.assignedDriverName,
      driverPhone: dv.driverPhone,
      assignedVehicleId: dv.vehicleId,
      assignedVehiclePlate: dv.assignedVehiclePlate,
      vehicleType: dv.vehicleType,
      vehicleCategory: dv.vehicleCategory,
      branch,
      barangay,
      designatedBarangays: dv.designatedBarangays,
      deliveryBatchLabel,
      cargoQuantity,
      cargoUnitLabel,
      quantities,
      deliveryStatus,
      rawStatus: String(trip.status || deliveryStatus),
      completionDate,
      tabs: [...new Set(tabs)],
      pickupLocation: {
        name: cleanStr(pickupStop?.name ?? linkedRequest?.pickup_location_name) || "Origin Hub",
        address: pickupAddress,
        contactName: cleanStr(linkedRequest?.pickup_contact_person),
        contactPhone: cleanStr(linkedRequest?.pickup_contact_number),
        timestamp: pickLatestIso(pickupStop?.completed_at, trip.actual_departure),
      },
      deliveryLocations: dropoffStops.length
        ? dropoffStops.map((s) => ({
            name: cleanStr(s.name) || "Drop-off",
            address: cleanStr(s.address) || destAddress,
            recipientName: cleanStr(s.receiver_name ?? linkedRequest?.recipient_name),
            recipientPhone: cleanStr(linkedRequest?.recipient_contact_number),
            status: String(s.display_status || s.status || deliveryStatus),
            timestamp: pickLatestIso(s.completed_at, s.arrived_at),
          }))
        : [
            {
              name: cleanStr(linkedRequest?.destination_branch) || "Destination",
              address: destAddress,
              recipientName: cleanStr(linkedRequest?.recipient_name ?? proof?.receiver_name),
              recipientPhone: cleanStr(linkedRequest?.recipient_contact_number),
              status: deliveryStatus,
              timestamp: completionDate,
            },
          ],
      requestDetails: linkedRequest
        ? {
            department: linkedRequest.requesting_department || null,
            requesterName: linkedRequest.requester_name || null,
            requesterContact: linkedRequest.requester_contact_number || null,
            priority: linkedRequest.request_priority || null,
            purpose: linkedRequest.purpose_of_transportation || null,
            requestedDeliveryDate: linkedRequest.requested_delivery_date || null,
            notes: linkedRequest.additional_remarks || null,
          }
        : null,
      cargoManifest: manifest,
      proofOfPickup,
      proofOfDelivery,
      returnProof,
      failureReason: cleanStr(outcome.delivery_issue_reason ?? (deliveryStatus === "Failed" ? trip.remarks : null)),
      cancellationReason: cleanStr(outcome.cancellation_reason ?? (cancelled ? trip.remarks : null)),
      vehicleInspection,
      cargoAcknowledgment,
      statusHistory: sortTimeline(statusHistory),
    });
  }

  // 2. Individual Terminal Parcels (even if parent trip is STILL active!)
  for (const parcel of input.parcels) {
    const parcelId = cleanStr(parcel.id);
    if (!parcelId) continue;
    const key = `parcel:${parcelId}`;
    if (recordsById.has(key)) continue;

    const termStatus = classifyTerminalParcelStatus(parcel.status);
    if (!termStatus) continue;

    const destAddr = cleanStr(
      parcel.delivery_address ?? parcel.destination_address ?? parcel.dropoff_location ?? parcel.destination ?? parcel.address
    ) || "";
    const inNcr = isMetroManilaLocation({
      lat: parcel.dest_lat ?? parcel.lat,
      lng: parcel.dest_lng ?? parcel.lng,
      city: parcel.city,
      region: parcel.region,
      address: destAddr,
    }).ok;
    if (!inNcr) continue;

    const parentTripId = cleanStr(parcel.trip_id);
    const parentTrip = parentTripId ? tripById.get(parentTripId) : undefined;
    const tripIsStillActive = Boolean(parentTripId && !closedTripIds.has(parentTripId));

    const dv = resolveDriverVehicle(
      parentTrip,
      parcel.driver_id,
      parcel.vehicle_id,
      parcel.driver_name,
      parcel.vehicle_plate
    );

    const qty = Math.max(1, Number(parcel.parcel_count ?? parcel.package_count ?? parcel.quantity ?? 1) || 1);
    const quantities = emptyQuantities();
    quantities.totalParcels = qty;
    if (termStatus === "Delivered" || termStatus === "Completed") quantities.deliveredParcels = qty;
    else if (termStatus === "Returned") quantities.returnedParcels = qty;
    else if (termStatus === "Failed" || termStatus === "Missing Parcel") quantities.failedParcels = qty;

    const tabs: VrdsHistoryTabId[] = ["all"];
    if (termStatus === "Delivered" || termStatus === "Completed") tabs.push("completed_deliveries");
    else if (termStatus === "Returned") tabs.push("returned_parcels");
    else if (termStatus === "Cancelled" || termStatus === "Rejected") tabs.push("cancelled_requests");
    else tabs.push("failed_deliveries");

    const pickupAddr = cleanStr(parcel.pickup_address ?? parcel.pickup_location ?? parentTrip?.from_location) || "Airship Express Hub - Binondo, Manila";
    const branch = resolveBranchLabel(input.branches, parcel.branch, pickupAddr, destAddr);
    const barangay = resolveBarangayLabel(destAddr, cleanStr(parcel.city), parcel.dest_lat ?? parcel.lat, parcel.dest_lng ?? parcel.lng);
    const completionDate = pickLatestIso(parcel.delivered_at, parcel.returned_at, parcel.cancelled_at, parcel.updated_at, parcel.created_at);
    const reference = cleanStr(parcel.tracking_number ?? parcel.trackingNumber ?? parcel.freight_reference) || `PCL-${parcelId.slice(0, 8).toUpperCase()}`;

    const podUrl = cleanStr(parcel.proof_of_delivery_url ?? parcel.pod_url ?? parcel.proof_url);
    const retUrl = cleanStr(parcel.return_proof_url);
    const failureReason = cleanStr(parcel.failure_reason ?? parcel.delivery_issue_reason ?? parcel.return_reason);
    const cancellationReason = cleanStr(parcel.cancellation_reason);

    const timeline: VrdsHistoryTimelineEntry[] = [];
    if (parcel.created_at) {
      timeline.push({ id: `${key}-created`, status: "Received", message: `Parcel ${reference} queued in FTM.`, actorName: null, source: "parcel", timestamp: String(parcel.created_at) });
    }
    if (parcel.picked_up_at) {
      timeline.push({ id: `${key}-pickup`, status: "Picked Up", message: `Collected by ${dv.assignedDriverName}.`, actorName: dv.assignedDriverName, source: "parcel", timestamp: String(parcel.picked_up_at) });
    }
    if (completionDate) {
      timeline.push({
        id: `${key}-final`,
        status: termStatus,
        message: failureReason || cancellationReason || `Parcel marked ${termStatus}${tripIsStillActive ? " (parent trip still active)" : ""}.`,
        actorName: dv.assignedDriverName,
        source: "parcel",
        timestamp: completionDate,
      });
    }

    recordsById.set(key, {
      id: key,
      recordKind: "parcel",
      reference,
      parentTripId,
      requestReference: cleanStr(parcel.freight_reference),
      tripIsStillActive,
      transportationType: "Parcel Delivery",
      workflowMode: dv.workflowMode,
      assignedDriverId: dv.driverId,
      assignedDriverName: dv.assignedDriverName,
      driverPhone: dv.driverPhone,
      assignedVehicleId: dv.vehicleId,
      assignedVehiclePlate: dv.assignedVehiclePlate,
      vehicleType: dv.vehicleType,
      vehicleCategory: dv.vehicleCategory,
      branch,
      barangay,
      designatedBarangays: dv.designatedBarangays,
      deliveryBatchLabel: cleanStr(parcel.batch_label ?? parcel.batch_number),
      cargoQuantity: qty,
      cargoUnitLabel: formatQtyLabel(qty, "parcel"),
      quantities,
      deliveryStatus: termStatus,
      rawStatus: String(parcel.status || termStatus),
      completionDate,
      tabs,
      pickupLocation: {
        name: "Pickup Hub",
        address: pickupAddr,
        contactName: cleanStr(parcel.sender_name),
        contactPhone: cleanStr(parcel.sender_phone),
        timestamp: cleanStr(parcel.picked_up_at),
      },
      deliveryLocations: [
        {
          name: cleanStr(parcel.recipient_name) || "Recipient",
          address: destAddr || "Metro Manila",
          recipientName: cleanStr(parcel.recipient_name),
          recipientPhone: cleanStr(parcel.recipient_phone),
          status: termStatus,
          timestamp: completionDate,
        },
      ],
      requestDetails: null,
      cargoManifest: [
        {
          id: parcelId,
          reference,
          itemKind: "parcel",
          name: cleanStr(parcel.parcel_description ?? parcel.description ?? parcel.parcel_type) || "Business Parcel",
          category: cleanStr(parcel.parcel_type) || "Parcel",
          quantity: qty,
          unit: "pcs",
          weightKg: posNum(parcel.weight_kg ?? parcel.weightKg),
          dimensions: extractDimensionsText(parcel),
          fragile: isFragileText(parcel.notes, parcel.special_instructions, parcel.parcel_description, parcel.description),
          handlingInstructions: cleanStr(parcel.special_instructions ?? parcel.notes),
          status: String(parcel.status || termStatus),
          recipientName: cleanStr(parcel.recipient_name),
          destinationAddress: destAddr || null,
          proofUrl: podUrl,
          returnProofUrl: retUrl,
          failureReason: failureReason || cancellationReason,
          updatedAt: completionDate,
        },
      ],
      proofOfPickup: parcel.picked_up_at
        ? {
            photoUrl: cleanStr(parcel.pickup_proof_url),
            signatureUrl: null,
            receiverName: dv.assignedDriverName,
            timestamp: String(parcel.picked_up_at),
            notes: null,
          }
        : null,
      proofOfDelivery:
        termStatus === "Delivered" || podUrl
          ? {
              photoUrl: podUrl,
              signatureUrl: cleanStr(parcel.signature_url),
              receiverName: cleanStr(parcel.pod_receiver_name ?? parcel.receiver_name ?? parcel.recipient_name),
              timestamp: completionDate,
              notes: cleanStr(parcel.delivery_remarks ?? parcel.notes),
              scannedBarcodes: [],
            }
          : null,
      returnProof:
        termStatus === "Returned" || retUrl
          ? {
              photoUrl: retUrl,
              signatureUrl: null,
              receiverName: cleanStr(parcel.return_receiver_name),
              scanResult: cleanStr(parcel.return_scan_result),
              scanFallbackReason: cleanStr(parcel.scan_fallback_reason),
              scannedBarcodes: [],
              timestamp: pickLatestIso(parcel.returned_at, parcel.updated_at),
              returnDestination: pickupAddr,
              remarks: cleanStr(parcel.return_reason ?? failureReason),
            }
          : null,
      failureReason,
      cancellationReason,
      vehicleInspection: null,
      cargoAcknowledgment: null,
      statusHistory: sortTimeline(timeline),
    });
  }

  // 3. Individual Terminal Supply Items (from trip_supply_items)
  for (const s of input.tripSupplyItems) {
    const sid = cleanStr(s.id);
    if (!sid) continue;
    const termStatus = classifyTerminalSupplyStatus(s.status);
    if (!termStatus) continue;
    const key = `supply:${sid}`;
    if (recordsById.has(key)) continue;

    const parentTripId = cleanStr(s.trip_id);
    const parentTrip = parentTripId ? tripById.get(parentTripId) : undefined;
    const linkedRequest = parentTripId ? requestByTripId.get(parentTripId) : undefined;
    const tripIsStillActive = Boolean(parentTripId && !closedTripIds.has(parentTripId));
    const dv = resolveDriverVehicle(
      parentTrip,
      linkedRequest?.assigned_driver_id,
      linkedRequest?.assigned_vehicle_id,
      linkedRequest?.assigned_driver_name,
      linkedRequest?.assigned_vehicle_plate
    );

    const qty = Math.max(1, Number(s.quantity ?? s.requested_qty ?? 1) || 1);
    const quantities = emptyQuantities();
    quantities.totalSupplies = qty;
    if (termStatus === "Delivered" || termStatus === "Completed") quantities.deliveredSupplies = qty;
    else if (termStatus === "Returned") quantities.returnedSupplies = qty;
    else if (termStatus === "Failed" || termStatus === "Missing Parcel") quantities.failedSupplies = qty;

    const tabs: VrdsHistoryTabId[] = ["all"];
    if (termStatus === "Delivered" || termStatus === "Completed") tabs.push("completed_deliveries");
    else if (termStatus === "Returned") tabs.push("returned_supplies");
    else if (termStatus === "Cancelled" || termStatus === "Rejected") tabs.push("cancelled_requests");
    else tabs.push("failed_deliveries");

    const pickupAddr = cleanStr(linkedRequest?.pickup_complete_address ?? parentTrip?.from_location) || "Airship Supply Chain Warehouse";
    const destAddr = cleanStr(s.destination_address ?? s.delivery_location ?? linkedRequest?.delivery_complete_address ?? parentTrip?.to_location) || "Metro Manila";
    const branch = resolveBranchLabel(input.branches, linkedRequest?.destination_branch, linkedRequest?.branch, destAddr, pickupAddr);
    const barangay = resolveBarangayLabel(destAddr, null, null, null);
    const completionDate = pickLatestIso(s.delivered_at, s.returned_at, s.updated_at, s.created_at);
    const reference = cleanStr(s.sc_request_number ?? s.item_code ?? linkedRequest?.request_reference) || `SUP-${sid.slice(0, 8).toUpperCase()}`;

    if (s.sc_item_id) emittedSupplyItemKeys.add(`${linkedRequest?.id || ""}:${String(s.sc_item_id)}`);
    emittedSupplyItemKeys.add(sid);

    recordsById.set(key, {
      id: key,
      recordKind: "supply",
      reference,
      parentTripId,
      requestReference: linkedRequest?.request_reference || cleanStr(s.sc_request_number),
      tripIsStillActive,
      transportationType: "Company Supplies",
      workflowMode: dv.workflowMode,
      assignedDriverId: dv.driverId,
      assignedDriverName: dv.assignedDriverName,
      driverPhone: dv.driverPhone,
      assignedVehicleId: dv.vehicleId,
      assignedVehiclePlate: dv.assignedVehiclePlate,
      vehicleType: dv.vehicleType,
      vehicleCategory: dv.vehicleCategory,
      branch,
      barangay,
      designatedBarangays: dv.designatedBarangays,
      deliveryBatchLabel: null,
      cargoQuantity: qty,
      cargoUnitLabel: formatQtyLabel(qty, "supply"),
      quantities,
      deliveryStatus: termStatus,
      rawStatus: String(s.status || termStatus),
      completionDate,
      tabs,
      pickupLocation: {
        name: cleanStr(linkedRequest?.pickup_location_name) || "Supply Warehouse",
        address: pickupAddr,
        contactName: cleanStr(linkedRequest?.pickup_contact_person),
        contactPhone: cleanStr(linkedRequest?.pickup_contact_number),
        timestamp: cleanStr(s.picked_up_at),
      },
      deliveryLocations: [
        {
          name: cleanStr(linkedRequest?.destination_branch) || branch,
          address: destAddr,
          recipientName: cleanStr(s.receiver_name ?? linkedRequest?.recipient_name),
          recipientPhone: cleanStr(linkedRequest?.recipient_contact_number),
          status: termStatus,
          timestamp: completionDate,
        },
      ],
      requestDetails: linkedRequest
        ? {
            department: linkedRequest.requesting_department || null,
            requesterName: linkedRequest.requester_name || null,
            requesterContact: linkedRequest.requester_contact_number || null,
            priority: linkedRequest.request_priority || null,
            purpose: linkedRequest.purpose_of_transportation || null,
            requestedDeliveryDate: linkedRequest.requested_delivery_date || null,
            notes: linkedRequest.additional_remarks || null,
          }
        : null,
      cargoManifest: [
        {
          id: sid,
          reference,
          itemKind: "supply",
          name: cleanStr(s.item_name ?? s.name) || "Company Supply",
          category: cleanStr(s.item_category ?? s.category) || "Company Supplies",
          quantity: qty,
          unit: cleanStr(s.unit ?? s.unit_of_measurement) || "units",
          weightKg: posNum(s.weight_kg ?? s.weightKg),
          dimensions: extractDimensionsText(s),
          fragile: isFragileText(s.handling_requirements, s.notes, s.item_name),
          handlingInstructions: cleanStr(s.handling_instructions ?? s.notes),
          status: String(s.status || termStatus),
          recipientName: cleanStr(s.receiver_name ?? linkedRequest?.recipient_name),
          destinationAddress: destAddr,
          proofUrl: cleanStr(s.proof_url ?? s.delivery_proof_url),
          returnProofUrl: cleanStr(s.return_proof_url),
          failureReason: cleanStr(s.failure_reason ?? s.issue_reason ?? s.remarks),
          updatedAt: completionDate,
        },
      ],
      proofOfPickup: s.picked_up_at
        ? { photoUrl: null, signatureUrl: null, receiverName: dv.assignedDriverName, timestamp: String(s.picked_up_at), notes: null }
        : null,
      proofOfDelivery:
        s.proof_url || s.delivery_proof_url || termStatus === "Delivered"
          ? {
              photoUrl: cleanStr(s.proof_url ?? s.delivery_proof_url),
              signatureUrl: null,
              receiverName: cleanStr(s.receiver_name ?? linkedRequest?.recipient_name),
              timestamp: completionDate,
              notes: cleanStr(s.remarks),
              scannedBarcodes: [],
            }
          : null,
      returnProof:
        termStatus === "Returned" || s.return_proof_url
          ? {
              photoUrl: cleanStr(s.return_proof_url),
              signatureUrl: null,
              receiverName: cleanStr(s.return_receiver_name),
              scanResult: cleanStr(s.return_scan_result),
              scanFallbackReason: null,
              scannedBarcodes: [],
              timestamp: pickLatestIso(s.returned_at, s.updated_at),
              returnDestination: pickupAddr,
              remarks: cleanStr(s.remarks),
            }
          : null,
      failureReason: termStatus === "Failed" ? cleanStr(s.failure_reason ?? s.issue_reason ?? s.remarks) : null,
      cancellationReason: termStatus === "Cancelled" ? cleanStr(s.cancellation_reason ?? s.remarks) : null,
      vehicleInspection: null,
      cargoAcknowledgment: null,
      statusHistory: completionDate
        ? [{ id: `${key}-final`, status: termStatus, message: cleanStr(s.remarks) || `Supply item marked ${termStatus}.`, actorName: cleanStr(s.receiver_name), source: "supply", timestamp: completionDate }]
        : [],
    });
  }

  // 4. Terminal Incoming Transportation Requests (not already represented by a closed trip)
  for (const req of input.incomingRequests) {
    if (representedRequestIds.has(req.id)) continue;
    const reqStatusKey = normalizeStatusKey(req.status);
    let termStatus: VrdsHistoryStatus | null = null;
    if (reqStatusKey === "cancelled" || reqStatusKey === "canceled") termStatus = "Cancelled";
    else if (reqStatusKey === "rejected") termStatus = "Rejected";
    else if (reqStatusKey === "returned") termStatus = "Returned";
    else if (reqStatusKey === "completed") termStatus = "Completed";

    // Even for active requests, surface individual terminal supply items if not already emitted
    if (!termStatus) {
      for (const item of req.items || []) {
        const itemTerm = classifyTerminalSupplyStatus(item.ftm_item_status);
        if (!itemTerm) continue;
        if (emittedSupplyItemKeys.has(item.id) || (item.sc_item_id && emittedSupplyItemKeys.has(`${req.id}:${item.sc_item_id}`))) continue;
        const key = `supply:${item.id}`;
        if (recordsById.has(key)) continue;

        const dv = resolveDriverVehicle(
          req.trip_id ? tripById.get(String(req.trip_id)) : undefined,
          req.assigned_driver_id,
          req.assigned_vehicle_id,
          req.assigned_driver_name,
          req.assigned_vehicle_plate
        );
        const qty = Math.max(1, Number(item.quantity) || 1);
        const quantities = emptyQuantities();
        quantities.totalSupplies = qty;
        if (itemTerm === "Delivered" || itemTerm === "Completed") quantities.deliveredSupplies = qty;
        else if (itemTerm === "Returned") quantities.returnedSupplies = qty;
        else if (itemTerm === "Failed") quantities.failedSupplies = qty;

        const tabs: VrdsHistoryTabId[] = ["all"];
        if (itemTerm === "Delivered" || itemTerm === "Completed") tabs.push("completed_deliveries");
        else if (itemTerm === "Returned") tabs.push("returned_supplies");
        else if (itemTerm === "Cancelled" || itemTerm === "Rejected") tabs.push("cancelled_requests");
        else tabs.push("failed_deliveries");

        const destAddr = req.delivery_complete_address || "Metro Manila";
        const completionDate = pickLatestIso(item.delivered_at, item.picked_up_at, req.updated_at, req.created_at);

        recordsById.set(key, {
          id: key,
          recordKind: "supply",
          reference: item.sc_request_number || req.request_reference,
          parentTripId: req.trip_id || null,
          requestReference: req.request_reference,
          tripIsStillActive: Boolean(req.trip_id && !closedTripIds.has(String(req.trip_id))),
          transportationType: "Company Supplies",
          workflowMode: "truck_bulk_transport",
          assignedDriverId: dv.driverId,
          assignedDriverName: dv.assignedDriverName,
          driverPhone: dv.driverPhone,
          assignedVehicleId: dv.vehicleId,
          assignedVehiclePlate: dv.assignedVehiclePlate,
          vehicleType: dv.vehicleType,
          vehicleCategory: dv.vehicleCategory,
          branch: resolveBranchLabel(input.branches, req.destination_branch, req.branch, destAddr),
          barangay: resolveBarangayLabel(destAddr, null, req.destination_lat, req.destination_lng),
          designatedBarangays: dv.designatedBarangays,
          deliveryBatchLabel: null,
          cargoQuantity: qty,
          cargoUnitLabel: formatQtyLabel(qty, "supply"),
          quantities,
          deliveryStatus: itemTerm,
          rawStatus: item.ftm_item_status,
          completionDate,
          tabs,
          pickupLocation: {
            name: req.pickup_location_name || "Supply Warehouse",
            address: req.pickup_complete_address || "",
            contactName: req.pickup_contact_person || null,
            contactPhone: req.pickup_contact_number || null,
            timestamp: item.picked_up_at || null,
          },
          deliveryLocations: [
            {
              name: req.destination_branch || "Destination",
              address: destAddr,
              recipientName: req.recipient_name || null,
              recipientPhone: req.recipient_contact_number || null,
              status: itemTerm,
              timestamp: completionDate,
            },
          ],
          requestDetails: {
            department: req.requesting_department || null,
            requesterName: req.requester_name || null,
            requesterContact: req.requester_contact_number || null,
            priority: req.request_priority || null,
            purpose: req.purpose_of_transportation || null,
            requestedDeliveryDate: req.requested_delivery_date || null,
            notes: req.additional_remarks || null,
          },
          cargoManifest: [
            {
              id: item.id,
              reference: item.sc_request_number || req.request_reference,
              itemKind: "supply",
              name: item.item_name,
              category: item.item_category || "Company Supplies",
              quantity: qty,
              unit: item.unit_of_measurement || "units",
              weightKg: posNum(item.total_weight_kg),
              dimensions: item.dimensions_text || null,
              fragile: isFragileText(item.handling_requirements?.join(" "), item.item_description),
              handlingInstructions: item.handling_requirements?.join(", ") || null,
              status: item.ftm_item_status,
              recipientName: req.recipient_name || null,
              destinationAddress: destAddr,
              proofUrl: req.delivery_proof_url || null,
              returnProofUrl: null,
              failureReason: null,
              updatedAt: completionDate,
            },
          ],
          proofOfPickup: item.picked_up_at
            ? { photoUrl: null, signatureUrl: null, receiverName: item.picked_up_by || dv.assignedDriverName, timestamp: item.picked_up_at, notes: null }
            : null,
          proofOfDelivery:
            req.delivery_proof_url || itemTerm === "Delivered"
              ? { photoUrl: req.delivery_proof_url || null, signatureUrl: null, receiverName: item.delivered_by || req.recipient_name || null, timestamp: completionDate, notes: req.delivery_proof_notes || null, scannedBarcodes: [] }
              : null,
          returnProof: null,
          failureReason: null,
          cancellationReason: null,
          vehicleInspection: null,
          cargoAcknowledgment: null,
          statusHistory: completionDate
            ? [{ id: `${key}-ev`, status: itemTerm, message: `${item.item_name} marked ${itemTerm}.`, actorName: item.delivered_by || item.picked_up_by || null, source: "supply", timestamp: completionDate }]
            : [],
        });
      }
      continue;
    }

    const key = `request:${req.id}`;
    if (recordsById.has(key)) continue;
    const dv = resolveDriverVehicle(
      req.trip_id ? tripById.get(String(req.trip_id)) : undefined,
      req.assigned_driver_id,
      req.assigned_vehicle_id,
      req.assigned_driver_name,
      req.assigned_vehicle_plate
    );

    const isParcelReq = req.request_type === "business_parcel";
    const transportationType: VrdsHistoryCategory = isParcelReq ? "Parcel Delivery" : "Company Supplies";
    const quantities = emptyQuantities();
    const manifest: VrdsHistoryCargoItem[] = (req.items || []).map((item) => {
      const qty = Math.max(1, Number(item.quantity) || 1);
      quantities.totalSupplies += qty;
      if (item.ftm_item_status === "delivered" || termStatus === "Completed") quantities.deliveredSupplies += qty;
      else if (item.ftm_item_status === "returned" || termStatus === "Returned") quantities.returnedSupplies += qty;
      else if (item.ftm_item_status === "failed") quantities.failedSupplies += qty;
      return {
        id: item.id,
        reference: item.sc_request_number || req.request_reference,
        itemKind: isParcelReq ? "parcel" : "supply",
        name: item.item_name,
        category: item.item_category || transportationType,
        quantity: qty,
        unit: item.unit_of_measurement || "units",
        weightKg: posNum(item.total_weight_kg),
        dimensions: item.dimensions_text || null,
        fragile: isFragileText(item.handling_requirements?.join(" "), item.item_description),
        handlingInstructions: item.handling_requirements?.join(", ") || null,
        status: item.ftm_item_status || termStatus,
        recipientName: req.recipient_name || null,
        destinationAddress: req.delivery_complete_address || null,
        proofUrl: req.delivery_proof_url || null,
        returnProofUrl: null,
        failureReason: req.rejection_reason || null,
        updatedAt: req.updated_at || req.created_at || null,
      };
    });

    const tabs: VrdsHistoryTabId[] = ["all"];
    if (termStatus === "Cancelled" || termStatus === "Rejected") tabs.push("cancelled_requests");
    else if (termStatus === "Returned") tabs.push(isParcelReq ? "returned_parcels" : "returned_supplies");
    else tabs.push("completed_deliveries");

    const cargoQty = manifest.reduce((sum, m) => sum + m.quantity, 0) || Math.max(0, Number(req.total_items_packages || 0));
    const completionDate = pickLatestIso(req.updated_at, req.reviewed_at, req.created_at);
    const destAddr = req.delivery_complete_address || "Metro Manila";

    recordsById.set(key, {
      id: key,
      recordKind: "request",
      reference: req.request_reference,
      parentTripId: req.trip_id || null,
      requestReference: req.request_reference,
      tripIsStillActive: false,
      transportationType,
      workflowMode: isParcelReq ? dv.workflowMode : "truck_bulk_transport",
      assignedDriverId: dv.driverId,
      assignedDriverName: dv.assignedDriverName,
      driverPhone: dv.driverPhone,
      assignedVehicleId: dv.vehicleId,
      assignedVehiclePlate: dv.assignedVehiclePlate,
      vehicleType: dv.vehicleType,
      vehicleCategory: dv.vehicleCategory,
      branch: resolveBranchLabel(input.branches, req.destination_branch, req.branch, destAddr),
      barangay: resolveBarangayLabel(destAddr, null, req.destination_lat, req.destination_lng),
      designatedBarangays: dv.designatedBarangays,
      deliveryBatchLabel: null,
      cargoQuantity: cargoQty,
      cargoUnitLabel: formatQtyLabel(cargoQty, isParcelReq ? "parcel" : "supply"),
      quantities,
      deliveryStatus: termStatus,
      rawStatus: req.status,
      completionDate,
      tabs,
      pickupLocation: {
        name: req.pickup_location_name || "Pickup Location",
        address: req.pickup_complete_address || "",
        contactName: req.pickup_contact_person || null,
        contactPhone: req.pickup_contact_number || null,
        timestamp: req.scheduled_pickup_at || null,
      },
      deliveryLocations: [
        {
          name: req.destination_branch || "Destination Branch",
          address: destAddr,
          recipientName: req.recipient_name || null,
          recipientPhone: req.recipient_contact_number || null,
          status: termStatus,
          timestamp: completionDate,
        },
      ],
      requestDetails: {
        department: req.requesting_department || null,
        requesterName: req.requester_name || null,
        requesterContact: req.requester_contact_number || null,
        priority: req.request_priority || null,
        purpose: req.purpose_of_transportation || null,
        requestedDeliveryDate: req.requested_delivery_date || null,
        notes: req.additional_remarks || null,
      },
      cargoManifest: manifest,
      proofOfPickup: null,
      proofOfDelivery: req.delivery_proof_url
        ? { photoUrl: req.delivery_proof_url, signatureUrl: null, receiverName: req.recipient_name || null, timestamp: completionDate, notes: req.delivery_proof_notes || null, scannedBarcodes: [] }
        : null,
      returnProof: null,
      failureReason: null,
      cancellationReason: termStatus === "Cancelled" || termStatus === "Rejected" ? cleanStr(req.rejection_reason ?? req.review_remarks) : null,
      vehicleInspection: null,
      cargoAcknowledgment: null,
      statusHistory: sortTimeline(
        (req.events || []).map((ev) => ({
          id: `req-${ev.id}`,
          status: ev.new_status || ev.event_type,
          message: ev.remarks || ev.event_type,
          actorName: ev.actor_name || null,
          source: "request" as const,
          timestamp: ev.created_at || null,
        }))
      ),
    });
  }

  const records = [...recordsById.values()].sort((a, b) => {
    const ta = a.completionDate ? Date.parse(a.completionDate) : 0;
    const tb = b.completionDate ? Date.parse(b.completionDate) : 0;
    return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
  });

  const uniqueSorted = <T extends string>(vals: Iterable<T>) =>
    [...new Set([...vals].map((v) => v.trim()).filter((v) => v && v !== "Unassigned"))]
      .sort((a, b) => a.localeCompare(b)) as T[];

  const filterOptions: VrdsHistoryFilterOptions = {
    drivers: uniqueSorted(records.map((r) => r.assignedDriverName)),
    vehicles: uniqueSorted(records.map((r) => r.assignedVehiclePlate)),
    vehicleTypes: uniqueSorted(records.map((r) => r.vehicleType)),
    branches: uniqueSorted(records.map((r) => r.branch)),
    barangays: uniqueSorted(records.flatMap((r) => [r.barangay, ...r.designatedBarangays])),
    categories: ["Parcel Delivery", "Company Supplies", "Mixed Cargo"],
    statuses: ["Completed", "Delivered", "Failed", "Returned", "Cancelled", "Rejected", "Missing Parcel"],
  };

  return {
    summary: computeVrdsHistorySummary(records),
    tabCounts: computeVrdsHistoryTabCounts(records),
    filterOptions,
    records,
  };
}
