import "server-only";
import crypto from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AIRSHIP_COURIER_NAME, getAirshipCouriers } from "./ftmCourier";
import { searchGeocode } from "./ftmGeocode";
import { createFtmFreightClient, createFtmOwnedParcelClient, getFtmFreightConfig } from "./ftmSupabase";
import { isMetroManilaLocation, isWithinMetroManila, METRO_MANILA_MAP_CENTER } from "../metroManilaGeo";
import { SERVICE_AREA_CITIES, SERVICE_CITY_BOUNDS } from "../serviceAreas";

export const FREIGHT_PARCEL_ID_PREFIX = "FRT-";
const RUNTIME_DIR = path.join(process.cwd(), "app", "(ftm)", ".runtime");
const RUNTIME_STATE_FILE = path.join(RUNTIME_DIR, "freight-integration-state.json");
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type FtmFreightLifecycleEvent =
  | "picked_up"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "failed_delivery"
  | "returned"
  | "cancelled";

export type FreightStatusMapping = {
  ftmEvent: FtmFreightLifecycleEvent;
  ftmParcelStatus: string;
  freightStatus:
    | "Picked Up"
    | "In Transit"
    | "Out for Delivery"
    | "Delivered"
    | "Delivery Failed"
    | "Returned"
    | "Cancelled";
  progress: number;
};

export interface FreightShipmentRecord {
  id: string;
  freight_dispatch_id: string | null;
  freight_shipment_id: string;
  target_code: string | null;
  freight_external_reference: string | null;
  dispatch_sent_at: string | null;
  freight_reference: string | null;
  tracking_number: string;
  ftm_parcel_id: string;
  source_channel: string;
  freight_status: string;
  ftm_status: string;
  sender_name: string | null;
  sender_phone: string | null;
  recipient_name: string | null;
  recipient_phone: string | null;
  pickup_address: string | null;
  delivery_address: string;
  parcel_description: string | null;
  package_count: number;
  weight_kg: number;
  dimensions: string | null;
  delivery_priority: string;
  special_instructions: string | null;
  requested_delivery_date: string | null;
  ack_status: "pending" | "acknowledged" | "failed" | "not_applicable";
  ack_at: string | null;
  ack_error: string | null;
  last_outbound_status: string | null;
  last_outbound_synced_at: string | null;
  last_outbound_error: string | null;
  outbound_retry_count: number;
  raw_payload: Record<string, unknown>;
  received_at: string;
  updated_at: string;
}

export interface FreightSyncLogRecord {
  id: string;
  freight_link_id: string | null;
  freight_shipment_id: string;
  freight_dispatch_id: string | null;
  ftm_parcel_id: string | null;
  direction: "inbound" | "outbound";
  event_key: string;
  event_type: string;
  target_status: string | null;
  endpoint_used: string | null;
  status: "pending" | "succeeded" | "failed" | "pending_retry" | "skipped_duplicate";
  attempts: number;
  http_status: number | null;
  request_payload: Record<string, unknown>;
  response_payload: Record<string, unknown> | null;
  error_message: string | null;
  occurred_at: string;
  next_retry_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface NormalizedFreightShipmentInput {
  freightDispatchId: string | null;
  freightShipmentId: string;
  targetCode: string | null;
  freightExternalReference: string | null;
  dispatchSentAt: string | null;
  freightReference: string | null;
  trackingNumber: string;
  freightStatus: string;
  workflowState: string | null;
  sourceChannel: string;
  senderName: string | null;
  senderPhone: string | null;
  recipientName: string;
  recipientPhone: string | null;
  pickupAddress: string;
  deliveryAddress: string;
  city: string | null;
  destLat: number | null;
  destLng: number | null;
  parcelDescription: string;
  packageCount: number;
  weightKg: number;
  dimensions: string | null;
  deliveryPriority: "Low" | "Normal" | "High" | "Urgent";
  specialInstructions: string | null;
  requestedDeliveryDate: string | null;
  rawPayload: Record<string, unknown>;
}

export interface FreightOutboundEventInput {
  eventType: FtmFreightLifecycleEvent;
  occurredAt?: string;
  location?: string | null;
  lat?: number | null;
  lng?: number | null;
  remarks?: string | null;
  proofOfDeliveryUrl?: string | null;
  tripId?: string | null;
  bookingId?: string | null;
  routePlanId?: string | null;
}

type RuntimeFreightState = {
  shipments: FreightShipmentRecord[];
  logs: FreightSyncLogRecord[];
};

const TERMINAL_FREIGHT_STATUSES = new Set([
  "archived",
  "delivered",
  "completed",
  "cancelled",
  "canceled",
  "returned",
  "failed",
  "delivery failed",
  "delivery_failed",
  "void",
]);

const TERMINAL_FREIGHT_WORKFLOW_STATES = new Set([
  "ARCHIVED",
  "DELIVERED",
  "COMPLETED",
  "CANCELLED",
  "CANCELED",
  "RETURNED",
  "FAILED",
  "VOID",
]);

const ELIGIBLE_FREIGHT_STATUSES = new Set([
  "intake",
  "registered",
  "created",
  "pending",
  "confirmed",
  "picked up",
  "picked_up",
  "in transit",
  "in_transit",
  "out for delivery",
  "out_for_delivery",
  "ready for delivery",
  "ready_for_delivery",
  "ready for dispatch",
  "ready_for_dispatch",
  "handed over",
  "handed_over",
  "pickup scheduled",
  "pickup_scheduled",
  "at destination hub",
  "at_destination_hub",
  "at origin hub",
  "at_origin_hub",
  "batched",
]);

const ELIGIBLE_FREIGHT_WORKFLOW_STATES = new Set([
  "INTAKE",
  "REGISTERED",
  "PENDING",
  "CONFIRMED",
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "READY_FOR_DELIVERY",
  "READY_FOR_DISPATCH",
  "DISPATCHED_TO_FLEET",
  "FLEET_READY",
]);

const PRIORITY_VALUES = new Set(["Low", "Normal", "High", "Urgent"]);

export interface FreightApiPollResult {
  ok: boolean;
  endpoint: string;
  httpStatus: number | null;
  dispatches: Array<Record<string, unknown>>;
  error: string | null;
}

export const FREIGHT_DISPATCH_SELECT =
  "id,shipment_id,dispatch_target,target_code,dispatch_status,payload,external_reference,last_error,sent_at,acknowledged_at,created_at,updated_at";
export const FREIGHT_SHIPMENT_SELECT =
  "id,reference,tracking_number,shipper,consignee,client_name,origin,destination,status,workflow_state,cargo_type,weight_kg,description,dimensions,length_cm,width_cm,height_cm,recipient_phone,expected_delivery_date,service_type,current_hub_id,current_lat,current_lng,archived_at,created_at";
export const FREIGHT_DESTINATION_SELECT =
  "shipment_id,address_line_1,address_line_2,barangay,city_municipality,province_or_region,postal_code,normalized_address";
export const FREIGHT_HUB_SELECT = "id,name,code,address,city,province";

const CONFIDENTIAL_FREIGHT_KEYS = new Set([
  "cod_amount",
  "shipping_fee",
  "base_shipping_fee",
  "additional_charges",
  "total_shipping_fee",
  "payment_reference",
  "billing_account",
  "walk_in_transaction_id",
  "seller_id",
  "client_id",
]);

export function sanitizeFreightRawPayload(raw: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw || {})) {
    if (CONFIDENTIAL_FREIGHT_KEYS.has(key.toLowerCase())) continue;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      clean[key] = sanitizeFreightRawPayload(value as Record<string, unknown>);
    } else {
      clean[key] = value;
    }
  }
  return clean;
}

export interface FreightIntegrationHealth {
  status: "healthy" | "degraded" | "unconfigured";
  channel: "shared_supabase" | "freight_http_api" | "unconfigured";
  checkedAt: string;
  latencyMs: number | null;
  pendingDispatches: number | null;
  error: string | null;
}

export type FreightSyncTransportMode =
  | "freight_supabase"
  | "freight_http_api"
  | "freight_http_api+supabase_fallback"
  | "unconfigured";

export interface FreightSyncRunResult {
  skipped: boolean;
  transportUsed: FreightSyncTransportMode;
  apiPoll: {
    endpoint: string | null;
    ok: boolean;
    httpStatus: number | null;
    error: string | null;
  } | null;
  scannedDispatches: number;
  scannedShipments: number;
  ingested: number;
  reconciled: number;
  duplicates: number;
  failed: number;
  errors: Array<{ shipmentId: string; error: string }>;
}

let lastAutoSyncAt = 0;
let activeSyncPromise: Promise<FreightSyncRunResult> | null = null;

function cleanText(value: unknown, maxLen = 600): string {
  return String(value ?? "").trim().slice(0, maxLen);
}

function cleanOptionalText(value: unknown, maxLen = 600): string | null {
  const s = cleanText(value, maxLen);
  return s ? s : null;
}

function isMissingIntegrationTable(error: unknown): boolean {
  const msg = String((error as { message?: string })?.message || error || "");
  return /could not find the table|does not exist|schema cache|relation .* does not exist/i.test(msg);
}

function safeCompareSecret(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifyFreightWebhookAuth(
  request: Request,
  rawBody = "",
  expectedSecretOverride?: string,
): { ok: true; method: string } | { ok: false; status: number; message: string } {
  const configSecret = expectedSecretOverride !== undefined
    ? expectedSecretOverride.trim()
    : (getFtmFreightConfig().webhookSecret || "").trim();

  if (!configSecret) {
    return {
      ok: false,
      status: 503,
      message: "FTM_FREIGHT_WEBHOOK_SECRET is not configured on the FTM server.",
    };
  }

  const headerSecret =
    request.headers.get("x-freight-secret") ||
    request.headers.get("x-webhook-secret") ||
    request.headers.get("x-integration-secret") ||
    "";
  const authHeader = request.headers.get("authorization") || "";
  const bearerToken = /^Bearer\s+(.+)$/i.test(authHeader) ? authHeader.replace(/^Bearer\s+/i, "").trim() : "";

  if (headerSecret && safeCompareSecret(headerSecret.trim(), configSecret)) {
    return { ok: true, method: "shared-secret-header" };
  }
  if (bearerToken && safeCompareSecret(bearerToken, configSecret)) {
    return { ok: true, method: "bearer-token" };
  }

  const sigHeader = (
    request.headers.get("x-webhook-signature") ||
    request.headers.get("x-freight-signature") ||
    request.headers.get("x-signature") ||
    ""
  ).trim();
  if (sigHeader && rawBody) {
    const cleanSig = sigHeader.replace(/^sha256=/i, "").trim().toLowerCase();
    const expectedHmac = crypto.createHmac("sha256", configSecret).update(rawBody, "utf8").digest("hex").toLowerCase();
    if (safeCompareSecret(cleanSig, expectedHmac)) {
      return { ok: true, method: "hmac-sha256" };
    }
  }

  return {
    ok: false,
    status: 401,
    message: "Unauthorized Freight integration request.",
  };
}

export function mapFtmEventToFreightStatus(eventType: string): FreightStatusMapping | null {
  const norm = eventType
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

  switch (norm) {
    case "picked_up":
    case "pickup_confirmed":
    case "collected":
      return {
        ftmEvent: "picked_up",
        ftmParcelStatus: "picked_up",
        freightStatus: "Picked Up",
        progress: 30,
      };
    case "in_transit":
    case "transit":
    case "started":
      return {
        ftmEvent: "in_transit",
        ftmParcelStatus: "in_transit",
        freightStatus: "In Transit",
        progress: 55,
      };
    case "out_for_delivery":
    case "en_route_delivery":
      return {
        ftmEvent: "out_for_delivery",
        ftmParcelStatus: "in_transit",
        freightStatus: "Out for Delivery",
        progress: 80,
      };
    case "delivered":
    case "completed":
    case "completed_with_remaining":
      return {
        ftmEvent: "delivered",
        ftmParcelStatus: "delivered",
        freightStatus: "Delivered",
        progress: 100,
      };
    case "failed_delivery":
    case "delivery_failed":
    case "delayed":
    case "exception":
    case "missing_parcel":
      return {
        ftmEvent: "failed_delivery",
        ftmParcelStatus: "delayed",
        freightStatus: "Delivery Failed",
        progress: 80,
      };
    case "returned":
    case "returning":
    case "returned_to_origin":
      return {
        ftmEvent: "returned",
        ftmParcelStatus: "returned",
        freightStatus: "Returned",
        progress: 100,
      };
    case "cancelled":
    case "canceled":
      return {
        ftmEvent: "cancelled",
        ftmParcelStatus: "cancelled",
        freightStatus: "Cancelled",
        progress: 0,
      };
    default:
      return null;
  }
}

export function normalizeFreightPriority(value: unknown): "Low" | "Normal" | "High" | "Urgent" {
  const s = cleanText(value, 32).toLowerCase();
  if (s === "urgent") return "Urgent";
  if (s === "high") return "High";
  if (s === "low") return "Low";
  return PRIORITY_VALUES.has(cleanText(value, 32)) ? (cleanText(value, 32) as "Low" | "Normal" | "High" | "Urgent") : "Normal";
}

function formatDimensions(source: Record<string, unknown>): string | null {
  const explicit = cleanOptionalText(source.dimensions ?? source.package_dimensions ?? source.dimension_text, 120);
  if (explicit) return explicit;
  const l = Number(source.length_cm ?? source.length);
  const w = Number(source.width_cm ?? source.width);
  const h = Number(source.height_cm ?? source.height);
  if (Number.isFinite(l) && l > 0 && Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) {
    return `${l}x${w}x${h} cm`;
  }
  return null;
}

function inferCityName(address: string, explicitCity?: unknown): string | null {
  const rawCity = cleanOptionalText(explicitCity, 120);
  if (rawCity) return rawCity;
  const lower = address.toLowerCase();
  for (const city of SERVICE_AREA_CITIES) {
    if (lower.includes(city.toLowerCase())) return city;
  }
  if (/\bncr\b|metro manila/i.test(lower)) return "Manila";
  return null;
}

function getCityFallbackCoords(city: string | null): { lat: number; lng: number } {
  if (city) {
    const matched = SERVICE_AREA_CITIES.find(
      (candidate) => candidate.toLowerCase() === city.toLowerCase(),
    );
    if (matched) {
      const box = SERVICE_CITY_BOUNDS[matched];
      if (box) {
        return {
          lat: Number(((box.minLat + box.maxLat) / 2).toFixed(6)),
          lng: Number(((box.minLng + box.maxLng) / 2).toFixed(6)),
        };
      }
    }
  }
  return { lat: METRO_MANILA_MAP_CENTER.lat, lng: METRO_MANILA_MAP_CENTER.lng };
}

export function validateAndNormalizeFreightShipment(
  raw: Record<string, unknown>,
  options: {
    dispatchRecord?: Record<string, unknown> | null;
    destinationRecord?: Record<string, unknown> | null;
    hubRecord?: Record<string, unknown> | null;
    sourceChannel?: string;
  } = {},
): { ok: true; value: NormalizedFreightShipmentInput } | { ok: false; error: string } {
  const dispatch = options.dispatchRecord || null;
  const asObj = (val: unknown): Record<string, unknown> =>
    val && typeof val === "object" && !Array.isArray(val) ? (val as Record<string, unknown>) : {};
  const dispatchPayload = asObj(dispatch?.payload ?? raw.payload);
  const nestedShipment = asObj(raw.shipment ?? dispatchPayload.shipment);
  const nestedParcel = asObj(dispatchPayload.parcel ?? raw.parcel);
  const nestedSender = asObj(dispatchPayload.sender ?? nestedShipment.sender ?? raw.sender);
  const nestedRecipient = asObj(dispatchPayload.recipient ?? nestedShipment.recipient ?? raw.recipient);
  const nestedPickup = asObj(dispatchPayload.pickup ?? nestedShipment.pickup ?? raw.pickup);
  const nestedDelivery = asObj(dispatchPayload.delivery ?? nestedShipment.delivery ?? raw.delivery);
  const nestedPackage = asObj(dispatchPayload.package ?? nestedParcel.package ?? raw.package);

  // Merge nested JSONB dispatch payload + shipment row + explicit overrides
  const merged: Record<string, unknown> = {
    ...dispatchPayload,
    ...nestedPackage,
    ...nestedParcel,
    ...nestedShipment,
    ...(nestedSender.name ? { sender_name: nestedSender.name } : {}),
    ...(nestedSender.phone || nestedSender.contact ? { sender_phone: nestedSender.phone ?? nestedSender.contact } : {}),
    ...(nestedRecipient.name ? { recipient_name: nestedRecipient.name } : {}),
    ...(nestedRecipient.phone || nestedRecipient.contact ? { recipient_phone: nestedRecipient.phone ?? nestedRecipient.contact } : {}),
    ...(nestedPickup.address ? { pickup_address: nestedPickup.address } : {}),
    ...(nestedPickup.location || nestedPickup.hub ? { pickup_location: nestedPickup.location ?? nestedPickup.hub } : {}),
    ...(nestedDelivery.address ? { delivery_address: nestedDelivery.address } : {}),
    ...(nestedDelivery.city ? { city: nestedDelivery.city } : {}),
    ...(nestedDelivery.lat != null ? { dest_lat: nestedDelivery.lat } : {}),
    ...(nestedDelivery.lng != null ? { dest_lng: nestedDelivery.lng } : {}),
    ...(nestedDelivery.instructions ? { special_instructions: nestedDelivery.instructions } : {}),
    ...raw,
  };

  const freightDispatchId = cleanOptionalText(
    dispatch?.id ?? merged.dispatch_id ?? merged.freight_dispatch_id,
    120,
  );
  const targetCode = cleanOptionalText(
    dispatch?.target_code ?? merged.target_code,
    80,
  );
  const freightExternalReference = cleanOptionalText(
    dispatch?.external_reference ?? merged.external_reference,
    120,
  );
  const dispatchSentAt = cleanOptionalText(
    dispatch?.sent_at ?? merged.sent_at,
    64,
  );
  const freightShipmentId = cleanText(
    merged.freight_shipment_id ?? merged.shipment_id ?? dispatch?.shipment_id ?? merged.id,
    120,
  );
  if (!freightShipmentId) {
    return { ok: false, error: "Freight shipment ID (shipment_id or id) is required." };
  }

  const freightReference = cleanOptionalText(
    merged.freight_reference ?? merged.reference ?? merged.shipment_reference ?? merged.po_number,
    120,
  );
  const trackingNumber = cleanText(
    merged.tracking_number ?? merged.trackingNumber ?? merged.external_tracking_number ?? freightReference,
    120,
  );
  if (!trackingNumber) {
    return { ok: false, error: `Shipment ${freightShipmentId} is missing a tracking_number or reference.` };
  }

  const destRec = options.destinationRecord || null;
  const joinedDestRecAddress = [
    destRec?.address_line_1,
    destRec?.address_line_2,
    destRec?.barangay,
    destRec?.city_municipality,
    destRec?.province_or_region,
  ]
    .filter(Boolean)
    .join(", ");
  const deliveryAddress = cleanText(
    [
      merged.delivery_address,
      merged.dropoff_location,
      merged.dropoff_address,
      destRec?.normalized_address,
      joinedDestRecAddress,
      merged.destination_address,
      merged.destination,
      merged.address,
    ].find((v) => v != null && String(v).trim() !== ""),
    400,
  );
  if (!deliveryAddress) {
    return { ok: false, error: `Shipment ${trackingNumber} is missing a delivery destination address.` };
  }

  const hub = options.hubRecord || null;
  const hubFormatted = hub
    ? [hub.name, hub.address, hub.city, hub.province].filter(Boolean).join(", ")
    : "";
  const pickupAddress =
    cleanOptionalText(
      merged.pickup_address ?? merged.pickup_location ?? merged.origin_address ?? hubFormatted ?? merged.origin,
      400,
    ) || "Airship Express Hub - Binondo, Manila";

  const senderName = cleanOptionalText(
    merged.sender_name ?? merged.shipper ?? merged.client_name ?? merged.seller_name,
    200,
  );
  const senderPhone = cleanOptionalText(merged.sender_phone ?? merged.shipper_phone ?? merged.sender_contact, 64);
  const recipientName =
    cleanOptionalText(merged.recipient_name ?? merged.consignee ?? merged.customer_name, 200) || "Freight Recipient";
  const recipientPhone = cleanOptionalText(
    merged.recipient_phone ?? merged.consignee_phone ?? merged.customer_number ?? merged.recipient_contact,
    64,
  );

  const rawPackageCount = Number(merged.package_count ?? merged.parcel_count ?? merged.quantity ?? 1);
  const packageCount = Number.isFinite(rawPackageCount) && rawPackageCount >= 1 ? Math.trunc(rawPackageCount) : 1;
  const rawWeight = Number(merged.weight_kg ?? merged.weight ?? merged.chargeable_weight_kg ?? 0);
  const weightKg = Number.isFinite(rawWeight) && rawWeight >= 0 ? Number(rawWeight.toFixed(2)) : 0;

  const rawLat = Number(merged.dest_lat ?? merged.delivery_lat ?? merged.latitude);
  const rawLng = Number(merged.dest_lng ?? merged.delivery_lng ?? merged.longitude);
  const destLat = Number.isFinite(rawLat) && !(rawLat === 0 && rawLng === 0) ? rawLat : null;
  const destLng = Number.isFinite(rawLng) && !(rawLat === 0 && rawLng === 0) ? rawLng : null;

  const parcelDescription =
    cleanOptionalText(merged.parcel_description ?? merged.description ?? merged.cargo_type, 300) ||
    "Freight Parcel";
  const city = inferCityName(deliveryAddress, destRec?.city_municipality ?? merged.city);
  const geoCheck = isMetroManilaLocation({
    lat: destLat,
    lng: destLng,
    city: destRec?.city_municipality ?? merged.city,
    region: destRec?.province_or_region ?? merged.province_or_region ?? merged.region,
    address: deliveryAddress,
  });
  if (!geoCheck.ok) {
    return {
      ok: false,
      error: `Shipment ${trackingNumber}: ${geoCheck.reason || "Destination is outside Metro Manila (NCR)."} Airship Express FTM accepts Metro Manila deliveries only.`,
    };
  }
  const specialInstructions = cleanOptionalText(
    merged.special_instructions ?? merged.instructions ?? merged.notes ?? merged.handling_instructions,
    500,
  );
  const requestedDeliveryDate = cleanOptionalText(
    merged.requested_delivery_date ?? merged.expected_delivery_date ?? merged.eta,
    64,
  );
  const freightStatus = cleanText(merged.status ?? dispatch?.dispatch_status ?? "Ready for Dispatch", 80);
  const workflowState = cleanOptionalText(merged.workflow_state, 80);

  return {
    ok: true,
    value: {
      freightDispatchId,
      freightShipmentId,
      targetCode,
      freightExternalReference,
      dispatchSentAt,
      freightReference,
      trackingNumber,
      freightStatus,
      workflowState,
      sourceChannel: options.sourceChannel || cleanText(merged.source_channel, 64) || "freight_supabase",
      senderName,
      senderPhone,
      recipientName,
      recipientPhone,
      pickupAddress,
      deliveryAddress,
      city,
      destLat,
      destLng,
      parcelDescription,
      packageCount,
      weightKg,
      dimensions: formatDimensions(merged),
      deliveryPriority: normalizeFreightPriority(merged.delivery_priority ?? merged.priority ?? merged.service_type),
      specialInstructions,
      requestedDeliveryDate,
      rawPayload: sanitizeFreightRawPayload(merged),
    },
  };
}

export function isEligibleFreightShipmentRow(row: Record<string, unknown>): boolean {
  if (row.archived_at != null && String(row.archived_at).trim() !== "") return false;
  const status = cleanText(row.status, 80).toLowerCase();
  const workflowState = cleanText(row.workflow_state, 80).toUpperCase();
  if (TERMINAL_FREIGHT_STATUSES.has(status) || TERMINAL_FREIGHT_WORKFLOW_STATES.has(workflowState)) {
    return false;
  }
  return ELIGIBLE_FREIGHT_STATUSES.has(status) || ELIGIBLE_FREIGHT_WORKFLOW_STATES.has(workflowState);
}

function readRuntimeState(): RuntimeFreightState {
  try {
    if (!existsSync(RUNTIME_STATE_FILE)) return { shipments: [], logs: [] };
    const parsed = JSON.parse(readFileSync(RUNTIME_STATE_FILE, "utf8")) as Partial<RuntimeFreightState>;
    return {
      shipments: Array.isArray(parsed.shipments) ? parsed.shipments : [],
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
    };
  } catch {
    return { shipments: [], logs: [] };
  }
}

function writeRuntimeState(state: RuntimeFreightState) {
  try {
    if (!existsSync(RUNTIME_DIR)) mkdirSync(RUNTIME_DIR, { recursive: true });
    writeFileSync(
      RUNTIME_STATE_FILE,
      JSON.stringify(
        {
          shipments: state.shipments.slice(0, 500),
          logs: state.logs.slice(0, 1000),
        },
        null,
        2,
      ),
      "utf8",
    );
  } catch (err) {
    console.warn("[freight-integration] Unable to write local runtime state:", err);
  }
}

async function resolveDeliveryCoordinates(
  deliveryAddress: string,
  city: string | null,
  lat: number | null,
  lng: number | null,
): Promise<{ lat: number; lng: number }> {
  if (lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng)) {
    return { lat, lng };
  }
  try {
    const query = city && !deliveryAddress.toLowerCase().includes(city.toLowerCase())
      ? `${deliveryAddress}, ${city}, Metro Manila`
      : deliveryAddress;
    const candidates = await searchGeocode(query);
    const first = Array.isArray(candidates) ? candidates[0] : null;
    const gLat = Number((first as { lat?: unknown })?.lat);
    const gLng = Number((first as { lon?: unknown })?.lon);
    if (Number.isFinite(gLat) && Number.isFinite(gLng) && isWithinMetroManila(gLat, gLng)) {
      return { lat: gLat, lng: gLng };
    }
  } catch {
    // Offline or geocoder rate-limited; use city fallback below.
  }
  return getCityFallbackCoords(city);
}

async function recordSyncLog(
  ftmClient: SupabaseClient,
  entry: Omit<FreightSyncLogRecord, "id" | "created_at" | "updated_at"> & { id?: string },
): Promise<{ record: FreightSyncLogRecord | null; duplicate: boolean; migrationPending: boolean }> {
  const nowIso = new Date().toISOString();
  const payload = {
    freight_link_id: entry.freight_link_id,
    freight_shipment_id: entry.freight_shipment_id,
    freight_dispatch_id: entry.freight_dispatch_id,
    ftm_parcel_id: entry.ftm_parcel_id,
    direction: entry.direction,
    event_key: entry.event_key,
    event_type: entry.event_type,
    target_status: entry.target_status,
    endpoint_used: entry.endpoint_used,
    status: entry.status,
    attempts: entry.attempts,
    http_status: entry.http_status,
    request_payload: entry.request_payload,
    response_payload: entry.response_payload,
    error_message: entry.error_message,
    occurred_at: entry.occurred_at,
    next_retry_at: entry.next_retry_at,
    updated_at: nowIso,
  };

  const { data: existing, error: existingErr } = await ftmClient
    .from("ftm_freight_sync_logs")
    .select("*")
    .eq("event_key", entry.event_key)
    .maybeSingle();

  if (!existingErr && existing) {
    const existingStatus = String(existing.status || "");
    if (existingStatus === "succeeded" || existingStatus === "skipped_duplicate") {
      return { record: existing as FreightSyncLogRecord, duplicate: true, migrationPending: false };
    }
    const { data: updated, error: updateErr } = await ftmClient
      .from("ftm_freight_sync_logs")
      .update(payload)
      .eq("id", existing.id)
      .select("*")
      .maybeSingle();
    if (!updateErr && updated) {
      return { record: updated as FreightSyncLogRecord, duplicate: false, migrationPending: false };
    }
  }

  if (existingErr && isMissingIntegrationTable(existingErr)) {
    const runtime = readRuntimeState();
    const idx = runtime.logs.findIndex((item) => item.event_key === entry.event_key);
    if (idx >= 0) {
      const curr = runtime.logs[idx];
      if (curr.status === "succeeded" || curr.status === "skipped_duplicate") {
        return { record: curr, duplicate: true, migrationPending: true };
      }
      const updatedLog: FreightSyncLogRecord = { ...curr, ...payload, updated_at: nowIso };
      runtime.logs[idx] = updatedLog;
      writeRuntimeState(runtime);
      return { record: updatedLog, duplicate: false, migrationPending: true };
    }
    const insertedLog: FreightSyncLogRecord = {
      id: entry.id || crypto.randomUUID(),
      ...payload,
      created_at: nowIso,
    };
    runtime.logs.unshift(insertedLog);
    writeRuntimeState(runtime);
    return { record: insertedLog, duplicate: false, migrationPending: true };
  }

  const { data: inserted, error: insertErr } = await ftmClient
    .from("ftm_freight_sync_logs")
    .insert({ ...payload, created_at: nowIso })
    .select("*")
    .maybeSingle();

  if (insertErr) {
    if (isMissingIntegrationTable(insertErr)) {
      const runtime = readRuntimeState();
      const insertedLog: FreightSyncLogRecord = {
        id: entry.id || crypto.randomUUID(),
        ...payload,
        created_at: nowIso,
      };
      runtime.logs.unshift(insertedLog);
      writeRuntimeState(runtime);
      return { record: insertedLog, duplicate: false, migrationPending: true };
    }
    if (/duplicate key/i.test(insertErr.message)) {
      return { record: null, duplicate: true, migrationPending: false };
    }
  }

  return {
    record: (inserted as FreightSyncLogRecord) || null,
    duplicate: false,
    migrationPending: false,
  };
}

async function upsertFreightShipmentLink(
  ftmClient: SupabaseClient,
  link: Omit<FreightShipmentRecord, "id" | "received_at" | "updated_at"> & { id?: string },
): Promise<{ record: FreightShipmentRecord; migrationPending: boolean }> {
  const nowIso = new Date().toISOString();
  const payload = {
    freight_dispatch_id: link.freight_dispatch_id,
    freight_shipment_id: link.freight_shipment_id,
    target_code: link.target_code ?? null,
    freight_external_reference: link.freight_external_reference ?? null,
    dispatch_sent_at: link.dispatch_sent_at ?? null,
    freight_reference: link.freight_reference,
    tracking_number: link.tracking_number,
    ftm_parcel_id: link.ftm_parcel_id,
    source_channel: link.source_channel,
    freight_status: link.freight_status,
    ftm_status: link.ftm_status,
    sender_name: link.sender_name,
    sender_phone: link.sender_phone,
    recipient_name: link.recipient_name,
    recipient_phone: link.recipient_phone,
    pickup_address: link.pickup_address,
    delivery_address: link.delivery_address,
    parcel_description: link.parcel_description,
    package_count: link.package_count,
    weight_kg: link.weight_kg,
    dimensions: link.dimensions,
    delivery_priority: link.delivery_priority,
    special_instructions: link.special_instructions,
    requested_delivery_date: link.requested_delivery_date,
    ack_status: link.ack_status,
    ack_at: link.ack_at,
    ack_error: link.ack_error,
    last_outbound_status: link.last_outbound_status,
    last_outbound_synced_at: link.last_outbound_synced_at,
    last_outbound_error: link.last_outbound_error,
    outbound_retry_count: link.outbound_retry_count,
    raw_payload: link.raw_payload,
    updated_at: nowIso,
  };

  const { data, error } = await ftmClient
    .from("ftm_freight_shipments")
    .upsert(payload, { onConflict: "freight_shipment_id" })
    .select("*")
    .single();

  if (!error && data) {
    return { record: data as FreightShipmentRecord, migrationPending: false };
  }

  if (error && !isMissingIntegrationTable(error)) {
    throw new Error(`Unable to store Freight shipment link: ${error.message}`);
  }

  const runtime = readRuntimeState();
  const idx = runtime.shipments.findIndex(
    (s) => s.freight_shipment_id === link.freight_shipment_id || s.ftm_parcel_id === link.ftm_parcel_id,
  );
  const existing = idx >= 0 ? runtime.shipments[idx] : null;
  const saved: FreightShipmentRecord = {
    id: existing?.id || link.id || crypto.randomUUID(),
    ...payload,
    received_at: existing?.received_at || nowIso,
    updated_at: nowIso,
  };
  if (idx >= 0) runtime.shipments[idx] = saved;
  else runtime.shipments.unshift(saved);
  writeRuntimeState(runtime);
  return { record: saved, migrationPending: true };
}

async function acknowledgeFreightDispatch(
  freightClient: SupabaseClient | null,
  dispatchId: string | null,
  ftmParcelId: string,
  lastError: string | null,
): Promise<{ status: "acknowledged" | "failed" | "not_applicable"; at: string | null; error: string | null }> {
  if (!dispatchId) return { status: "not_applicable", at: null, error: null };
  if (!freightClient) {
    return { status: "failed", at: null, error: "Freight Supabase client is not configured." };
  }

  const nowIso = new Date().toISOString();
  const updateBody = lastError
    ? {
        dispatch_status: "FAILED",
        last_error: lastError.slice(0, 500),
        updated_at: nowIso,
      }
    : {
        dispatch_status: "ACKNOWLEDGED",
        external_reference: ftmParcelId,
        acknowledged_at: nowIso,
        last_error: null,
        updated_at: nowIso,
      };

  const { error } = await freightClient
    .from("shipment_dispatches")
    .update(updateBody)
    .eq("id", dispatchId);

  if (error) {
    return { status: "failed", at: null, error: error.message };
  }
  return lastError
    ? { status: "failed", at: null, error: lastError }
    : { status: "acknowledged", at: nowIso, error: null };
}

export async function ingestFreightShipment(
  ftmClient: SupabaseClient,
  rawInput: Record<string, unknown>,
  options: {
    dispatchRecord?: Record<string, unknown> | null;
    destinationRecord?: Record<string, unknown> | null;
    hubRecord?: Record<string, unknown> | null;
    sourceChannel?: string;
    freightClient?: SupabaseClient | null;
  } = {},
): Promise<{
  ok: boolean;
  duplicate: boolean;
  ftmParcelId: string | null;
  freightShipmentId: string | null;
  freightDispatchId: string | null;
  ackStatus: string;
  migrationPending: boolean;
  error?: string;
}> {
  const parcelDb = createFtmOwnedParcelClient() || ftmClient;
  const freightClient = options.freightClient !== undefined ? options.freightClient : createFtmFreightClient();
  const normalizedResult = validateAndNormalizeFreightShipment(rawInput, {
    dispatchRecord: options.dispatchRecord,
    destinationRecord: options.destinationRecord,
    hubRecord: options.hubRecord,
    sourceChannel: options.sourceChannel,
  });

  if (!normalizedResult.ok) {
    const dispatchId = cleanOptionalText(
      options.dispatchRecord?.id ?? rawInput.dispatch_id ?? rawInput.freight_dispatch_id,
      120,
    );
    const shipmentId = cleanText(
      rawInput.freight_shipment_id ?? rawInput.shipment_id ?? rawInput.id ?? options.dispatchRecord?.shipment_id,
      120,
    ) || "unknown";
    if (dispatchId) {
      await acknowledgeFreightDispatch(freightClient, dispatchId, "", normalizedResult.error);
    }
    await recordSyncLog(ftmClient, {
      freight_link_id: null,
      freight_shipment_id: shipmentId,
      freight_dispatch_id: dispatchId,
      ftm_parcel_id: null,
      direction: "inbound",
      event_key: `inbound:${dispatchId || shipmentId}:invalid:${normalizedResult.error.slice(0, 40)}`,
      event_type: "receive_shipment",
      target_status: "invalid_payload",
      endpoint_used: options.sourceChannel || "inbound",
      status: "failed",
      attempts: 1,
      http_status: 400,
      request_payload: rawInput,
      response_payload: null,
      error_message: normalizedResult.error,
      occurred_at: new Date().toISOString(),
      next_retry_at: null,
    });
    return {
      ok: false,
      duplicate: false,
      ftmParcelId: null,
      freightShipmentId: shipmentId,
      freightDispatchId: dispatchId,
      ackStatus: dispatchId ? "failed" : "not_applicable",
      migrationPending: false,
      error: normalizedResult.error,
    };
  }

  const shipment = normalizedResult.value;
  const ftmParcelId = `${FREIGHT_PARCEL_ID_PREFIX}${shipment.freightShipmentId}`;

  // Idempotency check across BOTH ftm_freight_shipments (dispatch_id / shipment_id) and FTM public.parcels
  let existingLink: Record<string, unknown> | null = null;
  if (shipment.freightDispatchId) {
    const { data: linkByDispatch, error: dispLookupErr } = await ftmClient
      .from("ftm_freight_shipments")
      .select("id,ftm_parcel_id,ftm_status")
      .eq("freight_dispatch_id", shipment.freightDispatchId)
      .maybeSingle();
    if (!dispLookupErr && linkByDispatch) existingLink = linkByDispatch as Record<string, unknown>;
  }
  if (!existingLink) {
    const { data: linkByShipment, error: shipLookupErr } = await ftmClient
      .from("ftm_freight_shipments")
      .select("id,ftm_parcel_id,ftm_status")
      .eq("freight_shipment_id", shipment.freightShipmentId)
      .maybeSingle();
    if (!shipLookupErr && linkByShipment) existingLink = linkByShipment as Record<string, unknown>;
    if (shipLookupErr && isMissingIntegrationTable(shipLookupErr)) {
      const runtime = readRuntimeState();
      const hit = runtime.shipments.find(
        (s) =>
          (shipment.freightDispatchId && s.freight_dispatch_id === shipment.freightDispatchId) ||
          s.freight_shipment_id === shipment.freightShipmentId,
      );
      if (hit) existingLink = hit as unknown as Record<string, unknown>;
    }
  }

  const { data: existingParcel } = await parcelDb
    .from("parcels")
    .select("id,tracking_number,status")
    .or(`id.eq.${ftmParcelId},tracking_number.eq.${shipment.trackingNumber}`)
    .maybeSingle();

  const matchedExistingId = existingParcel?.id || existingLink?.ftm_parcel_id;
  if (matchedExistingId) {
    let ackStatus: "pending" | "acknowledged" | "failed" | "not_applicable" = "not_applicable";
    let ackAt: string | null = null;
    let ackError: string | null = null;
    if (shipment.freightDispatchId) {
      const ack = await acknowledgeFreightDispatch(freightClient, shipment.freightDispatchId, String(matchedExistingId), null);
      ackStatus = ack.status;
      ackAt = ack.at;
      ackError = ack.error;
    }
    const { migrationPending } = await upsertFreightShipmentLink(ftmClient, {
      freight_dispatch_id: shipment.freightDispatchId,
      freight_shipment_id: shipment.freightShipmentId,
      target_code: shipment.targetCode,
      freight_external_reference: shipment.freightExternalReference,
      dispatch_sent_at: shipment.dispatchSentAt,
      freight_reference: shipment.freightReference,
      tracking_number: shipment.trackingNumber,
      ftm_parcel_id: String(matchedExistingId),
      source_channel: shipment.sourceChannel,
      freight_status: shipment.freightStatus,
      ftm_status: String(existingParcel?.status || existingLink?.ftm_status || "picked_up"),
      sender_name: shipment.senderName,
      sender_phone: shipment.senderPhone,
      recipient_name: shipment.recipientName,
      recipient_phone: shipment.recipientPhone,
      pickup_address: shipment.pickupAddress,
      delivery_address: shipment.deliveryAddress,
      parcel_description: shipment.parcelDescription,
      package_count: shipment.packageCount,
      weight_kg: shipment.weightKg,
      dimensions: shipment.dimensions,
      delivery_priority: shipment.deliveryPriority,
      special_instructions: shipment.specialInstructions,
      requested_delivery_date: shipment.requestedDeliveryDate,
      ack_status: ackStatus,
      ack_at: ackAt,
      ack_error: ackError,
      last_outbound_status: null,
      last_outbound_synced_at: null,
      last_outbound_error: null,
      outbound_retry_count: 0,
      raw_payload: shipment.rawPayload,
    });
    return {
      ok: true,
      duplicate: true,
      ftmParcelId: String(matchedExistingId),
      freightShipmentId: shipment.freightShipmentId,
      freightDispatchId: shipment.freightDispatchId,
      ackStatus,
      migrationPending,
    };
  }

  let airshipCourierId: string | null = null;
  try {
    const couriers = await getAirshipCouriers(ftmClient);
    airshipCourierId = couriers[0]?.id || null;
  } catch {
    airshipCourierId = null;
  }

  const coords = await resolveDeliveryCoordinates(
    shipment.deliveryAddress,
    shipment.city,
    shipment.destLat,
    shipment.destLng,
  );
  const nowIso = new Date().toISOString();

  // Insert strictly with verified live `public.parcels` columns; never auto-dispatch.
  const parcelInsert: Record<string, unknown> = {
    id: ftmParcelId,
    barcode: shipment.trackingNumber,
    tracking_number: shipment.trackingNumber,
    sender_name: shipment.senderName,
    sender_phone: shipment.senderPhone,
    recipient_name: shipment.recipientName,
    recipient_phone: shipment.recipientPhone,
    customer_name: shipment.recipientName,
    customer_number: shipment.recipientPhone,
    destination: shipment.deliveryAddress,
    destination_address: shipment.deliveryAddress,
    address: shipment.deliveryAddress,
    dropoff_address: shipment.deliveryAddress,
    city: shipment.city,
    region: "Metro Manila (NCR)",
    current_parcels_location: shipment.pickupAddress,
    dest_lat: coords.lat,
    dest_lng: coords.lng,
    courier: AIRSHIP_COURIER_NAME,
    courier_id: airshipCourierId,
    weight_kg: shipment.weightKg,
    parcel_type: shipment.parcelDescription.slice(0, 120),
    priority: shipment.deliveryPriority,
    status: "picked_up",
    received_by: "Freight Integration",
    date_received: nowIso,
    received_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso,
    route_plan_id: null,
    booking_id: null,
    trip_id: null,
    driver_id: null,
    vehicle_id: null,
  };

  const { error: insertError } = await parcelDb.from("parcels").insert(parcelInsert);
  if (insertError) {
    return {
      ok: false,
      duplicate: false,
      ftmParcelId: null,
      freightShipmentId: shipment.freightShipmentId,
      freightDispatchId: shipment.freightDispatchId,
      ackStatus: "failed",
      migrationPending: false,
      error: `Unable to insert Freight parcel into FTM parcels: ${insertError.message}`,
    };
  }

  const ack = shipment.freightDispatchId
    ? await acknowledgeFreightDispatch(freightClient, shipment.freightDispatchId, ftmParcelId, null)
    : { status: "not_applicable" as const, at: null, error: null };

  const { record: linkRecord, migrationPending } = await upsertFreightShipmentLink(ftmClient, {
    freight_dispatch_id: shipment.freightDispatchId,
    freight_shipment_id: shipment.freightShipmentId,
    target_code: shipment.targetCode,
    freight_external_reference: shipment.freightExternalReference,
    dispatch_sent_at: shipment.dispatchSentAt,
    freight_reference: shipment.freightReference,
    tracking_number: shipment.trackingNumber,
    ftm_parcel_id: ftmParcelId,
    source_channel: shipment.sourceChannel,
    freight_status: shipment.freightStatus,
    ftm_status: "picked_up",
    sender_name: shipment.senderName,
    sender_phone: shipment.senderPhone,
    recipient_name: shipment.recipientName,
    recipient_phone: shipment.recipientPhone,
    pickup_address: shipment.pickupAddress,
    delivery_address: shipment.deliveryAddress,
    parcel_description: shipment.parcelDescription,
    package_count: shipment.packageCount,
    weight_kg: shipment.weightKg,
    dimensions: shipment.dimensions,
    delivery_priority: shipment.deliveryPriority,
    special_instructions: shipment.specialInstructions,
    requested_delivery_date: shipment.requestedDeliveryDate,
    ack_status: ack.status,
    ack_at: ack.at,
    ack_error: ack.error,
    last_outbound_status: null,
    last_outbound_synced_at: null,
    last_outbound_error: null,
    outbound_retry_count: 0,
    raw_payload: shipment.rawPayload,
  });

  await recordSyncLog(ftmClient, {
    freight_link_id: linkRecord.id,
    freight_shipment_id: shipment.freightShipmentId,
    freight_dispatch_id: shipment.freightDispatchId,
    ftm_parcel_id: ftmParcelId,
    direction: "inbound",
    event_key: `inbound:${shipment.freightDispatchId || shipment.freightShipmentId}`,
    event_type: "receive_shipment",
    target_status: "picked_up",
    endpoint_used: shipment.sourceChannel,
    status: ack.status === "failed" ? "pending_retry" : "succeeded",
    attempts: 1,
    http_status: 201,
    request_payload: {
      freight_shipment_id: shipment.freightShipmentId,
      tracking_number: shipment.trackingNumber,
      delivery_address: shipment.deliveryAddress,
    },
    response_payload: {
      ftm_parcel_id: ftmParcelId,
      ack_status: ack.status,
    },
    error_message: ack.error,
    occurred_at: nowIso,
    next_retry_at: ack.status === "failed" ? new Date(Date.now() + 60_000).toISOString() : null,
  });

  return {
    ok: true,
    duplicate: false,
    ftmParcelId,
    freightShipmentId: shipment.freightShipmentId,
    freightDispatchId: shipment.freightDispatchId,
    ackStatus: ack.status,
    migrationPending,
  };
}

export function extractDispatchesFromApiResponse(body: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(body)) {
    return body.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object" && !Array.isArray(item)));
  }
  if (!body || typeof body !== "object") return [];
  const obj = body as Record<string, unknown>;
  const nestedData = obj.data && typeof obj.data === "object" && !Array.isArray(obj.data)
    ? (obj.data as Record<string, unknown>)
    : null;
  const candidate =
    (Array.isArray(obj.dispatches) && obj.dispatches) ||
    (Array.isArray(obj.data) && obj.data) ||
    (nestedData && Array.isArray(nestedData.dispatches) && nestedData.dispatches) ||
    (Array.isArray(obj.items) && obj.items) ||
    (Array.isArray(obj.records) && obj.records) ||
    [];
  return candidate.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object" && !Array.isArray(item)));
}

export async function fetchPendingFreightDispatchesFromApi(options: {
  fetchImpl?: typeof fetch;
  baseUrl?: string | null;
  apiToken?: string | null;
} = {}): Promise<FreightApiPollResult> {
  const cfg = getFtmFreightConfig();
  const baseUrl = (options.baseUrl !== undefined ? options.baseUrl : cfg.apiBaseUrl)?.replace(/\/+$/, "") || null;
  const apiToken = (options.apiToken !== undefined ? options.apiToken : cfg.apiToken) || null;
  const endpoint = baseUrl
    ? `${baseUrl}/api/integrations/dispatches?target=FLEET&status=PENDING`
    : "/api/integrations/dispatches?target=FLEET&status=PENDING";

  if (!baseUrl || !apiToken) {
    return {
      ok: false,
      endpoint,
      httpStatus: null,
      dispatches: [],
      error: "FTM_FREIGHT_API_BASE_URL or FTM_FREIGHT_API_TOKEN is not configured on FTM server.",
    };
  }

  const fetchImpl = options.fetchImpl || globalThis.fetch;
  try {
    const res = await fetchImpl(endpoint, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    const text = await res.text();
    if (!res.ok) {
      return {
        ok: false,
        endpoint,
        httpStatus: res.status,
        dispatches: [],
        error: `Freight API returned HTTP ${res.status}: ${text.slice(0, 300)}`,
      };
    }
    let parsed: unknown;
    try {
      parsed = text ? JSON.parse(text) : [];
    } catch {
      return {
        ok: false,
        endpoint,
        httpStatus: res.status,
        dispatches: [],
        error: "Freight API returned invalid JSON.",
      };
    }
    const rows = extractDispatchesFromApiResponse(parsed);
    return {
      ok: true,
      endpoint,
      httpStatus: res.status,
      dispatches: rows,
      error: null,
    };
  } catch (err) {
    const cause = err as Error & { cause?: { code?: string; message?: string } };
    const detail = cause?.cause?.code || cause?.cause?.message || (err instanceof Error ? err.message : String(err));
    return {
      ok: false,
      endpoint,
      httpStatus: null,
      dispatches: [],
      error: `Unable to reach Freight API (${detail}).`,
    };
  }
}

export async function checkFreightIntegrationHealth(
  freightClient?: SupabaseClient | null,
): Promise<FreightIntegrationHealth> {
  const cfg = getFtmFreightConfig();
  const checkedAt = new Date().toISOString();
  const client = freightClient !== undefined ? freightClient : createFtmFreightClient();
  if (!client) {
    return {
      status: cfg.apiConfigured ? "degraded" : "unconfigured",
      channel: cfg.apiConfigured ? "freight_http_api" : "unconfigured",
      checkedAt,
      latencyMs: null,
      pendingDispatches: null,
      error: cfg.apiConfigured
        ? "Shared Supabase credentials are not configured; using remote HTTP API only."
        : "Freight Supabase credentials are not configured on FTM server.",
    };
  }
  const started = Date.now();
  try {
    const { count, error } = await client
      .from("shipment_dispatches")
      .select("id", { count: "exact", head: true })
      .eq("dispatch_target", "FLEET")
      .in("dispatch_status", ["PENDING", "RETRY"]);
    const latencyMs = Date.now() - started;
    if (error) {
      return {
        status: "degraded",
        channel: "shared_supabase",
        checkedAt,
        latencyMs,
        pendingDispatches: null,
        error: error.message,
      };
    }
    return {
      status: "healthy",
      channel: "shared_supabase",
      checkedAt,
      latencyMs,
      pendingDispatches: typeof count === "number" ? count : 0,
      error: null,
    };
  } catch (err) {
    return {
      status: "degraded",
      channel: "shared_supabase",
      checkedAt,
      latencyMs: Date.now() - started,
      pendingDispatches: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function syncEligibleFreightShipments(
  ftmClient: SupabaseClient,
  options: {
    cooldownMs?: number;
    freightClient?: SupabaseClient | null;
    fetchImpl?: typeof fetch;
    apiBaseUrl?: string | null;
    apiToken?: string | null;
    preferHttpApi?: boolean;
    includeReadyShipmentsFallback?: boolean;
  } = {},
): Promise<FreightSyncRunResult> {
  const cooldownMs = options.cooldownMs ?? 0;
  if (cooldownMs > 0 && Date.now() - lastAutoSyncAt < cooldownMs) {
    return {
      skipped: true,
      transportUsed: "unconfigured",
      apiPoll: null,
      scannedDispatches: 0,
      scannedShipments: 0,
      ingested: 0,
      reconciled: 0,
      duplicates: 0,
      failed: 0,
      errors: [] as Array<{ shipmentId: string; error: string }>,
    };
  }
  if (activeSyncPromise) return activeSyncPromise;

  const run = async (): Promise<FreightSyncRunResult> => {
    const cfg = getFtmFreightConfig();
    const apiBaseUrl = options.apiBaseUrl !== undefined ? options.apiBaseUrl : cfg.apiBaseUrl;
    const apiToken = options.apiToken !== undefined ? options.apiToken : cfg.apiToken;
    const hasApiConfig = Boolean(apiBaseUrl && apiToken);
    const shouldTryHttpApi = Boolean(
      hasApiConfig && (options.preferHttpApi === true || cfg.preferHttpApi),
    );
    const freightClient = options.freightClient !== undefined ? options.freightClient : createFtmFreightClient();

    if (!shouldTryHttpApi && !freightClient) {
      return {
        skipped: true,
        transportUsed: "unconfigured",
        apiPoll: null,
        scannedDispatches: 0,
        scannedShipments: 0,
        ingested: 0,
        reconciled: 0,
        duplicates: 0,
        failed: 0,
        errors: [{ shipmentId: "config", error: "Freight Supabase credentials are not configured." }],
      };
    }

    lastAutoSyncAt = Date.now();
    const errors: Array<{ shipmentId: string; error: string }> = [];
    let ingested = 0;
    let reconciled = 0;
    let duplicates = 0;
    let failed = 0;
    let scannedDispatches = 0;
    let scannedShipments = 0;
    let apiPollSummary: FreightSyncRunResult["apiPoll"] = null;
    let usedApiSuccess = false;
    let usedSupabase = false;
    const handledShipmentIds = new Set<string>();

    // Optional Step A: Only poll Freight HTTP API when a remote HTTP API is explicitly preferred
    if (shouldTryHttpApi) {
      const apiPoll = await fetchPendingFreightDispatchesFromApi({
        fetchImpl: options.fetchImpl,
        baseUrl: apiBaseUrl,
        apiToken,
      });
      apiPollSummary = {
        endpoint: apiPoll.endpoint,
        ok: apiPoll.ok,
        httpStatus: apiPoll.httpStatus,
        error: apiPoll.error,
      };

      await recordSyncLog(ftmClient, {
        freight_link_id: null,
        freight_shipment_id: "FREIGHT_API_POLL",
        freight_dispatch_id: null,
        ftm_parcel_id: null,
        direction: "inbound",
        event_key: `poll:freight_http_api:${new Date().toISOString().slice(0, 16)}:${apiPoll.ok ? "ok" : "err"}`,
        event_type: "poll_dispatches",
        target_status: apiPoll.ok ? `${apiPoll.dispatches.length} pending` : "unreachable",
        endpoint_used: apiPoll.endpoint,
        status: apiPoll.ok ? "succeeded" : "pending_retry",
        attempts: 1,
        http_status: apiPoll.httpStatus,
        request_payload: { target: "FLEET", status: "PENDING" },
        response_payload: apiPoll.ok ? { count: apiPoll.dispatches.length } : null,
        error_message: apiPoll.error,
        occurred_at: new Date().toISOString(),
        next_retry_at: apiPoll.ok ? null : new Date(Date.now() + 60_000).toISOString(),
      });

      if (apiPoll.ok) {
        usedApiSuccess = true;
        const fleetPendingRows = apiPoll.dispatches.filter((row) => {
          const target = row.dispatch_target != null ? String(row.dispatch_target).trim().toUpperCase() : "FLEET";
          const status = row.dispatch_status != null ? String(row.dispatch_status).trim().toUpperCase() : "PENDING";
          return target === "FLEET" && (status === "PENDING" || status === "RETRY");
        });
        scannedDispatches += fleetPendingRows.length;

        for (const dispatch of fleetPendingRows) {
          const sid = String(dispatch.shipment_id || (dispatch.payload as Record<string, unknown> | undefined)?.shipment_id || "");
          if (sid) handledShipmentIds.add(sid);
          const rawInput =
            dispatch.shipment && typeof dispatch.shipment === "object" && !Array.isArray(dispatch.shipment)
              ? (dispatch.shipment as Record<string, unknown>)
              : {};
          const res = await ingestFreightShipment(ftmClient, rawInput, {
            dispatchRecord: dispatch,
            sourceChannel: "freight_http_api",
            freightClient,
          });
          if (!res.ok) {
            failed++;
            errors.push({ shipmentId: sid || String(dispatch.id || "dispatch"), error: res.error || "API dispatch ingest failed" });
          } else if (res.duplicate) {
            duplicates++;
          } else {
            ingested++;
          }
        }
      } else if (apiPoll.error) {
        errors.push({ shipmentId: "freight_http_api", error: apiPoll.error });
      }
    }

    // Primary Channel (for distributed deployment): Shared Freight Supabase project using minimal column allowlists
    const shouldQuerySupabase = Boolean(
      freightClient && (!shouldTryHttpApi || !usedApiSuccess || options.includeReadyShipmentsFallback),
    );
    if (shouldQuerySupabase && freightClient) {
      usedSupabase = true;
      const [{ data: dispatches, error: dispatchErr }, { data: hubRows }] = await Promise.all([
        freightClient
          .from("shipment_dispatches")
          .select(FREIGHT_DISPATCH_SELECT)
          .eq("dispatch_target", "FLEET")
          .in("dispatch_status", ["PENDING", "RETRY"])
          .order("created_at", { ascending: true })
          .limit(100),
        freightClient.from("hubs").select(FREIGHT_HUB_SELECT),
      ]);

      if (dispatchErr) errors.push({ shipmentId: "shipment_dispatches", error: dispatchErr.message });

      const pendingSbDispatches = ((dispatches || []) as unknown as Array<Record<string, unknown>>).filter((d) => {
        const sid = String(d.shipment_id || "");
        return !sid || !handledShipmentIds.has(sid);
      });

      const shouldIncludeShipments = Boolean(
        options.includeReadyShipmentsFallback !== false,
      );
      let shipmentRows: Array<Record<string, unknown>> = [];
      if (shouldIncludeShipments) {
        const { data: sRows, error: shipErr } = await freightClient
          .from("shipments")
          .select(FREIGHT_SHIPMENT_SELECT)
          .is("archived_at", null)
          .order("created_at", { ascending: false })
          .limit(150);
        if (shipErr) errors.push({ shipmentId: "shipments", error: shipErr.message });
        shipmentRows = (sRows as unknown as Array<Record<string, unknown>>) || [];
      }

      const hubsById = new Map<string, Record<string, unknown>>();
      for (const h of ((hubRows || []) as unknown as Array<Record<string, unknown>>)) {
        if (h?.id) hubsById.set(String(h.id), h);
      }

      const shipmentsById = new Map<string, Record<string, unknown>>();
      for (const s of shipmentRows) {
        if (s?.id) shipmentsById.set(String(s.id), s);
      }

      const missingDispatchShipmentIds = pendingSbDispatches
        .map((d) => String(d.shipment_id || ""))
        .filter((id) => id && !shipmentsById.has(id));
      if (missingDispatchShipmentIds.length) {
        const { data: extraShipments } = await freightClient
          .from("shipments")
          .select(FREIGHT_SHIPMENT_SELECT)
          .in("id", missingDispatchShipmentIds);
        for (const s of ((extraShipments || []) as unknown as Array<Record<string, unknown>>)) {
          if (s?.id) shipmentsById.set(String(s.id), s);
        }
      }

      const allCandidateShipmentIds = Array.from(shipmentsById.keys());
      const destinationsByShipmentId = new Map<string, Record<string, unknown>>();
      if (allCandidateShipmentIds.length) {
        const { data: destRows } = await freightClient
          .from("shipment_destinations")
          .select(FREIGHT_DESTINATION_SELECT)
          .in("shipment_id", allCandidateShipmentIds.slice(0, 150));
        for (const d of ((destRows || []) as unknown as Array<Record<string, unknown>>)) {
          if (d?.shipment_id) destinationsByShipmentId.set(String(d.shipment_id), d);
        }
      }

      scannedDispatches += pendingSbDispatches.length;
      for (const dispatch of pendingSbDispatches) {
        const sid = String(dispatch.shipment_id || "");
        const baseShipment = sid ? shipmentsById.get(sid) || {} : {};
        if (sid) handledShipmentIds.add(sid);
        const hub = baseShipment.current_hub_id ? hubsById.get(String(baseShipment.current_hub_id)) || null : null;
        const dest = sid ? destinationsByShipmentId.get(sid) || null : null;
        const res = await ingestFreightShipment(ftmClient, baseShipment, {
          dispatchRecord: dispatch,
          destinationRecord: dest,
          hubRecord: hub,
          sourceChannel: "freight_dispatch_table",
          freightClient,
        });
        if (!res.ok) {
          failed++;
          errors.push({ shipmentId: sid || String(dispatch.id), error: res.error || "Dispatch ingest failed" });
        } else if (res.duplicate) {
          duplicates++;
        } else {
          ingested++;
        }
      }

      if (shouldIncludeShipments) {
        const eligibleShipments = shipmentRows.filter(
          (s) => s?.id && !handledShipmentIds.has(String(s.id)) && isEligibleFreightShipmentRow(s),
        );
        scannedShipments += eligibleShipments.length;
        for (const shipment of eligibleShipments) {
          const sid = String(shipment.id);
          const hub = shipment.current_hub_id ? hubsById.get(String(shipment.current_hub_id)) || null : null;
          const dest = destinationsByShipmentId.get(sid) || null;
          const res = await ingestFreightShipment(ftmClient, shipment, {
            destinationRecord: dest,
            hubRecord: hub,
            sourceChannel: "freight_shipment_poll",
            freightClient,
          });
          if (!res.ok) {
            failed++;
            errors.push({ shipmentId: sid, error: res.error || "Shipment ingest failed" });
          } else if (res.duplicate) {
            duplicates++;
          } else {
            ingested++;
          }
        }
      }

      // Best-effort reconciliation: if a previously synced FRT-* parcel became archived or terminal in Freight,
      // move idle/unassigned FTM parcels out of Active so Active reflects only active Freight shipments.
      try {
        const parcelDb = createFtmOwnedParcelClient() || ftmClient;
        const baseParcelQuery = parcelDb
          .from("parcels")
          .select("id,status,trip_id") as unknown as {
          ilike?: (col: string, pat: string) => Promise<{ data: Array<Record<string, unknown>> | null; error: { message?: string } | null }>;
          then?: Promise<{ data: Array<Record<string, unknown>> | null; error: { message?: string } | null }>["then"];
        };
        const parcelRes =
          typeof baseParcelQuery.ilike === "function"
            ? await baseParcelQuery.ilike("id", `${FREIGHT_PARCEL_ID_PREFIX}%`)
            : await (baseParcelQuery as unknown as Promise<{ data: Array<Record<string, unknown>> | null; error: { message?: string } | null }>);
        const activeFtmFreightParcels = ((parcelRes?.data || []) as Array<Record<string, unknown>>).filter((p) => {
          const id = String(p?.id || "");
          const st = cleanText(p?.status, 40).toLowerCase();
          return id.startsWith(FREIGHT_PARCEL_ID_PREFIX) && !["delivered", "cancelled", "returned"].includes(st);
        });
        const freightIdsToCheck = Array.from(
          new Set(activeFtmFreightParcels.map((p) => String(p.id).slice(FREIGHT_PARCEL_ID_PREFIX.length)).filter(Boolean)),
        );
        if (freightIdsToCheck.length > 0) {
          const { data: freightStateRows, error: stateErr } = await freightClient
            .from("shipments")
            .select("id,status,archived_at")
            .in("id", freightIdsToCheck.slice(0, 200));
          if (!stateErr && Array.isArray(freightStateRows) && freightStateRows.length > 0) {
            const freightById = new Map<string, Record<string, unknown>>();
            for (const row of freightStateRows as unknown as Array<Record<string, unknown>>) {
              if (row?.id) freightById.set(String(row.id), row);
            }
            const nowIso = new Date().toISOString();
            for (const parcel of activeFtmFreightParcels) {
              const fid = String(parcel.id).slice(FREIGHT_PARCEL_ID_PREFIX.length);
              const fRow = freightById.get(fid);
              if (!fRow) continue;
              const isArchived = fRow.archived_at != null && String(fRow.archived_at).trim() !== "";
              const fStatus = cleanText(fRow.status, 80).toLowerCase();
              const isTerminal = isArchived || TERMINAL_FREIGHT_STATUSES.has(fStatus);
              if (!isTerminal) continue;

              const currentFtmStatus = cleanText(parcel.status, 40).toLowerCase();
              const hasActiveTrip = parcel.trip_id != null && String(parcel.trip_id).trim() !== "";
              if (currentFtmStatus === "in_transit" || hasActiveTrip) continue;

              let targetStatus: "delivered" | "returned" | "cancelled" = "cancelled";
              if (fStatus === "delivered" || fStatus === "completed") targetStatus = "delivered";
              else if (fStatus === "returned") targetStatus = "returned";

              const { error: updErr } = await parcelDb
                .from("parcels")
                .update({ status: targetStatus, updated_at: nowIso })
                .eq("id", String(parcel.id));
              if (!updErr) {
                reconciled++;
              }
            }
          }
        }
      } catch {
        // Non-blocking for minimal mock clients or transient lookup errors
      }
    }

    const transportUsed: FreightSyncTransportMode = usedApiSuccess
      ? usedSupabase
        ? "freight_http_api+supabase_fallback"
        : "freight_http_api"
      : usedSupabase
        ? "freight_supabase"
        : "unconfigured";

    return {
      skipped: false,
      transportUsed,
      apiPoll: apiPollSummary,
      scannedDispatches,
      scannedShipments,
      ingested,
      reconciled,
      duplicates,
      failed,
      errors,
    };
  };

  activeSyncPromise = run().finally(() => {
    activeSyncPromise = null;
  });
  return activeSyncPromise;
}

async function readFreightLinksForParcelIds(
  ftmClient: SupabaseClient,
  parcelIds: string[],
): Promise<FreightShipmentRecord[]> {
  const uniqueIds = Array.from(new Set(parcelIds.map((id) => String(id).trim()).filter(Boolean)));
  if (!uniqueIds.length) return [];

  const { data, error } = await ftmClient
    .from("ftm_freight_shipments")
    .select("*")
    .in("ftm_parcel_id", uniqueIds);

  if (!error && Array.isArray(data) && data.length) {
    return data as FreightShipmentRecord[];
  }

  if (error && !isMissingIntegrationTable(error)) {
    console.warn("[freight-integration] Link lookup error:", error.message);
  }

  const runtime = readRuntimeState();
  const idSet = new Set(uniqueIds);
  const fromRuntime = runtime.shipments.filter((s) => idSet.has(s.ftm_parcel_id));
  if (fromRuntime.length) return fromRuntime;

  // Fallback synthesis if parcel IDs carry FRT- prefix even before runtime cache populated
  const freightIds = uniqueIds.filter((id) => id.startsWith(FREIGHT_PARCEL_ID_PREFIX));
  if (!freightIds.length) return [];
  const parcelDb = createFtmOwnedParcelClient() || ftmClient;
  const { data: parcelRows } = await parcelDb
    .from("parcels")
    .select("id,tracking_number,sender_name,sender_phone,recipient_name,recipient_phone,current_parcels_location,destination,weight_kg,parcel_type,priority,status")
    .in("id", freightIds);

  return (parcelRows || []).map((row) => ({
    id: crypto.randomUUID(),
    freight_dispatch_id: null,
    freight_shipment_id: String(row.id).slice(FREIGHT_PARCEL_ID_PREFIX.length),
    target_code: null,
    freight_external_reference: null,
    dispatch_sent_at: null,
    freight_reference: row.tracking_number ? String(row.tracking_number) : null,
    tracking_number: String(row.tracking_number || row.id),
    ftm_parcel_id: String(row.id),
    source_channel: "ftm_parcel_id_fallback",
    freight_status: "Handed Over",
    ftm_status: String(row.status || "picked_up"),
    sender_name: row.sender_name ? String(row.sender_name) : null,
    sender_phone: row.sender_phone ? String(row.sender_phone) : null,
    recipient_name: row.recipient_name ? String(row.recipient_name) : null,
    recipient_phone: row.recipient_phone ? String(row.recipient_phone) : null,
    pickup_address: row.current_parcels_location ? String(row.current_parcels_location) : null,
    delivery_address: String(row.destination || ""),
    parcel_description: row.parcel_type ? String(row.parcel_type) : null,
    package_count: 1,
    weight_kg: Number(row.weight_kg || 0),
    dimensions: null,
    delivery_priority: normalizeFreightPriority(row.priority),
    special_instructions: null,
    requested_delivery_date: null,
    ack_status: "not_applicable",
    ack_at: null,
    ack_error: null,
    last_outbound_status: null,
    last_outbound_synced_at: null,
    last_outbound_error: null,
    outbound_retry_count: 0,
    raw_payload: {},
    received_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }));
}

async function dispatchStatusUpdateToFreight(
  freightClient: SupabaseClient | null,
  link: FreightShipmentRecord,
  mapping: FreightStatusMapping,
  event: FreightOutboundEventInput,
  eventKey: string,
  fetchImpl: typeof fetch,
): Promise<{
  ok: boolean;
  endpointUsed: string;
  httpStatus: number | null;
  requestPayload: Record<string, unknown>;
  responsePayload: Record<string, unknown> | null;
  errorMessage: string | null;
}> {
  if (!freightClient) {
    return {
      ok: false,
      endpointUsed: "/rpc/receive_external_tracking_update",
      httpStatus: null,
      requestPayload: {},
      responsePayload: null,
      errorMessage: "Freight Supabase credentials are not configured on FTM server.",
    };
  }

  const occurredAt = event.occurredAt || new Date().toISOString();
  const baseRemarks = cleanText(event.remarks, 400) || `FTM updated parcel status to ${mapping.freightStatus}`;
  const podNote = event.proofOfDeliveryUrl ? ` [POD: ${event.proofOfDeliveryUrl}]` : "";
  const fullMessage = `${baseRemarks}${podNote}`.slice(0, 500);
  const location =
    cleanOptionalText(event.location, 200) ||
    (mapping.ftmEvent === "picked_up" ? link.pickup_address : link.delivery_address) ||
    "Airship Express Fleet";

  const extRpcPayload: Record<string, unknown> = {
    p_source_system: "FTM",
    p_external_tracking_number: link.tracking_number,
    p_status: mapping.freightStatus,
    p_external_event_id: eventKey,
    p_location: location,
    p_message: fullMessage,
    p_occurred_at: occurredAt,
    p_raw_payload: {
      freight_shipment_id: link.freight_shipment_id,
      freight_dispatch_id: link.freight_dispatch_id,
      ftm_parcel_id: link.ftm_parcel_id,
      trip_id: event.tripId || null,
      booking_id: event.bookingId || null,
      route_plan_id: event.routePlanId || null,
      proof_of_delivery_url: event.proofOfDeliveryUrl || null,
      remarks: baseRemarks,
      occurred_at: occurredAt,
    },
  };

  const errors: string[] = [];
  let succeededEndpoint = "";
  let lastHttpStatus: number | null = null;
  const responseSummary: Record<string, unknown> = {};

  // 1. Primary Freight external tracking RPC
  const extRes = await freightClient.rpc("receive_external_tracking_update", extRpcPayload);
  if (extRes.error) {
    errors.push(`receive_external_tracking_update: ${extRes.error.message}`);
  } else {
    succeededEndpoint = "/rpc/receive_external_tracking_update";
    lastHttpStatus = 200;
    responseSummary.receive_external_tracking_update = extRes.data ?? { ok: true };
  }

  // 2. Direct Freight shipment tracking update RPC (updates shipments.status + tracking_logs) when shipment ID is UUID
  if (UUID_RE.test(link.freight_shipment_id)) {
    const postPayload = {
      p_shipment_id: link.freight_shipment_id,
      p_status: mapping.freightStatus,
      p_message: fullMessage,
      p_location: location,
      p_lat: typeof event.lat === "number" && Number.isFinite(event.lat) ? event.lat : null,
      p_lng: typeof event.lng === "number" && Number.isFinite(event.lng) ? event.lng : null,
      p_progress: mapping.progress,
    };
    const postRes = await freightClient.rpc("post_tracking_update", postPayload);
    if (postRes.error) {
      errors.push(`post_tracking_update: ${postRes.error.message}`);
    } else {
      succeededEndpoint = succeededEndpoint
        ? `${succeededEndpoint} + /rpc/post_tracking_update`
        : "/rpc/post_tracking_update";
      lastHttpStatus = 200;
      responseSummary.post_tracking_update = postRes.data ?? { ok: true };
    }
  }

  // 3. Optional Freight HTTP webhook endpoint if configured in server env
  const { statusWebhookUrl, webhookSecret } = getFtmFreightConfig();
  if (statusWebhookUrl) {
    try {
      const hookBody = JSON.stringify({
        event_key: eventKey,
        freight_shipment_id: link.freight_shipment_id,
        freight_dispatch_id: link.freight_dispatch_id,
        tracking_number: link.tracking_number,
        ftm_parcel_id: link.ftm_parcel_id,
        status: mapping.freightStatus,
        occurred_at: occurredAt,
        location,
        remarks: baseRemarks,
        proof_of_delivery_url: event.proofOfDeliveryUrl || null,
      });
      const sig = webhookSecret
        ? crypto.createHmac("sha256", webhookSecret).update(hookBody, "utf8").digest("hex")
        : "";
      const hookRes = await fetchImpl(statusWebhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(webhookSecret ? { "x-freight-secret": webhookSecret, "x-webhook-signature": `sha256=${sig}` } : {}),
        },
        body: hookBody,
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      responseSummary.webhook_status = hookRes.status;
      if (hookRes.ok) {
        succeededEndpoint = succeededEndpoint ? `${succeededEndpoint} + webhook` : statusWebhookUrl;
        lastHttpStatus = hookRes.status;
      } else {
        errors.push(`webhook(${hookRes.status}): ${await hookRes.text()}`);
      }
    } catch (err) {
      errors.push(`webhook: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const ok = Boolean(succeededEndpoint);
  return {
    ok,
    endpointUsed: succeededEndpoint || "/rpc/receive_external_tracking_update",
    httpStatus: lastHttpStatus ?? (ok ? 200 : 502),
    requestPayload: extRpcPayload,
    responsePayload: Object.keys(responseSummary).length ? responseSummary : null,
    errorMessage: ok ? (errors.length ? `Partial warning: ${errors.join("; ")}` : null) : errors.join("; "),
  };
}

export async function syncFreightStatusForParcels(
  ftmClient: SupabaseClient,
  parcelIds: string[],
  event: FreightOutboundEventInput,
  options: {
    freightClient?: SupabaseClient | null;
    fetchImpl?: typeof fetch;
    forceEventKey?: string;
  } = {},
): Promise<{
  matched: number;
  synced: number;
  failed: number;
  skippedDuplicate: number;
  errors: Array<{ parcelId: string; error: string }>;
}> {
  const mapping = mapFtmEventToFreightStatus(event.eventType);
  if (!mapping) {
    return { matched: 0, synced: 0, failed: 0, skippedDuplicate: 0, errors: [] };
  }

  const links = await readFreightLinksForParcelIds(ftmClient, parcelIds);
  if (!links.length) {
    return { matched: 0, synced: 0, failed: 0, skippedDuplicate: 0, errors: [] };
  }

  const freightClient = options.freightClient !== undefined ? options.freightClient : createFtmFreightClient();
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const occurredAt = event.occurredAt || new Date().toISOString();
  let synced = 0;
  let failed = 0;
  let skippedDuplicate = 0;
  const errors: Array<{ parcelId: string; error: string }> = [];

  for (const link of links) {
    const scopeKey = event.tripId || event.bookingId || event.routePlanId || occurredAt.slice(0, 16);
    const eventKey =
      options.forceEventKey || `outbound:${link.ftm_parcel_id}:${mapping.ftmEvent}:${scopeKey}`;

    const { record: existingOrNewLog, duplicate } = await recordSyncLog(ftmClient, {
      freight_link_id: UUID_RE.test(link.id) ? link.id : null,
      freight_shipment_id: link.freight_shipment_id,
      freight_dispatch_id: link.freight_dispatch_id,
      ftm_parcel_id: link.ftm_parcel_id,
      direction: "outbound",
      event_key: eventKey,
      event_type: mapping.ftmEvent,
      target_status: mapping.freightStatus,
      endpoint_used: "/rpc/receive_external_tracking_update",
      status: "pending",
      attempts: 0,
      http_status: null,
      request_payload: {},
      response_payload: null,
      error_message: null,
      occurred_at: occurredAt,
      next_retry_at: null,
    });

    if (duplicate) {
      skippedDuplicate++;
      continue;
    }

    const attempts = (existingOrNewLog?.attempts || 0) + 1;
    const delivery = await dispatchStatusUpdateToFreight(
      freightClient,
      link,
      mapping,
      { ...event, occurredAt },
      eventKey,
      fetchImpl,
    );

    await recordSyncLog(ftmClient, {
      id: existingOrNewLog?.id,
      freight_link_id: UUID_RE.test(link.id) ? link.id : null,
      freight_shipment_id: link.freight_shipment_id,
      freight_dispatch_id: link.freight_dispatch_id,
      ftm_parcel_id: link.ftm_parcel_id,
      direction: "outbound",
      event_key: eventKey,
      event_type: mapping.ftmEvent,
      target_status: mapping.freightStatus,
      endpoint_used: delivery.endpointUsed,
      status: delivery.ok ? "succeeded" : "pending_retry",
      attempts,
      http_status: delivery.httpStatus,
      request_payload: delivery.requestPayload,
      response_payload: delivery.responsePayload,
      error_message: delivery.errorMessage,
      occurred_at: occurredAt,
      next_retry_at: delivery.ok ? null : new Date(Date.now() + Math.min(3_600_000, attempts * 60_000)).toISOString(),
    });

    await upsertFreightShipmentLink(ftmClient, {
      ...link,
      freight_status: delivery.ok ? mapping.freightStatus : link.freight_status,
      ftm_status: mapping.ftmParcelStatus,
      last_outbound_status: mapping.freightStatus,
      last_outbound_synced_at: delivery.ok ? new Date().toISOString() : link.last_outbound_synced_at,
      last_outbound_error: delivery.ok ? null : delivery.errorMessage,
      outbound_retry_count: delivery.ok ? link.outbound_retry_count : link.outbound_retry_count + 1,
    });

    if (delivery.ok) {
      synced++;
    } else {
      failed++;
      errors.push({
        parcelId: link.ftm_parcel_id,
        error: delivery.errorMessage || "Freight status sync failed",
      });
    }
  }

  return {
    matched: links.length,
    synced,
    failed,
    skippedDuplicate,
    errors,
  };
}

export async function syncFreightStatusFromTrip(
  ftmClient: SupabaseClient,
  ref: { bookingId?: string | null; tripId?: string | null; routePlanId?: string | null; parcelIds?: string[] },
  event: FreightOutboundEventInput,
  options: { freightClient?: SupabaseClient | null; fetchImpl?: typeof fetch } = {},
) {
  try {
    const targetIds = new Set<string>((ref.parcelIds || []).map((v) => String(v).trim()).filter(Boolean));
    const parcelDb = createFtmOwnedParcelClient() || ftmClient;

    if (ref.bookingId) {
      const { data: booking } = await ftmClient
        .from("bookings")
        .select("parcel_ids,cargo_description,route_plan_id")
        .eq("id", ref.bookingId)
        .maybeSingle();
      if (Array.isArray(booking?.parcel_ids)) {
        booking.parcel_ids.forEach((id: unknown) => id && targetIds.add(String(id)));
      }
      const cargoMatch = String(booking?.cargo_description || "").match(/parcel_ids=([^;\s]+)/i)?.[1];
      if (cargoMatch) {
        cargoMatch.split(",").map((v) => v.trim()).filter(Boolean).forEach((id) => targetIds.add(id));
      }
      if (!ref.routePlanId && booking?.route_plan_id) {
        ref.routePlanId = String(booking.route_plan_id);
      }
      const { data: bookingParcels } = await parcelDb
        .from("parcels")
        .select("id")
        .eq("booking_id", ref.bookingId);
      (bookingParcels || []).forEach((p) => p?.id && targetIds.add(String(p.id)));
    }

    if (ref.tripId) {
      const { data: tripParcels } = await parcelDb.from("parcels").select("id").eq("trip_id", ref.tripId);
      (tripParcels || []).forEach((p) => p?.id && targetIds.add(String(p.id)));
    }

    if (ref.routePlanId) {
      const { data: routeParcels } = await parcelDb
        .from("parcels")
        .select("id")
        .eq("route_plan_id", ref.routePlanId);
      (routeParcels || []).forEach((p) => p?.id && targetIds.add(String(p.id)));

      const { data: plan } = await ftmClient
        .from("route_plans")
        .select("route_details")
        .eq("id", ref.routePlanId)
        .maybeSingle();
      const details = plan?.route_details && typeof plan.route_details === "object"
        ? (plan.route_details as Record<string, unknown>)
        : {};
      const planParcelIds = details.included_parcel_ids ?? details.parcel_ids;
      if (Array.isArray(planParcelIds)) {
        planParcelIds.forEach((id) => id && targetIds.add(String(id)));
      }
    }

    if (!targetIds.size) {
      return { matched: 0, synced: 0, failed: 0, skippedDuplicate: 0, errors: [] };
    }

    return syncFreightStatusForParcels(ftmClient, Array.from(targetIds), {
      ...event,
      tripId: event.tripId ?? ref.tripId ?? null,
      bookingId: event.bookingId ?? ref.bookingId ?? null,
      routePlanId: event.routePlanId ?? ref.routePlanId ?? null,
    }, options);
  } catch (error) {
    console.warn("[freight-integration] Non-blocking trip status sync warning:", error);
    return { matched: 0, synced: 0, failed: 0, skippedDuplicate: 0, errors: [] };
  }
}

export async function getFreightIntegrationSnapshot(
  ftmClient: SupabaseClient,
  options: { probeHealth?: boolean; freightClient?: SupabaseClient | null } = {},
): Promise<{
  configured: boolean;
  primaryChannel: "freight_http_api" | "freight_supabase" | "unconfigured";
  apiConfigured: boolean;
  supabaseConfigured: boolean;
  apiBaseUrl: string | null;
  primaryEndpoint: string | null;
  migrationPending: boolean;
  freightUrl: string | null;
  webhookConfigured: boolean;
  health: FreightIntegrationHealth | null;
  verifiedCapabilities: string[];
  documentedLimitations: string[];
  summary: {
    totalShipments: number;
    acknowledged: number;
    ackFailed: number;
    outboundSynced: number;
    pendingRetry: number;
  };
  shipments: FreightShipmentRecord[];
  logs: FreightSyncLogRecord[];
}> {
  const cfg = getFtmFreightConfig();
  let migrationPending = false;
  let shipments: FreightShipmentRecord[] = [];
  let logs: FreightSyncLogRecord[] = [];

  const [shipRes, logRes, health] = await Promise.all([
    ftmClient
      .from("ftm_freight_shipments")
      .select("*")
      .order("updated_at", { ascending: false })
      .limit(200),
    ftmClient
      .from("ftm_freight_sync_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100),
    options.probeHealth ? checkFreightIntegrationHealth(options.freightClient) : Promise.resolve(null),
  ]);

  if (shipRes.error && isMissingIntegrationTable(shipRes.error)) {
    migrationPending = true;
    const runtime = readRuntimeState();
    shipments = runtime.shipments;
    logs = runtime.logs;
  } else {
    shipments = (shipRes.data as FreightShipmentRecord[]) || [];
    if (logRes.error && isMissingIntegrationTable(logRes.error)) {
      migrationPending = true;
      logs = readRuntimeState().logs;
    } else {
      logs = (logRes.data as FreightSyncLogRecord[]) || [];
    }
  }

  // Exclude obsolete localhost HTTP API poll errors from actionable pending retries
  const visibleLogs = logs.filter(
    (l) => !(l.freight_shipment_id === "FREIGHT_API_POLL" && /localhost:3001|127\.0\.0\.1:3001/i.test(String(l.endpoint_used || ""))),
  );

  return {
    configured: cfg.configured,
    primaryChannel: cfg.primaryChannel,
    apiConfigured: cfg.apiConfigured,
    supabaseConfigured: cfg.supabaseConfigured,
    apiBaseUrl: cfg.apiBaseUrl,
    primaryEndpoint: cfg.primaryChannel === "freight_http_api" && cfg.apiBaseUrl
      ? `${cfg.apiBaseUrl}/api/integrations/dispatches?target=FLEET&status=PENDING`
      : cfg.url
        ? `${cfg.url}/rest/v1/shipment_dispatches?dispatch_target=eq.FLEET&dispatch_status=eq.PENDING`
        : null,
    migrationPending,
    freightUrl: cfg.url,
    webhookConfigured: Boolean(cfg.webhookSecret),
    health,
    verifiedCapabilities: [
      "public.shipment_dispatches (GET/PATCH minimal columns)",
      "public.shipments (GET minimal columns)",
      "rpc/receive_external_tracking_update",
      "rpc/post_tracking_update",
    ],
    documentedLimitations: [
      "Freight HTTP API runs locally on another developer's machine (localhost:3001); shared Freight Supabase is used as the primary communication channel.",
      "Optional remote Freight HTTP API can be enabled later by setting a remote HTTPS FTM_FREIGHT_API_BASE_URL and FTM_FREIGHT_PREFER_HTTP_API=true.",
    ],
    summary: {
      totalShipments: shipments.length,
      acknowledged: shipments.filter((s) => s.ack_status === "acknowledged").length,
      ackFailed: shipments.filter((s) => s.ack_status === "failed").length,
      outboundSynced: visibleLogs.filter((l) => l.direction === "outbound" && l.status === "succeeded").length,
      pendingRetry: visibleLogs.filter((l) => l.status === "pending_retry" || l.status === "failed").length,
    },
    shipments,
    logs: visibleLogs,
  };
}

export async function retryFailedFreightSyncs(
  ftmClient: SupabaseClient,
  options: {
    logId?: string;
    freightShipmentId?: string;
    freightClient?: SupabaseClient | null;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<{
  retried: number;
  succeeded: number;
  failed: number;
  errors: Array<{ id: string; error: string }>;
}> {
  const snapshot = await getFreightIntegrationSnapshot(ftmClient);
  const freightClient = options.freightClient !== undefined ? options.freightClient : createFtmFreightClient();
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  const targetLogs = snapshot.logs.filter((log) => {
    if (log.status !== "pending_retry" && log.status !== "failed") return false;
    if (options.logId && log.id !== options.logId) return false;
    if (options.freightShipmentId && log.freight_shipment_id !== options.freightShipmentId) return false;
    return true;
  });

  const linksByParcelOrShipment = new Map<string, FreightShipmentRecord>();
  for (const s of snapshot.shipments) {
    linksByParcelOrShipment.set(s.ftm_parcel_id, s);
    linksByParcelOrShipment.set(s.freight_shipment_id, s);
  }

  let retried = 0;
  let succeeded = 0;
  let failed = 0;
  const errors: Array<{ id: string; error: string }> = [];

  for (const log of targetLogs) {
    retried++;
    const link =
      (log.ftm_parcel_id ? linksByParcelOrShipment.get(log.ftm_parcel_id) : undefined) ||
      linksByParcelOrShipment.get(log.freight_shipment_id);

    if (log.direction === "inbound") {
      if (!link || !link.freight_dispatch_id) {
        failed++;
        errors.push({ id: log.id, error: "Original Freight dispatch reference is missing for retry." });
        continue;
      }
      const ack = await acknowledgeFreightDispatch(
        freightClient,
        link.freight_dispatch_id,
        link.ftm_parcel_id,
        null,
      );
      const nextOk = ack.status === "acknowledged";
      await recordSyncLog(ftmClient, {
        ...log,
        status: nextOk ? "succeeded" : "pending_retry",
        attempts: log.attempts + 1,
        http_status: nextOk ? 200 : 502,
        error_message: ack.error,
        next_retry_at: nextOk ? null : new Date(Date.now() + 60_000).toISOString(),
      });
      await upsertFreightShipmentLink(ftmClient, {
        ...link,
        ack_status: ack.status,
        ack_at: ack.at,
        ack_error: ack.error,
      });
      if (nextOk) succeeded++;
      else {
        failed++;
        errors.push({ id: log.id, error: ack.error || "Dispatch acknowledgment retry failed" });
      }
      continue;
    }

    const mapping = mapFtmEventToFreightStatus(log.event_type);
    if (!mapping || !link) {
      failed++;
      errors.push({ id: log.id, error: "Unable to resolve parcel link or status mapping for retry." });
      continue;
    }

    const rawReq = (log.request_payload?.p_raw_payload || {}) as Record<string, unknown>;
    const delivery = await dispatchStatusUpdateToFreight(
      freightClient,
      link,
      mapping,
      {
        eventType: mapping.ftmEvent,
        occurredAt: log.occurred_at,
        location: cleanOptionalText(log.request_payload?.p_location, 200),
        remarks: cleanOptionalText(rawReq.remarks, 400),
        proofOfDeliveryUrl: cleanOptionalText(rawReq.proof_of_delivery_url, 500),
        tripId: cleanOptionalText(rawReq.trip_id, 120),
        bookingId: cleanOptionalText(rawReq.booking_id, 120),
        routePlanId: cleanOptionalText(rawReq.route_plan_id, 120),
      },
      log.event_key,
      fetchImpl,
    );

    const attempts = log.attempts + 1;
    await recordSyncLog(ftmClient, {
      ...log,
      endpoint_used: delivery.endpointUsed,
      status: delivery.ok ? "succeeded" : "pending_retry",
      attempts,
      http_status: delivery.httpStatus,
      request_payload: delivery.requestPayload,
      response_payload: delivery.responsePayload,
      error_message: delivery.errorMessage,
      next_retry_at: delivery.ok ? null : new Date(Date.now() + Math.min(3_600_000, attempts * 60_000)).toISOString(),
    });
    await upsertFreightShipmentLink(ftmClient, {
      ...link,
      freight_status: delivery.ok ? mapping.freightStatus : link.freight_status,
      last_outbound_status: mapping.freightStatus,
      last_outbound_synced_at: delivery.ok ? new Date().toISOString() : link.last_outbound_synced_at,
      last_outbound_error: delivery.ok ? null : delivery.errorMessage,
      outbound_retry_count: delivery.ok ? link.outbound_retry_count : link.outbound_retry_count + 1,
    });

    if (delivery.ok) succeeded++;
    else {
      failed++;
      errors.push({ id: log.id, error: delivery.errorMessage || "Outbound retry failed" });
    }
  }

  return { retried, succeeded, failed, errors };
}
