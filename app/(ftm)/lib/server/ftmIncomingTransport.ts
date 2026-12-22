import "server-only";
import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FtmRequestContext } from "./ftmRequestAuth";
import { createFtmSupplyChainClient } from "./ftmSupabase";
import { getAirshipCouriers } from "./ftmCourier";
import { validateBookingAssignment } from "./ftmBookings";
import { notifyDriverTripAssigned, updateTripStatus } from "./ftmTrips";
import { listBranches } from "./ftmBranchLocations";
import { formatBranchLocationAddress } from "../branchLocations";
import { isMetroManilaLocation } from "../metroManilaGeo";
import {
  fetchApprovedSupplyChainRequests,
  fetchSupplyChainItemsCatalog,
  fetchSupplyChainWarehouseLocations,
  pushSupplyChainItemStatusUpdates,
} from "./supplyChainApiClient";
import type {
  DeliveryDestinationStop,
  DeliveryRequestType,
  DepartmentPortalUser,
  IncomingTransportAttachment,
  IncomingTransportItem,
  IncomingTransportRequest,
  IncomingTransportStatus,
  RegisteredLocationOption,
  ScReferenceRequisitionItem,
  ScWarehouseZoneRef,
  TransportAttachmentCategory,
  TransportItemSyncLogEntry,
  TransportRequestEventEntry,
  TransportRequestPriority,
} from "../incomingTransportTypes";

export const TRANSPORT_ATTACHMENT_BUCKET = "transportation-request-attachments";
const ENVELOPE_BOOKING_TYPE = "Supply Chain Transport";
const DEPARTMENT_PORTAL_BOOKING_TYPE = "Department Delivery Request";
const INCOMING_BOOKING_TYPES = [ENVELOPE_BOOKING_TYPE, DEPARTMENT_PORTAL_BOOKING_TYPE];
const REQUEST_TYPE_SET = new Set<DeliveryRequestType>([
  "company_supplies",
  "interdepartmental_transfer",
  "warehouse_to_branch",
  "business_parcel",
]);
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const ALLOWED_ATTACHMENT_MIME = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);
const ATTACHMENT_CATEGORIES = new Set<TransportAttachmentCategory>([
  "delivery_documents",
  "packing_list",
  "supporting_documents",
  "additional_photos",
]);
const PRIORITY_SET = new Set<TransportRequestPriority>(["Low", "Normal", "High", "Urgent"]);

export interface IncomingTransportError extends Error {
  statusCode: number;
  details?: Record<string, unknown>;
}

function makeError(message: string, statusCode: number, details?: Record<string, unknown>): IncomingTransportError {
  const err = new Error(message) as IncomingTransportError;
  err.statusCode = statusCode;
  err.details = details;
  return err;
}

function cleanStr(value: unknown, maxLen = 1000): string {
  return String(value ?? "").trim().slice(0, maxLen);
}

function toNum(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toNullablePositiveNum(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function verifyScIntegrationSecret(request: Request): { ok: true } | { ok: false; status: number; message: string } {
  const expectedSecret = (process.env.SC_FTM_INTEGRATION_SECRET || "").trim();
  const expectedFleetKey = (process.env.SC_FLEET_API_KEY || "").trim();
  const expectedList = [expectedSecret, expectedFleetKey].filter(Boolean);

  if (expectedList.length === 0) {
    return {
      ok: false,
      status: 503,
      message: "SC_FTM_INTEGRATION_SECRET (or SC_FLEET_API_KEY) is not configured on the FTM server.",
    };
  }

  const secretHeader = (request.headers.get("x-airship-integration-secret") || "").trim();
  const apiKeyHeader = (request.headers.get("x-api-key") || "").trim();
  const authHeader = (request.headers.get("authorization") || "").trim();
  const bearerHeader = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const provided = secretHeader || apiKeyHeader || bearerHeader;

  if (!provided) {
    return {
      ok: false,
      status: 401,
      message: "Missing x-airship-integration-secret or x-api-key header.",
    };
  }

  const providedBuf = Buffer.from(provided, "utf8");
  const matched = expectedList.some((expected) => {
    const expectedBuf = Buffer.from(expected, "utf8");
    return (
      expectedBuf.length === providedBuf.length &&
      crypto.timingSafeEqual(expectedBuf, providedBuf)
    );
  });

  if (!matched) {
    return { ok: false, status: 401, message: "Invalid integration authentication credential." };
  }
  return { ok: true };
}

interface StoredEnvelope {
  __ftm_sc_transport_v1: true;
  data: Omit<
    IncomingTransportRequest,
    | "id"
    | "assigned_vehicle_id"
    | "assigned_vehicle_plate"
    | "assigned_driver_id"
    | "assigned_driver_name"
    | "route_plan_id"
    | "booking_id"
    | "created_at"
    | "updated_at"
  > & {
    assigned_vehicle_id?: string | null;
    assigned_vehicle_plate?: string | null;
    assigned_driver_id?: string | null;
    assigned_driver_name?: string | null;
    route_plan_id?: string | null;
    dispatch_booking_id?: string | null;
  };
}

function parseEnvelope(row: Record<string, unknown>): IncomingTransportRequest | null {
  const raw = row.special_instructions;
  if (typeof raw !== "string" || !raw.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredEnvelope>;
    if (!parsed || parsed.__ftm_sc_transport_v1 !== true || !parsed.data) return null;
    const d = parsed.data;
    return {
      ...d,
      id: String(row.id),
      booking_id: d.dispatch_booking_id ? String(d.dispatch_booking_id) : String(row.id),
      route_plan_id: row.route_plan_id ? String(row.route_plan_id) : d.route_plan_id ? String(d.route_plan_id) : null,
      assigned_vehicle_id: row.vehicle_id ? String(row.vehicle_id) : d.assigned_vehicle_id ? String(d.assigned_vehicle_id) : null,
      assigned_vehicle_plate: row.vehicle_plate ? String(row.vehicle_plate) : d.assigned_vehicle_plate ? String(d.assigned_vehicle_plate) : null,
      assigned_driver_id: row.driver_id ? String(row.driver_id) : d.assigned_driver_id ? String(d.assigned_driver_id) : null,
      assigned_driver_name: row.driver_name ? String(row.driver_name) : d.assigned_driver_name ? String(d.assigned_driver_name) : null,
      created_at: String(row.created_at || d.request_date),
      updated_at: String(row.updated_at || d.request_date),
    };
  } catch {
    return null;
  }
}

function serializeEnvelope(req: IncomingTransportRequest): string {
  const envelope: StoredEnvelope = {
    __ftm_sc_transport_v1: true,
    data: {
      request_reference: req.request_reference,
      submission_fingerprint: req.submission_fingerprint ?? null,
      delivery_submission_status: req.delivery_submission_status,
      delivery_submission_reused_reference: req.delivery_submission_reused_reference ?? null,
      request_type: req.request_type ?? "company_supplies",
      department_id: req.department_id ?? null,
      requester_user_id: req.requester_user_id ?? null,
      external_reference: req.external_reference ?? null,
      origin_department: req.origin_department ?? null,
      receiving_department: req.receiving_department ?? null,
      submitted_by_department: req.submitted_by_department ?? null,
      source_departments: req.source_departments ?? [],
      source_sc_request_ids: req.source_sc_request_ids ?? [],
      source_sc_request_numbers: req.source_sc_request_numbers ?? [],
      fleet_delivery_id: req.fleet_delivery_id ?? null,
      sc_request_id: req.sc_request_id ?? null,
      sc_request_number: req.sc_request_number ?? null,
      branch: req.branch ?? null,
      delivery_location: req.delivery_location ?? null,
      idempotency_key: req.idempotency_key,
      source_system: req.source_system,
      requesting_department: req.requesting_department,
      requester_name: req.requester_name,
      requester_contact_number: req.requester_contact_number,
      requester_email: req.requester_email,
      request_date: req.request_date,
      request_priority: req.request_priority,
      requested_delivery_date: req.requested_delivery_date,
      preferred_delivery_time: req.preferred_delivery_time,
      purpose_of_transportation: req.purpose_of_transportation,
      pickup_branch_id: req.pickup_branch_id ?? null,
      pickup_branch_name: req.pickup_branch_name ?? null,
      pickup_location_id: req.pickup_location_id ?? null,
      pickup_lat: req.pickup_lat ?? null,
      pickup_lng: req.pickup_lng ?? null,
      pickup_location_name: req.pickup_location_name,
      pickup_complete_address: req.pickup_complete_address,
      pickup_contact_person: req.pickup_contact_person,
      pickup_contact_number: req.pickup_contact_number,
      pickup_instructions: req.pickup_instructions,
      destination_branch_id: req.destination_branch_id ?? null,
      destination_location_id: req.destination_location_id ?? null,
      destination_location_name: req.destination_location_name ?? null,
      destination_lat: req.destination_lat ?? null,
      destination_lng: req.destination_lng ?? null,
      destination_branch: req.destination_branch,
      delivery_complete_address: req.delivery_complete_address,
      recipient_name: req.recipient_name,
      recipient_contact_number: req.recipient_contact_number,
      delivery_instructions: req.delivery_instructions,
      delivery_destinations: req.delivery_destinations ?? [],
      items: req.items,
      preferred_vehicle_type: req.preferred_vehicle_type,
      estimated_total_weight_kg: req.estimated_total_weight_kg,
      total_items_packages: req.total_items_packages,
      special_vehicle_requirements: req.special_vehicle_requirements,
      loading_assistance_required: req.loading_assistance_required,
      unloading_assistance_required: req.unloading_assistance_required,
      attachments: req.attachments.map((attachment) => ({ ...attachment, signed_url: undefined })),
      requester_confirmed: req.requester_confirmed,
      requester_confirmed_at: req.requester_confirmed_at,
      additional_remarks: req.additional_remarks,
      status: req.status,
      clarification_message: req.clarification_message ?? null,
      clarification_requested_by: req.clarification_requested_by ?? null,
      clarification_requested_at: req.clarification_requested_at ?? null,
      clarification_response: req.clarification_response ?? null,
      clarification_responded_at: req.clarification_responded_at ?? null,
      reviewed_by: req.reviewed_by,
      reviewed_by_name: req.reviewed_by_name,
      reviewed_at: req.reviewed_at,
      review_remarks: req.review_remarks,
      rejection_reason: req.rejection_reason,
      trip_id: req.trip_id,
      route_plan_id: req.route_plan_id ?? null,
      dispatch_booking_id: req.booking_id && req.booking_id !== req.id ? req.booking_id : null,
      assigned_vehicle_id: req.assigned_vehicle_id ?? null,
      assigned_vehicle_plate: req.assigned_vehicle_plate ?? null,
      assigned_driver_id: req.assigned_driver_id ?? null,
      assigned_driver_name: req.assigned_driver_name ?? null,
      scheduled_pickup_at: req.scheduled_pickup_at,
      scheduled_delivery_at: req.scheduled_delivery_at,
      trip_status: req.trip_status,
      delivery_proof_url: req.delivery_proof_url,
      delivery_proof_notes: req.delivery_proof_notes,
      completion_remarks: req.completion_remarks,
      completed_at: req.completed_at,
      sync_logs: req.sync_logs,
      events: req.events,
    },
  };
  return JSON.stringify(envelope);
}

async function persistEnvelope(
  supabase: SupabaseClient,
  req: IncomingTransportRequest,
  extraBookingUpdates: Record<string, unknown> = {}
) {
  const nowIso = new Date().toISOString();
  const payload = {
    special_instructions: serializeEnvelope({ ...req, updated_at: nowIso }),
    updated_at: nowIso,
    ...extraBookingUpdates,
  };
  const { data, error } = await supabase
    .from("bookings")
    .update(payload)
    .eq("id", req.id)
    .select("*")
    .single();
  if (error || !data) {
    throw makeError(`Unable to update transportation request: ${error?.message || "Record missing"}`, 500);
  }
  const parsed = parseEnvelope(data as Record<string, unknown>);
  if (!parsed) throw makeError("Stored transportation request envelope is invalid.", 500);
  return parsed;
}

export async function fetchSupplyChainReferenceData(): Promise<{
  requisitionItems: ScReferenceRequisitionItem[];
  warehouses: ScWarehouseZoneRef[];
  source: "supply_chain_api" | "supply_chain_readonly_bridge";
  apiConfigured: boolean;
  warnings: string[];
}> {
  const [catalog, zoneResult] = await Promise.all([
    fetchSupplyChainItemsCatalog(),
    fetchSupplyChainWarehouseLocations(),
  ]);

  return {
    requisitionItems: catalog.items,
    warehouses: zoneResult.warehouses,
    source: catalog.source,
    apiConfigured: catalog.apiConfigured,
    warnings: [...catalog.warnings, ...zoneResult.warnings],
  };
}

export async function fetchRegisteredLocations(
  serviceClient: SupabaseClient,
  scWarehouses: (ScWarehouseZoneRef & { supervisor?: string | null })[] = []
): Promise<RegisteredLocationOption[]> {
  const { data: ftmLocs, error: ftmLocErr } = await serviceClient
    .from("locations")
    .select("id, name, address, is_active")
    .or("is_active.eq.true,is_active.is.null")
    .order("name", { ascending: true });

  const options: RegisteredLocationOption[] = [];
  if (!ftmLocErr && Array.isArray(ftmLocs)) {
    for (const loc of ftmLocs as Array<Record<string, unknown>>) {
      const name = cleanStr(loc.name, 160);
      if (!name) continue;
      const address = cleanStr(loc.address, 400);
      options.push({
        id: `ftm:${String(loc.id)}`,
        label: address ? `${name} — ${address}` : name,
        name,
        address,
        contact_person: null,
        contact_number: null,
        source: "ftm_location",
      });
    }
  }

  for (const wh of scWarehouses) {
    const labelName = `${wh.zone_code ? `${wh.zone_code} · ` : ""}${wh.zone_name}`;
    const address = cleanStr(wh.building_or_hub || wh.description || "", 400);
    options.push({
      id: `sc:${wh.id}`,
      label: address ? `${labelName} (${address})` : labelName,
      name: labelName,
      address,
      contact_person: wh.supervisor ? cleanStr(wh.supervisor, 160) : null,
      contact_number: null,
      source: "sc_warehouse",
    });
  }

  try {
    const { branches } = await listBranches(serviceClient, {
      status: "active",
      includeLocations: true,
    });
    for (const branch of branches) {
      for (const loc of branch.locations || []) {
        const labelName = `${branch.branch_name} — ${loc.location_name}`;
        const address = formatBranchLocationAddress(branch, loc);
        options.push({
          id: `branch-loc:${loc.id}`,
          label: address ? `${labelName} (${address})` : labelName,
          name: labelName,
          address,
          contact_person: null,
          contact_number: null,
          source: "ftm_location",
        });
      }
    }
  } catch {
    // Non-blocking fallback
  }

  return options;
}

export interface IncomingTransportAttachmentUpload {
  category: TransportAttachmentCategory;
  file_name: string;
  content_type: string;
  buffer: Buffer;
}

export interface CreateIncomingTransportPayload {
  idempotency_key?: string;
  request_reference?: string;
  fleet_delivery_id?: string;
  request_id?: string;
  sc_request_id?: string;
  request_number?: string;
  sc_request_number?: string;
  department?: string;
  requesting_department?: string;
  branch?: string;
  delivery_location?: string;
  requested_by?: string;
  requester_name?: string;
  requester_contact?: string;
  requester_contact_number?: string;
  requester_email?: string;
  needed_by_date?: string;
  requested_delivery_date?: string;
  preferred_delivery_time?: string;
  purpose?: string;
  delivery_details?: string;
  purpose_of_transportation?: string;
  priority?: string;
  request_priority?: string;

  pickup_location_name?: string;
  pickup_complete_address?: string;
  pickup_contact_person?: string;
  pickup_contact_number?: string;
  pickup_instructions?: string;

  destination_branch?: string;
  delivery_complete_address?: string;
  recipient_name?: string;
  recipient_contact_number?: string;
  delivery_instructions?: string;

  items?: Array<{
    item_id?: string;
    sc_item_id?: string;
    sc_source_type?: string;
    sc_purchase_request_id?: string;
    request_id?: string;
    sc_request_number?: string;
    request_number?: string;
    sc_item_code?: string;
    item_code?: string;
    catalog_item_id?: string;
    item_name?: string;
    name?: string;
    item_category?: string;
    category?: string;
    item_description?: string;
    description?: string;
    specs?: string;
    quantity?: number;
    fleet_qty?: number;
    requested_qty?: number;
    unit_of_measurement?: string;
    unit?: string;
    total_weight_kg?: number;
    length_cm?: number | null;
    width_cm?: number | null;
    height_cm?: number | null;
    dimensions_text?: string;
    handling_requirements?: string[];
  }>;

  preferred_vehicle_type?: string;
  estimated_total_weight_kg?: number;
  total_items_packages?: number;
  special_vehicle_requirements?: string;
  loading_assistance_required?: boolean;
  unloading_assistance_required?: boolean;

  requester_confirmed?: boolean;
  additional_remarks?: string;

  // Guard against SC submitting FTM-only fields
  assigned_vehicle_id?: unknown;
  assigned_driver_id?: unknown;
  route_plan_id?: unknown;
  status?: unknown;
  trip_status?: unknown;
  delivery_proof_url?: unknown;
  completion_remarks?: unknown;
}

export interface IncomingTransportActorContext {
  userId?: string;
  email?: string | null;
  fullName?: string | null;
  department?: string | null;
  phone?: string | null;
}

async function fetchSupplyChainReadOnlyItemMetadata(): Promise<Map<string, ScReferenceRequisitionItem>> {
  const map = new Map<string, ScReferenceRequisitionItem>();
  try {
    const catalog = await fetchSupplyChainItemsCatalog();
    if (catalog.ok) {
      for (const item of catalog.items) {
        if (!map.has(item.sc_item_id)) {
          map.set(item.sc_item_id, item);
        }
      }
    }
  } catch {
    // Non-fatal: inbound Supply Chain delivery requests remain authoritative for IDs & quantities.
  }

  try {
    const sc = createFtmSupplyChainClient();
    const { data: prRows } = await sc
      .from("purchase_requests")
      .select("id, request_number, department, branch, delivery_location, requested_by, status, items")
      .order("created_at", { ascending: false })
      .limit(120);

    for (const pr of (prRows || []) as Array<Record<string, unknown>>) {
      const rawItems = Array.isArray(pr.items)
        ? (pr.items as Array<Record<string, unknown>>)
        : typeof pr.items === "string"
          ? (() => {
              try {
                const parsed = JSON.parse(pr.items);
                return Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>) : [];
              } catch {
                return [];
              }
            })()
          : [];
      for (const entry of rawItems) {
        const scItemId = cleanStr(entry?.id ?? entry?.item_id ?? entry?.catalog_item_id, 120);
        if (!scItemId || map.has(scItemId)) continue;
        map.set(scItemId, {
          sc_item_id: scItemId,
          sc_purchase_request_id: cleanStr(pr.id, 120) || scItemId,
          sc_request_number: cleanStr(pr.request_number, 120) || cleanStr(pr.id, 120),
          sc_item_code: cleanStr(entry?.item_code, 120) || null,
          item_name: cleanStr(entry?.item_name ?? entry?.name, 200) || "Supply Item",
          category: cleanStr(entry?.category, 100) || "Supplies",
          quantity: Math.max(1, toNum(entry?.fleet_qty ?? entry?.quantity ?? entry?.quantity_requested, 1)),
          available_quantity: null,
          stock_on_hand: null,
          storage_location: cleanStr(pr.delivery_location, 160) || null,
          unit: cleanStr(entry?.unit, 50) || "pcs",
          specs: cleanStr(entry?.description ?? entry?.specs, 500),
          current_status: cleanStr(entry?.status ?? pr.status, 80) || "Delivery Requested",
          department: cleanStr(pr.department, 120) || "Supply Chain",
          requested_by: cleanStr(pr.requested_by, 160) || null,
          branch: cleanStr(pr.branch, 160) || null,
          delivery_location: cleanStr(pr.delivery_location, 240) || null,
        });
      }
    }
  } catch {
    // Optional enrichment only.
  }

  return map;
}

async function ensureAttachmentBucket(serviceClient: SupabaseClient) {
  const { error } = await serviceClient.storage.createBucket(TRANSPORT_ATTACHMENT_BUCKET, {
    public: false,
    fileSizeLimit: MAX_ATTACHMENT_BYTES,
  });
  if (error && !/already exists|duplicate/i.test(error.message)) {
    throw makeError(`Attachment storage bucket unavailable: ${error.message}`, 503);
  }
}

export async function createIncomingTransportationRequest(
  serviceClient: SupabaseClient,
  payload: CreateIncomingTransportPayload,
  uploads: IncomingTransportAttachmentUpload[] = [],
  actorContext?: IncomingTransportActorContext,
  options: { pendingSubmission?: boolean; fingerprint?: string } = {}
): Promise<IncomingTransportRequest> {
  if (
    payload.assigned_vehicle_id !== undefined ||
    payload.assigned_driver_id !== undefined ||
    payload.route_plan_id !== undefined ||
    payload.status !== undefined ||
    payload.trip_status !== undefined ||
    payload.delivery_proof_url !== undefined ||
    payload.completion_remarks !== undefined
  ) {
    throw makeError(
      "Vehicle assignment, driver assignment, route planning, trip status, delivery proof, and approval status are FTM-only controls and cannot be submitted in the request form.",
      400
    );
  }

  // A. Requester details & Supply Chain request identifiers
  const scRequestId = cleanStr(payload.sc_request_id ?? payload.request_id, 120) || null;
  const scRequestNumber = cleanStr(payload.sc_request_number ?? payload.request_number, 120) || null;
  const fleetDeliveryId =
    cleanStr(payload.fleet_delivery_id, 120) ||
    cleanStr(payload.request_reference, 120) ||
    null;
  const branch = cleanStr(payload.branch, 160) || null;
  const deliveryLocation = cleanStr(payload.delivery_location, 240) || null;

  const requestingDepartment =
    cleanStr(payload.requesting_department ?? payload.department, 120) ||
    cleanStr(actorContext?.department, 120) ||
    "Supply Chain";
  const requesterName =
    cleanStr(payload.requester_name ?? payload.requested_by, 160) ||
    cleanStr(actorContext?.fullName || actorContext?.email, 160);
  const requesterEmail = cleanStr(payload.requester_email, 180) || cleanStr(actorContext?.email, 180) || null;
  const requesterContactNumber =
    cleanStr(payload.requester_contact_number ?? payload.requester_contact, 60) ||
    cleanStr(actorContext?.phone || requesterEmail, 60);
  const priorityCandidate = cleanStr(payload.request_priority ?? payload.priority ?? "Normal", 20);
  const normalizedPriority = (
    priorityCandidate
      ? priorityCandidate.charAt(0).toUpperCase() + priorityCandidate.slice(1).toLowerCase()
      : "Normal"
  ) as TransportRequestPriority;
  const requestPriorityRaw = PRIORITY_SET.has(normalizedPriority) ? normalizedPriority : "Normal";

  const rawDateInput = cleanStr(payload.requested_delivery_date ?? payload.needed_by_date, 40);
  const defaultDeliveryDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const requestedDeliveryDate = /^\d{4}-\d{2}-\d{2}/.test(rawDateInput)
    ? rawDateInput.slice(0, 10)
    : defaultDeliveryDate;
  const preferredDeliveryTime = cleanStr(payload.preferred_delivery_time, 60);
  const purposeOfTransportation =
    cleanStr(payload.purpose_of_transportation ?? payload.purpose ?? payload.delivery_details, 1500) ||
    (scRequestNumber ? `Supply Chain Delivery (${scRequestNumber})` : "");

  if (!requestingDepartment || !requesterName || !purposeOfTransportation) {
    throw makeError("Requesting department, requester name, and purpose of transportation are required.", 400);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedDeliveryDate) || !Number.isFinite(Date.parse(`${requestedDeliveryDate}T00:00:00Z`))) {
    throw makeError("Requested delivery date must be a valid YYYY-MM-DD date.", 400);
  }

  // B & C. Pickup / delivery (registered locations auto-fill address & contact)
  const pickupLocationName =
    cleanStr(payload.pickup_location_name, 200) || "Airship Supply Chain Warehouse";
  let pickupCompleteAddress = cleanStr(payload.pickup_complete_address, 500);
  let pickupContactPerson = cleanStr(payload.pickup_contact_person, 160);
  const pickupContactNumber = cleanStr(payload.pickup_contact_number, 60);
  const pickupInstructions = cleanStr(payload.pickup_instructions, 1000);

  const destinationBranch =
    cleanStr(payload.destination_branch ?? branch ?? deliveryLocation, 200);
  let deliveryCompleteAddress = cleanStr(payload.delivery_complete_address ?? deliveryLocation, 500);
  const recipientName = cleanStr(payload.recipient_name ?? requesterName, 160);
  const recipientContactNumber = cleanStr(
    payload.recipient_contact_number ?? requesterContactNumber,
    60
  );
  const deliveryInstructions = cleanStr(payload.delivery_instructions, 1000);
  if (!destinationBranch || !recipientName) {
    throw makeError("Destination branch / delivery location and recipient name are required.", 400);
  }

  if (!pickupCompleteAddress || !pickupContactPerson || !deliveryCompleteAddress) {
    const zoneRes = await fetchSupplyChainWarehouseLocations();
    const registered = await fetchRegisteredLocations(serviceClient, zoneRes.warehouses);
    const matchLoc = (needle: string) => {
      const target = needle.trim().toLowerCase();
      return registered.find((loc) => loc.name.toLowerCase() === target || loc.label.toLowerCase() === target);
    };
    const pickupLoc = matchLoc(pickupLocationName);
    if (pickupLoc) {
      if (!pickupCompleteAddress && pickupLoc.address) pickupCompleteAddress = pickupLoc.address;
      if (!pickupContactPerson && pickupLoc.contact_person) pickupContactPerson = pickupLoc.contact_person;
    }
    const destLoc = matchLoc(destinationBranch);
    if (!deliveryCompleteAddress && destLoc?.address) deliveryCompleteAddress = destLoc.address;
  }
  if (!pickupCompleteAddress) pickupCompleteAddress = pickupLocationName;
  if (!deliveryCompleteAddress) deliveryCompleteAddress = destinationBranch;

  // E & G. Optional transportation hints and remarks
  const preferredVehicleType = cleanStr(payload.preferred_vehicle_type, 100);
  const specialVehicleRequirements = cleanStr(payload.special_vehicle_requirements, 500);
  const loadingAssistanceRequired = Boolean(payload.loading_assistance_required);
  const unloadingAssistanceRequired = Boolean(payload.unloading_assistance_required);
  const additionalRemarks = cleanStr(payload.additional_remarks, 1000);
  if (payload.requester_confirmed === false) {
    throw makeError("Requester confirmation cannot be declined.", 400);
  }

  // D. Preserve original Supply Chain item IDs & quantities (never reject items already marked "Delivery Requested" by SC)
  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  if (rawItems.length === 0 || rawItems.length > 50) {
    throw makeError("Between 1 and 50 Supply Chain items are required.", 400);
  }

  const metadataMap = await fetchSupplyChainReadOnlyItemMetadata();
  const seenScIds = new Set<string>();
  const preparedItems: IncomingTransportItem[] = [];
  const nowIso = new Date().toISOString();

  for (let i = 0; i < rawItems.length; i++) {
    const entry = rawItems[i];
    const scItemId = cleanStr(entry?.sc_item_id ?? entry?.item_id, 120);
    if (!scItemId) {
      throw makeError(`Cargo item #${i + 1} must retain its original Supply Chain item ID (item_id / sc_item_id).`, 400);
    }
    if (seenScIds.has(scItemId)) {
      throw makeError(`Duplicate Supply Chain item ID "${scItemId}" in the same transportation request.`, 400);
    }
    seenScIds.add(scItemId);

    const scSourceTypeRaw = cleanStr(entry?.sc_source_type || "purchase_request_item", 40);
    const scSourceType: IncomingTransportItem["sc_source_type"] =
      scSourceTypeRaw === "inventory_item" || scSourceTypeRaw === "external" ? scSourceTypeRaw : "purchase_request_item";

    const catalogItem = metadataMap.get(scItemId);
    const itemName = cleanStr(entry?.item_name ?? entry?.name ?? catalogItem?.item_name, 200);
    if (!itemName) {
      throw makeError(`Cargo item #${i + 1} (${scItemId}) is missing an item_name.`, 400);
    }

    const quantity = toNum(entry?.quantity ?? entry?.fleet_qty ?? entry?.requested_qty ?? catalogItem?.quantity, 0);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw makeError(`Requested quantity for "${itemName}" must be a positive number.`, 400);
    }

    const totalWeightKg = Math.max(0, toNum(entry?.total_weight_kg, 0));
    const lengthCm = toNullablePositiveNum(entry?.length_cm);
    const widthCm = toNullablePositiveNum(entry?.width_cm);
    const heightCm = toNullablePositiveNum(entry?.height_cm);
    const dimensionsText =
      cleanStr(entry?.dimensions_text, 120) ||
      (lengthCm !== null && widthCm !== null && heightCm !== null ? `${lengthCm} x ${widthCm} x ${heightCm} cm` : "");
    const handlingReqs = Array.isArray(entry?.handling_requirements)
      ? [...new Set(entry.handling_requirements.map((v) => cleanStr(v, 60)).filter(Boolean))]
      : [];

    preparedItems.push({
      id: crypto.randomUUID(),
      sc_item_id: scItemId,
      sc_source_type: scSourceType,
      sc_purchase_request_id:
        cleanStr(entry?.sc_purchase_request_id ?? entry?.request_id ?? scRequestId ?? catalogItem?.sc_purchase_request_id, 120) || null,
      sc_request_number:
        cleanStr(entry?.sc_request_number ?? entry?.request_number ?? scRequestNumber ?? catalogItem?.sc_request_number, 120) || null,
      sc_item_code: cleanStr(entry?.sc_item_code ?? entry?.item_code ?? catalogItem?.sc_item_code, 120) || null,
      item_name: itemName,
      item_category: cleanStr(entry?.item_category ?? entry?.category ?? catalogItem?.category, 100) || "Supplies",
      item_description: cleanStr(entry?.item_description ?? entry?.description ?? entry?.specs ?? catalogItem?.specs, 1000),
      quantity,
      unit_of_measurement: cleanStr(entry?.unit_of_measurement ?? entry?.unit ?? catalogItem?.unit, 50) || "pcs",
      total_weight_kg: Math.round(totalWeightKg * 1000) / 1000,
      length_cm: lengthCm,
      width_cm: widthCm,
      height_cm: heightCm,
      dimensions_text: dimensionsText,
      handling_requirements: handlingReqs,
      available_quantity: catalogItem?.available_quantity ?? null,
      storage_location: catalogItem?.storage_location ?? deliveryLocation ?? null,
      ftm_item_status: "pending",
      picked_up_at: null,
      picked_up_by: null,
      delivered_at: null,
      delivered_by: null,
      sc_sync_status: options.pendingSubmission ? "not_synced" : "synced_delivery_requested",
      sc_reported_status: options.pendingSubmission ? null : "Delivery Requested",
      sc_last_synced_at: options.pendingSubmission ? null : nowIso,
      sc_last_sync_error: null,
    });
  }

  // Duplicate submission prevention via idempotency_key
  const idempotencyKey =
    cleanStr(payload.idempotency_key, 120) ||
    (fleetDeliveryId ? `sc-fleet:${fleetDeliveryId}` : null);
  if (idempotencyKey) {
    const { data: existingIdem } = await serviceClient
      .from("bookings")
      .select("id, status, special_instructions")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (existingIdem) {
      throw makeError(
        `Duplicate transportation request blocked. Existing request ${String(existingIdem.id)} has already been received.`,
        409,
        { duplicate: true, existing_request_reference: existingIdem.id }
      );
    }
  }

  // Validate attachments before writing request
  for (const upload of uploads) {
    if (!ATTACHMENT_CATEGORIES.has(upload.category)) {
      throw makeError(`Unsupported attachment category: ${upload.category}`, 400);
    }
    if (upload.buffer.byteLength <= 0 || upload.buffer.byteLength > MAX_ATTACHMENT_BYTES) {
      throw makeError(`Attachment "${upload.file_name}" must be between 1 byte and 10 MB.`, 400);
    }
    if (!ALLOWED_ATTACHMENT_MIME.has(upload.content_type)) {
      throw makeError(`Attachment "${upload.file_name}" has unsupported file type (${upload.content_type}).`, 400);
    }
  }

  const couriers = await getAirshipCouriers(serviceClient);
  const airshipCourier = couriers[0];
  const datePart = nowIso.slice(0, 10).replaceAll("-", "");
  const requestReference =
    cleanStr(payload.request_reference ?? fleetDeliveryId, 60).replace(/[^A-Za-z0-9-_]/g, "") ||
    `TR-${datePart}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

  const computedTotalWeight = preparedItems.reduce((sum, item) => sum + item.total_weight_kg, 0);
  const estimatedWeightKg = Math.max(
    computedTotalWeight,
    toNum(payload.estimated_total_weight_kg, computedTotalWeight)
  );
  const totalPackages = Math.max(
    1,
    Math.trunc(toNum(payload.total_items_packages, preparedItems.length) || preparedItems.length)
  );

  // Store attachments privately in FTM storage
  const storedAttachments: IncomingTransportAttachment[] = [];
  if (uploads.length > 0) {
    await ensureAttachmentBucket(serviceClient);
    for (const upload of uploads) {
      const safeName = upload.file_name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-140) || "attachment";
      const storagePath = `${requestReference}/${upload.category}/${crypto.randomUUID()}-${safeName}`;
      const { error: uploadErr } = await serviceClient.storage
        .from(TRANSPORT_ATTACHMENT_BUCKET)
        .upload(storagePath, upload.buffer, {
          contentType: upload.content_type,
          upsert: false,
        });
      if (uploadErr) {
        if (storedAttachments.length > 0) {
          await serviceClient.storage
            .from(TRANSPORT_ATTACHMENT_BUCKET)
            .remove(storedAttachments.map((a) => a.storage_path));
        }
        throw makeError(`Failed to store attachment "${upload.file_name}": ${uploadErr.message}`, 503);
      }
      storedAttachments.push({
        id: crypto.randomUUID(),
        category: upload.category,
        file_name: safeName,
        content_type: upload.content_type,
        file_size: upload.buffer.byteLength,
        storage_path: storagePath,
        uploaded_by_name: requesterName,
        uploaded_by_system: "SUPPLY_CHAIN",
        uploaded_at: nowIso,
      });
    }
  }

  const initialEvent: TransportRequestEventEntry = {
    id: crypto.randomUUID(),
    event_type: options.pendingSubmission ? "delivery_submission_pending" : "received_from_supply_chain",
    previous_status: null,
    new_status: "pending_review",
    remarks: options.pendingSubmission ? "FTM submission prepared; awaiting Supply Chain reservation acknowledgement." : `Received Supply Chain delivery request${scRequestNumber ? ` (${scRequestNumber})` : ""} from ${requesterName} (${requestingDepartment})`,
    actor_name: requesterName,
    created_at: nowIso,
  };

  const requestRecord: IncomingTransportRequest = {
    delivery_submission_status: options.pendingSubmission ? "pending" : "acknowledged",
    submission_fingerprint: options.fingerprint ?? null,
    id: requestReference,
    request_reference: requestReference,
    fleet_delivery_id: fleetDeliveryId || requestReference,
    sc_request_id: scRequestId || preparedItems[0]?.sc_purchase_request_id || null,
    sc_request_number: scRequestNumber || preparedItems[0]?.sc_request_number || null,
    branch,
    delivery_location: deliveryLocation,
    idempotency_key: idempotencyKey,
    source_system: "SUPPLY_CHAIN",
    requesting_department: requestingDepartment,
    requester_name: requesterName,
    requester_contact_number: requesterContactNumber,
    requester_email: requesterEmail,
    request_date: nowIso,
    request_priority: requestPriorityRaw,
    requested_delivery_date: requestedDeliveryDate,
    preferred_delivery_time: preferredDeliveryTime,
    purpose_of_transportation: purposeOfTransportation,
    pickup_location_name: pickupLocationName,
    pickup_complete_address: pickupCompleteAddress,
    pickup_contact_person: pickupContactPerson,
    pickup_contact_number: pickupContactNumber,
    pickup_instructions: pickupInstructions,
    destination_branch: destinationBranch,
    delivery_complete_address: deliveryCompleteAddress,
    recipient_name: recipientName,
    recipient_contact_number: recipientContactNumber,
    delivery_instructions: deliveryInstructions,
    items: preparedItems,
    preferred_vehicle_type: preferredVehicleType,
    estimated_total_weight_kg: Math.round(estimatedWeightKg * 1000) / 1000,
    total_items_packages: totalPackages,
    special_vehicle_requirements: specialVehicleRequirements,
    loading_assistance_required: loadingAssistanceRequired,
    unloading_assistance_required: unloadingAssistanceRequired,
    attachments: storedAttachments,
    requester_confirmed: true,
    requester_confirmed_at: nowIso,
    additional_remarks: additionalRemarks,
    status: "pending_review",
    reviewed_by: null,
    reviewed_by_name: null,
    reviewed_at: null,
    review_remarks: null,
    rejection_reason: null,
    assigned_vehicle_id: null,
    assigned_vehicle_plate: null,
    assigned_driver_id: null,
    assigned_driver_name: null,
    route_plan_id: null,
    booking_id: requestReference,
    trip_id: null,
    scheduled_pickup_at: null,
    scheduled_delivery_at: null,
    trip_status: null,
    delivery_proof_url: null,
    delivery_proof_notes: null,
    completion_remarks: null,
    completed_at: null,
    sync_logs: [],
    events: [initialEvent],
    created_at: nowIso,
    updated_at: nowIso,
  };

  const insertBooking = {
    id: requestReference,
    booking_type: ENVELOPE_BOOKING_TYPE,
    courier: airshipCourier?.name || "Airship Express",
    courier_id: airshipCourier?.id || null,
    customer_name: `${requestingDepartment} — ${requesterName}`,
    sender_name: pickupContactPerson || requesterName,
    sender_phone: pickupContactNumber || requesterContactNumber,
    pickup_location: pickupCompleteAddress && pickupCompleteAddress !== pickupLocationName
      ? `${pickupLocationName} — ${pickupCompleteAddress}`
      : pickupLocationName,
    dropoff_location:
      deliveryCompleteAddress !== destinationBranch ? `${destinationBranch} — ${deliveryCompleteAddress}` : destinationBranch,
    delivery_destinations: [
      {
        name: destinationBranch,
        address: deliveryCompleteAddress,
        recipient: recipientName,
        contact: recipientContactNumber,
      },
    ],
    cargo_type: ENVELOPE_BOOKING_TYPE,
    cargo_description: `${scRequestNumber || requestReference}: ${preparedItems.map((i) => `${i.item_name} (${i.quantity} ${i.unit_of_measurement})`).join(", ")}`.slice(0, 500),
    cargo_weight: requestRecord.estimated_total_weight_kg,
    total_weight: requestRecord.estimated_total_weight_kg,
    quantity: totalPackages,
    priority: requestPriorityRaw.toLowerCase(),
    pickup_date: requestedDeliveryDate,
    status: "Pending Review",
    idempotency_key: idempotencyKey,
    special_instructions: serializeEnvelope(requestRecord),
  };

  const { data: created, error: insertError } = await serviceClient
    .from("bookings")
    .insert(insertBooking)
    .select("*")
    .single();

  if (insertError || !created) {
    if (storedAttachments.length > 0) {
      await serviceClient.storage
        .from(TRANSPORT_ATTACHMENT_BUCKET)
        .remove(storedAttachments.map((a) => a.storage_path));
    }
    const isDuplicate = /duplicate|unique|23505/i.test(insertError?.message || "");
    throw makeError(
      isDuplicate
        ? "A transportation request with this reference or idempotency key already exists."
        : `Failed to store incoming transportation request: ${insertError?.message || "Unknown error"}`,
      isDuplicate ? 409 : 500
    );
  }

  // Best-effort notification to FTM Fleet Managers & Admins
  try {
    const { data: managers } = await serviceClient
      .from("users")
      .select("id")
      .in("role", ["admin", "fleet_manager"])
      .eq("is_active", true);
    if (managers?.length) {
      await serviceClient.from("notifications").insert(
        managers.map((m) => ({
          user_id: m.id,
          title: `${options.pendingSubmission ? "Awaiting SC Reservation" : "Incoming SC Delivery Request"}: ${requestRecord.sc_request_number || requestReference}`,
          message: `${requestingDepartment} (${requesterName}) submitted a Supply Chain delivery request to ${destinationBranch} (${preparedItems.length} item(s)).`,
          notification_type: "incoming_transport_request",
          is_read: false,
        }))
      );
    }
  } catch (notifErr) {
    console.warn("Incoming transport request notification skipped:", notifErr);
  }

  return (await getIncomingTransportationRequestDetail(serviceClient, requestReference)) || requestRecord;
}

/**
 * Strictly read-only auto-discovery of Supply Chain delivery requests that Supply Chain has
 * already submitted via its own form/Stage 2 ("Delivery Requested"), so they automatically
 * appear in FTM Incoming Supply Delivery Requests without duplicating submission UI in FTM.
 */
export async function syncIncomingSupplyChainDeliveryRequests(
  serviceClient: SupabaseClient
): Promise<{ imported: number; warnings: string[] }> {
  const warnings: string[] = [];
  let imported = 0;

  let sc;
  try {
    sc = createFtmSupplyChainClient();
  } catch (err) {
    warnings.push(err instanceof Error ? err.message : "Supply Chain read client not configured.");
    return { imported: 0, warnings };
  }

  try {
    const { data: prRows, error: prErr } = await sc
      .from("purchase_requests")
      .select(
        "id, request_number, status, department, branch, delivery_location, requested_by, requester_contact, requested_for, priority, needed_by_date, purpose, description, items, fulfillment_mode, fleet_delivery_id, delivery_requested_at, created_at"
      )
      .order("updated_at", { ascending: false })
      .limit(120);

    if (prErr) {
      warnings.push(`Unable to scan Supply Chain delivery requests: ${prErr.message}`);
      return { imported: 0, warnings };
    }

    const { data: existingBookings } = await serviceClient
      .from("bookings")
      .select("id, idempotency_key, special_instructions")
      .in("booking_type", INCOMING_BOOKING_TYPES)
      .limit(400);

    const knownKeys = new Set<string>();
    const knownFleetIds = new Set<string>();
    const stagedByPr = new Map<string, IncomingTransportRequest>();
    for (const row of existingBookings || []) {
      if (row.id) knownKeys.add(String(row.id));
      if (row.idempotency_key) knownKeys.add(String(row.idempotency_key));
      const env = parseEnvelope(row as Record<string, unknown>);
      if (env?.fleet_delivery_id) knownFleetIds.add(env.fleet_delivery_id);
      if (env?.source_system === "DEPARTMENT_PORTAL" && env.sc_request_id && env.delivery_submission_status === "pending") {
        stagedByPr.set(env.sc_request_id, env);
      }
      if (env?.source_system === "SUPPLY_CHAIN" && env.sc_request_id && env.status !== "cancelled" && env.status !== "rejected") {
        knownFleetIds.add(`pr:${env.sc_request_id}`);
      }
    }

    for (const pr of (prRows || []) as Array<Record<string, unknown>>) {
      const prId = cleanStr(pr.id, 120);
      const prNum = cleanStr(pr.request_number, 120) || prId;
      const prStatusLower = cleanStr(pr.status, 80).toLowerCase();
      const rawItems = Array.isArray(pr.items)
        ? (pr.items as Array<Record<string, unknown>>)
        : typeof pr.items === "string"
          ? (() => {
              try {
                const parsed = JSON.parse(pr.items);
                return Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>) : [];
              } catch {
                return [];
              }
            })()
          : [];

      const deliveryRequestedItems = rawItems.filter((item) => {
        const st = cleanStr(item?.status, 80).toLowerCase();
        return (
          item?.is_rejected !== true &&
          (st === "delivery requested" ||
            (prStatusLower === "delivery requested" &&
              st !== "rejected" &&
              st !== "released" &&
              st !== "delivered" &&
              st !== "on the way" &&
              st !== "picked up"))
        );
      });

      if (deliveryRequestedItems.length === 0) continue;

      const byFleetId = new Map<string, Array<Record<string, unknown>>>();
      for (const item of deliveryRequestedItems) {
        const fid =
          cleanStr(item?.fleet_delivery_id ?? pr.fleet_delivery_id, 80) ||
          `SC-${prNum.replace(/[^A-Za-z0-9-_]/g, "")}`;
        const list = byFleetId.get(fid) || [];
        list.push(item);
        byFleetId.set(fid, list);
      }

      for (const [fleetId, groupItems] of byFleetId.entries()) {
        const cleanRef = fleetId.replace(/[^A-Za-z0-9-_]/g, "") || `SC-${prId.slice(0, 8)}`;
        const idemKey = `sc-pr:${prId}:${cleanRef}`;
        const staged = stagedByPr.get(prId);
        const groupItemIds = groupItems.map((item) => cleanStr(item.id ?? item.item_id ?? item.catalog_item_id, 120)).filter(Boolean);
        const stagedItemIds = staged?.items.map((item) => item.sc_item_id) || [];
        if (staged && groupItemIds.length === stagedItemIds.length && groupItemIds.every((id) => stagedItemIds.includes(id))) {
          const scItems = new Map(groupItems.map((item) => [cleanStr(item.id ?? item.item_id ?? item.catalog_item_id, 120), item]));
          const now = new Date().toISOString();
          const associated = await persistEnvelope(serviceClient, {
            ...staged,
            source_system: "SUPPLY_CHAIN",
            sc_request_id: prId,
            sc_request_number: prNum,
            fleet_delivery_id: fleetId,
            delivery_submission_status: "acknowledged",
            items: staged.items.map((item) => {
              const source = scItems.get(item.sc_item_id);
              return source ? {
                ...item,
                quantity: Math.max(1, toNum(source.fleet_qty ?? source.quantity ?? source.quantity_requested, item.quantity)),
                sc_sync_status: "synced_delivery_requested",
                sc_reported_status: cleanStr(source.status, 80) || "Delivery Requested",
                sc_last_synced_at: now,
                sc_last_sync_error: null,
              } : item;
            }),
            events: [{ id: crypto.randomUUID(), event_type: "supply_chain_delivery_linked", previous_status: staged.status, new_status: staged.status, remarks: `Supply Chain submitted Delivery Requested for ${prNum}; linked to its original delivery reference ${fleetId}.`, actor_name: "Supply Chain Integration", created_at: now }, ...staged.events],
          }, { status: "Pending Review" });
          stagedByPr.delete(prId);
          knownKeys.add(associated.id);
          knownFleetIds.add(fleetId);
          knownFleetIds.add(`pr:${prId}`);
          imported += 1;
          continue;
        }
        if (knownKeys.has(cleanRef) || knownKeys.has(idemKey) || knownFleetIds.has(fleetId)) {
          continue;
        }

        const dest =
          cleanStr(pr.delivery_location ?? pr.branch ?? pr.requested_for, 200) ||
          "Assigned Receiving Branch";
        try {
          await createIncomingTransportationRequest(serviceClient, {
            idempotency_key: idemKey,
            request_reference: cleanRef,
            fleet_delivery_id: fleetId,
            request_id: prId,
            request_number: prNum,
            department: cleanStr(pr.department, 120) || "Supply Chain",
            branch: cleanStr(pr.branch, 160) || undefined,
            delivery_location: cleanStr(pr.delivery_location, 240) || undefined,
            requested_by: cleanStr(pr.requested_by, 160) || "Supply Chain Requester",
            requester_contact: cleanStr(pr.requester_contact, 60) || "N/A",
            needed_by_date: cleanStr(pr.needed_by_date, 40) || undefined,
            priority: cleanStr(pr.priority, 20) || "Normal",
            purpose:
              cleanStr(pr.purpose ?? pr.description, 500) ||
              `Supply Chain Delivery Request (${prNum})`,
            pickup_location_name: "Airship Supply Chain Warehouse",
            destination_branch: dest,
            delivery_complete_address: dest,
            recipient_name: cleanStr(pr.requested_by ?? pr.requested_for, 160) || "Branch Receiver",
            recipient_contact_number: cleanStr(pr.requester_contact, 60) || "N/A",
            items: groupItems.map((it) => ({
              item_id: cleanStr(it.id ?? it.item_id ?? it.catalog_item_id, 120),
              item_code: cleanStr(it.item_code, 120) || undefined,
              item_name: cleanStr(it.item_name ?? it.name, 200) || "Supply Item",
              description: cleanStr(it.description ?? it.specs, 500) || undefined,
              category: cleanStr(it.category, 100) || "Supplies",
              quantity: Math.max(
                1,
                toNum(it.fleet_qty ?? it.quantity ?? it.quantity_requested, 1)
              ),
              unit: cleanStr(it.unit, 50) || "pcs",
            })),
          });
          knownKeys.add(cleanRef);
          knownKeys.add(idemKey);
          knownFleetIds.add(fleetId);
          imported += 1;
        } catch (ingestErr) {
          const msg = ingestErr instanceof Error ? ingestErr.message : String(ingestErr);
          if (!/duplicate|already exists/i.test(msg)) {
            warnings.push(`Skipped Supply Chain request ${prNum}: ${msg}`);
          }
        }
      }
    }
  } catch (err) {
    warnings.push(err instanceof Error ? err.message : "Unable to sync Supply Chain delivery requests.");
  }

  return { imported, warnings };
}

export async function listIncomingTransportationRequests(
  serviceClient: SupabaseClient,
  filters: { status?: string; priority?: string; search?: string; source?: string } = {}
): Promise<IncomingTransportRequest[]> {
  const data: Record<string, unknown>[] = [];
  const pageSize = 250;
  for (let offset = 0; ; offset += pageSize) {
    const page = await serviceClient.from("bookings").select("*")
      .in("booking_type", INCOMING_BOOKING_TYPES)
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (page.error) throw makeError(`Unable to load incoming transportation requests: ${page.error.message}`, 500);
    data.push(...(page.data || []));
    if (!page.data || page.data.length < pageSize) break;
  }

  const parsed = (data || [])
    .map((row) => parseEnvelope(row as Record<string, unknown>))
    .filter((item): item is IncomingTransportRequest => item !== null);

  const statusFilter = cleanStr(filters.status, 40).toLowerCase();
  const priorityFilter = cleanStr(filters.priority, 20).toLowerCase();
  const sourceFilter = cleanStr(filters.source, 40).toUpperCase();
  const search = cleanStr(filters.search, 160).toLowerCase();

  return parsed.filter((req) => {
    if (statusFilter && statusFilter !== "all" && req.status !== statusFilter) return false;
    if (priorityFilter && priorityFilter !== "all" && req.request_priority.toLowerCase() !== priorityFilter) return false;
    if (sourceFilter && sourceFilter !== "ALL" && req.source_system.toUpperCase() !== sourceFilter) return false;
    if (search) {
      const hay = [
        req.request_reference,
        req.external_reference || "",
        req.sc_request_number || "",
        req.fleet_delivery_id || "",
        req.requesting_department,
        req.receiving_department || "",
        req.requester_name,
        req.pickup_location_name,
        req.destination_branch,
        req.purpose_of_transportation,
        ...req.items.map((i) => `${i.item_name} ${i.sc_item_id} ${i.sc_request_number || ""}`),
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });
}

export async function getIncomingTransportationRequestDetail(
  serviceClient: SupabaseClient,
  requestReference: string
): Promise<IncomingTransportRequest | null> {
  const { data, error } = await serviceClient
    .from("bookings")
    .select("*")
    .eq("id", requestReference)
    .in("booking_type", INCOMING_BOOKING_TYPES)
    .maybeSingle();

  if (error) {
    throw makeError(`Unable to load transportation request: ${error.message}`, 500);
  }
  if (!data) return null;

  const parsed = parseEnvelope(data as Record<string, unknown>);
  if (!parsed) return null;

  // Generate 5-minute private signed URLs for attachments
  if (parsed.attachments.length > 0) {
    parsed.attachments = await Promise.all(
      parsed.attachments.map(async (att) => {
        const { data: signed, error: signErr } = await serviceClient.storage
          .from(TRANSPORT_ATTACHMENT_BUCKET)
          .createSignedUrl(att.storage_path, 300);
        return {
          ...att,
          signed_url: signErr ? null : signed?.signedUrl || null,
        };
      })
    );
  }

  return parsed;
}

export async function reviewTransportationRequest(
  context: FtmRequestContext,
  requestReference: string,
  decision: "approve" | "reject",
  remarks: string
): Promise<IncomingTransportRequest> {
  const existing = await getIncomingTransportationRequestDetail(context.serviceClient, requestReference);
  if (!existing) throw makeError("Transportation request not found.", 404);

  if (
    existing.source_system === "SUPPLY_CHAIN" &&
    existing.delivery_submission_status &&
    existing.delivery_submission_status !== "acknowledged"
  ) {
    throw makeError("Confirm the Supply Chain delivery reservation before reviewing this request.", 409);
  }
  if (!["pending_review", "clarification_requested", "approved"].includes(existing.status)) {
    throw makeError(`Cannot ${decision} a transportation request that is already "${existing.status}".`, 409);
  }

  const cleanRemarks = cleanStr(remarks, 1000);
  if (decision === "reject" && cleanRemarks.length < 3) {
    throw makeError("A rejection reason of at least 3 characters is required.", 400);
  }

  const actorName = cleanStr(context.profile?.full_name || context.user.email, 160) || "Fleet Manager";
  const nowIso = new Date().toISOString();
  const nextStatus: IncomingTransportStatus = decision === "approve" ? "approved" : "rejected";

  const updatedItems = existing.items.map((item) => ({ ...item }));
  let cancelLogs: TransportItemSyncLogEntry[] = [];

  if (
    decision === "reject" &&
    existing.source_system === "SUPPLY_CHAIN" &&
    updatedItems.length > 0 &&
    updatedItems.every((i) => i.ftm_item_status === "pending")
  ) {
    const cancelRes = await pushSupplyChainItemStatusUpdates({
      request_reference: existing.request_reference,
      fleet_delivery_id: existing.fleet_delivery_id || existing.request_reference,
      trip_id: existing.trip_id,
      target_status: "Cancelled",
      performed_by: actorName,
      items: updatedItems.map((i) => ({
        sc_item_id: i.sc_item_id,
        sc_purchase_request_id: i.sc_purchase_request_id,
        sc_request_number: i.sc_request_number,
        sc_item_code: i.sc_item_code,
        item_name: i.item_name,
      })),
      remarks: cleanRemarks,
    });
    const cancelById = new Map(cancelRes.results.map((r) => [r.sc_item_id, r]));
    cancelLogs = updatedItems.map((item) => {
      const res = cancelById.get(item.sc_item_id);
      const prevAttempts = existing.sync_logs.filter(
        (l) => l.sc_item_id === item.sc_item_id && l.target_status === "Cancelled"
      ).length;
      if (res?.ok) {
        item.sc_sync_status = "synced_cancelled";
        item.sc_reported_status = res.reported_status || "Approved";
        item.sc_last_synced_at = nowIso;
        item.sc_last_sync_error = null;
      } else if (res) {
        item.sc_last_synced_at = nowIso;
        item.sc_last_sync_error = res.error_message;
      }
      return {
        id: crypto.randomUUID(),
        request_item_id: item.id,
        sc_item_id: item.sc_item_id,
        item_name: item.item_name,
        target_status: "Cancelled" as const,
        sync_result: res?.sync_result || "failed",
        http_status: res?.http_status ?? 503,
        endpoint: cancelRes.endpoint,
        idempotency_key: `${existing.request_reference}:${item.sc_item_id}:Cancelled:v${prevAttempts + 1}`,
        attempt_number: prevAttempts + 1,
        error_message: res?.error_message || null,
        triggered_by_name: actorName,
        created_at: nowIso,
      };
    });
  }

  const updated: IncomingTransportRequest = {
    ...existing,
    status: nextStatus,
    items: updatedItems,
    reviewed_by: context.user.id,
    reviewed_by_name: actorName,
    reviewed_at: nowIso,
    review_remarks: decision === "approve" ? cleanRemarks || "Approved by Fleet Manager" : existing.review_remarks,
    rejection_reason: decision === "reject" ? cleanRemarks : null,
    sync_logs: [...cancelLogs, ...existing.sync_logs].slice(0, 200),
    events: [
      {
        id: crypto.randomUUID(),
        event_type: decision === "approve" ? "approved" : "rejected",
        previous_status: existing.status,
        new_status: nextStatus,
        remarks: cleanRemarks || (decision === "approve" ? "Approved for scheduling" : "Rejected"),
        actor_name: actorName,
        created_at: nowIso,
      },
      ...existing.events,
    ],
  };

  return persistEnvelope(context.serviceClient, updated, {
    status: decision === "approve" ? "Approved" : "Rejected",
  });
}

export async function scheduleAndAssignTransportationRequest(
  context: FtmRequestContext,
  requestReference: string,
  input: {
    vehicle_id?: string;
    driver_id?: string;
    route_plan_id?: string | null;
    scheduled_pickup_at?: string;
    scheduled_delivery_at?: string;
    notes?: string;
  }
): Promise<IncomingTransportRequest> {
  const existing = await getIncomingTransportationRequestDetail(context.serviceClient, requestReference);
  if (!existing) throw makeError("Transportation request not found.", 404);

  if (
    existing.source_system === "SUPPLY_CHAIN" &&
    existing.delivery_submission_status &&
    existing.delivery_submission_status !== "acknowledged"
  ) {
    throw makeError("Supply Chain must acknowledge the delivery reservation before assignment.", 409);
  }
  if (!["approved", "scheduled", "assigned"].includes(existing.status)) {
    throw makeError(
      `Request must be Approved before scheduling/assigning (current status: "${existing.status}").`,
      409
    );
  }

  const vehicleId = cleanStr(input.vehicle_id, 80);
  const driverId = cleanStr(input.driver_id, 80);
  const scheduledPickupAt = cleanStr(input.scheduled_pickup_at, 60);
  const scheduledDeliveryAt = cleanStr(input.scheduled_delivery_at, 60);

  if (!vehicleId || !driverId || !scheduledPickupAt || !scheduledDeliveryAt) {
    throw makeError("Vehicle, driver, scheduled pickup time, and scheduled delivery time are all required.", 400);
  }

  const pickupTs = Date.parse(scheduledPickupAt);
  const deliveryTs = Date.parse(scheduledDeliveryAt);
  if (!Number.isFinite(pickupTs) || !Number.isFinite(deliveryTs) || deliveryTs < pickupTs) {
    throw makeError("Scheduled delivery time must be a valid timestamp on or after scheduled pickup.", 400);
  }

  const supabase = context.serviceClient;
  const couriers = await getAirshipCouriers(supabase);
  const airshipCourier = couriers[0];
  if (!airshipCourier) {
    throw makeError("Active Airship Express courier record not found in FTM.", 409);
  }

  // Verify vehicle and driver availability status BEFORE creating/linking route plans or bookings
  const [{ data: targetVehicle }, { data: targetDriver }] = await Promise.all([
    supabase
      .from("vehicles")
      .select("id, plate_number, status, availability, assignment_status, courier_id, capacity_kg")
      .eq("id", vehicleId)
      .maybeSingle(),
    supabase
      .from("users")
      .select("id, full_name, role, is_active, dispatch_status, courier_id")
      .eq("id", driverId)
      .eq("role", "driver")
      .maybeSingle(),
  ]);

  if (!targetVehicle) throw makeError("Selected vehicle was not found.", 404);
  if (!targetDriver || targetDriver.is_active === false) {
    throw makeError("Selected driver is not active or not found.", 404);
  }

  const normalizeState = (val: unknown) => String(val || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
  const busyStates = new Set([
    "assigned",
    "intransit",
    "inuse",
    "ontrip",
    "busy",
    "maintenance",
    "undermaintenance",
    "underrepair",
    "outofservice",
    "unavailable",
    "inactive",
    "breakdown",
    "unsafe",
  ]);

  if (existing.assigned_vehicle_id !== vehicleId) {
    const vehicleStates = [targetVehicle.status, targetVehicle.availability, targetVehicle.assignment_status].map(normalizeState);
    if (vehicleStates.some((st) => busyStates.has(st))) {
      throw makeError(
        `Vehicle ${String(targetVehicle.plate_number || vehicleId)} is currently ${String(targetVehicle.status || targetVehicle.availability || "unavailable")} and cannot be assigned.`,
        409
      );
    }
  }

  if (existing.assigned_driver_id !== driverId) {
    const driverState = normalizeState(targetDriver.dispatch_status);
    if (busyStates.has(driverState)) {
      throw makeError(
        `Driver ${String(targetDriver.full_name || driverId)} is currently ${String(targetDriver.dispatch_status)} and cannot be assigned.`,
        409
      );
    }
  }

  // Check active trip conflicts on existing FTM trips before mutating route_plans/bookings
  const { data: activeTripsCheck } = await supabase
    .from("trips")
    .select("id, driver_id, vehicle_id, status")
    .or(`driver_id.eq.${driverId},vehicle_id.eq.${vehicleId}`);
  const activeStatuses = new Set([
    "assigned", "accepted", "pickupassigned", "pickupconfirmed", "driverassigned",
    "vehicleassigned", "scheduled", "dispatching", "dispatched", "intransit",
    "delivering", "enroute", "active", "moving",
  ]);
  const conflictingTrip = (activeTripsCheck || []).find(
    (t) => String(t.id) !== String(existing.trip_id || "") && activeStatuses.has(normalizeState(t.status))
  );
  if (conflictingTrip) {
    throw makeError("Selected driver or vehicle is already committed to another active FTM trip.", 409);
  }

  // Create or validate route_plan_id
  let routePlanId = cleanStr(input.route_plan_id, 80) || existing.route_plan_id || null;
  if (routePlanId) {
    const { data: rp, error: rpErr } = await supabase
      .from("route_plans")
      .select("id, courier_id, courier")
      .eq("id", routePlanId)
      .maybeSingle();
    if (rpErr || !rp) {
      throw makeError("Selected FTM route plan was not found.", 404);
    }
  } else {
    const rpDestinations = existing.delivery_destinations?.length
      ? existing.delivery_destinations.map((dest, idx) => ({
          id: dest.id || `${existing.request_reference}-DEST-${idx + 1}`,
          name: dest.name,
          address: dest.address,
          recipient: dest.recipient_name,
          contact: dest.recipient_contact_number,
        }))
      : [
          {
            id: existing.request_reference,
            name: existing.destination_branch,
            address: existing.delivery_complete_address,
            recipient: existing.recipient_name,
            contact: existing.recipient_contact_number,
          },
        ];

    const { data: createdRp, error: rpCreateErr } = await supabase
      .from("route_plans")
      .insert({
        name: `${existing.request_reference}: ${existing.pickup_location_name} -> ${existing.destination_branch}`,
        route_type: existing.request_type === "business_parcel" ? "parcel_delivery" : "warehouse_supply",
        courier: airshipCourier.name,
        courier_id: airshipCourier.id,
        pickup_location: `${existing.pickup_location_name} — ${existing.pickup_complete_address}`,
        delivery_destinations: rpDestinations,
        status: "assigned",
        generated_by: "Manual",
        scheduled_at: new Date(pickupTs).toISOString(),
        expected_arrival: new Date(deliveryTs).toISOString(),
        planned_delivery_date: new Date(deliveryTs).toISOString().slice(0, 10),
        vehicle_id: vehicleId,
        driver_id: driverId,
        created_by: context.user.id,
        route_details: {
          transport_purpose:
            existing.source_system === "SUPPLY_CHAIN"
              ? "Supply Chain Transport"
              : "Department Delivery",
          source_system: existing.source_system,
          request_type: existing.request_type || "company_supplies",
          purpose: existing.purpose_of_transportation,
          supply_manifest: existing.sc_request_number || existing.request_reference,
          sc_request_id: existing.sc_request_id || existing.items[0]?.sc_purchase_request_id || null,
          sc_request_number: existing.sc_request_number || existing.items[0]?.sc_request_number || null,
          fleet_delivery_id: existing.fleet_delivery_id || existing.request_reference,
          branch: existing.branch || existing.destination_branch,
          delivery_location: existing.delivery_location || existing.delivery_complete_address,
          pickup_warehouse: existing.pickup_location_name,
          destination_branch: existing.destination_branch,
          cargo_weight_kg: existing.estimated_total_weight_kg,
          supply_items: existing.items.map((item) => ({
            item_id: item.sc_item_id,
            item_code: item.sc_item_code,
            item_name: item.item_name,
            description: item.item_description || item.item_category,
            quantity: item.quantity,
            unit: item.unit_of_measurement,
            category: item.item_category,
            handling_requirements: item.handling_requirements,
          })),
          origin: {
            name: existing.pickup_location_name,
            address: existing.pickup_complete_address,
          },
          destination: {
            name: existing.destination_branch,
            address: existing.delivery_complete_address,
          },
        },
      })
      .select("id")
      .single();

    if (rpCreateErr || !createdRp) {
      throw makeError(`Unable to create route plan for request: ${rpCreateErr?.message || "Unknown error"}`, 500);
    }
    routePlanId = String(createdRp.id);
  }

  // Update booking schedule & link route_plan_id prior to transactional assignment RPC
  const pickupIso = new Date(pickupTs).toISOString();
  const deliveryIso = new Date(deliveryTs).toISOString();
  const { data: bookingRow, error: bookingUpdateErr } = await supabase
    .from("bookings")
    .update({
      route_plan_id: routePlanId,
      courier: airshipCourier.name,
      courier_id: airshipCourier.id,
      cargo_weight: existing.estimated_total_weight_kg,
      pickup_date: pickupIso.slice(0, 10),
      pickup_time: pickupIso.slice(11, 19),
      pickup_at: pickupIso,
      delivery_schedule: deliveryIso,
      updated_at: new Date().toISOString(),
    })
    .eq("id", existing.id)
    .select("*")
    .single();

  if (bookingUpdateErr || !bookingRow) {
    throw makeError(`Unable to prepare booking schedule: ${bookingUpdateErr?.message || "Unknown error"}`, 500);
  }

  const tripId = existing.trip_id || `TRIP-${existing.id}`;
  let validation;
  try {
    validation = await validateBookingAssignment(
      supabase,
      bookingRow as Record<string, unknown>,
      driverId,
      vehicleId,
      airshipCourier.id,
      existing.trip_id || undefined
    );
  } catch (err) {
    throw makeError(err instanceof Error ? err.message : "Driver or vehicle is not available for assignment.", 409);
  }

  const driverName = String(validation.driver.full_name || "Assigned Driver");
  const vehiclePlate = String(validation.vehicle.plate_number || vehicleId);

  const { error: assignErr } = await supabase.rpc("assign_ftm_booking_resources", {
    p_booking_id: existing.id,
    p_driver_id: driverId,
    p_vehicle_id: vehicleId,
    p_driver_name: driverName,
    p_vehicle_plate: vehiclePlate,
    p_actor_id: context.user.id,
  });

  if (assignErr) {
    const isConflict = /overlapping|already on an active|unavailable|capacity|eligible|courier|cancelled|completed/i.test(assignErr.message);
    throw makeError(assignErr.message || "Unable to assign vehicle and driver.", isConflict ? 409 : 500);
  }

  // Upsert linked FTM trip
  const nowIso = new Date().toISOString();
  const tripPayload = {
    id: tripId,
    booking_id: existing.id,
    route_plan_id: routePlanId,
    courier_id: airshipCourier.id,
    driver_id: driverId,
    driver_name: driverName,
    vehicle_id: vehicleId,
    vehicle_plate: vehiclePlate,
    estimated_departure: pickupIso,
    estimated_arrival: deliveryIso,
    status: "Assigned",
    progress: 0,
    pickup_status: "pending",
    updated_at: nowIso,
  };

  const { data: existingTrip } = await supabase.from("trips").select("id").eq("id", tripId).maybeSingle();
  const tripWrite = existingTrip
    ? await supabase.from("trips").update(tripPayload).eq("id", tripId).select("*").single()
    : await supabase.from("trips").insert(tripPayload).select("*").single();

  if (tripWrite.error || !tripWrite.data) {
    throw makeError(`Vehicle assigned, but linked FTM trip failed: ${tripWrite.error?.message || "Unknown error"}`, 500);
  }

  // Sync items into FTM trip_supply_items if none exist yet for this trip
  const { data: existingSupplyItems } = await supabase
    .from("trip_supply_items")
    .select("id")
    .eq("trip_id", tripId)
    .limit(1);

  if (!existingSupplyItems?.length && existing.items.length > 0) {
    const { data: insertedSupplyItems } = await supabase
      .from("trip_supply_items")
      .insert(
        existing.items.map((item) => ({
          trip_id: tripId,
          item_name: item.item_name,
          description: item.item_description || item.item_category,
          quantity: item.quantity,
          unit: item.unit_of_measurement,
          weight_kg: item.total_weight_kg,
          receiving_department: item.department || existing.requesting_department,
          delivery_location: existing.destination_branch,
          status: "pending",
          notes: `SC_REQ=${existing.request_reference}; SC_ITEM_ID=${item.sc_item_id}`,
          created_by: context.user.id,
        }))
      )
      .select("id");

    if (insertedSupplyItems?.length) {
      await supabase.from("trip_supply_item_events").insert(
        insertedSupplyItems.map((row) => ({
          supply_item_id: row.id,
          trip_id: tripId,
          status: "pending",
          remarks: `Queued from Supply Chain Transport Request ${existing.request_reference}`,
          created_by: context.user.id,
        }))
      );
    }
  }

  await notifyDriverTripAssigned(supabase, {
    id: tripId,
    driver_id: driverId,
    from_location: existing.pickup_location_name,
    to_location: existing.destination_branch,
  });

  const actorName = cleanStr(context.profile?.full_name || context.user.email, 160) || "Fleet Manager";
  const updatedEnvelope: IncomingTransportRequest = {
    ...existing,
    route_plan_id: routePlanId,
    assigned_vehicle_id: vehicleId,
    assigned_vehicle_plate: vehiclePlate,
    assigned_driver_id: driverId,
    assigned_driver_name: driverName,
    trip_id: tripId,
    scheduled_pickup_at: pickupIso,
    scheduled_delivery_at: deliveryIso,
    trip_status: "Assigned",
    status: "assigned",
    events: [
      {
        id: crypto.randomUUID(),
        event_type: "scheduled_and_assigned",
        previous_status: existing.status,
        new_status: "assigned",
        remarks: `Assigned ${vehiclePlate} & driver ${driverName}; pickup ${pickupIso.slice(0, 16).replace("T", " ")}${input.notes ? ` — ${cleanStr(input.notes, 300)}` : ""}`,
        actor_name: actorName,
        created_at: nowIso,
      },
      ...existing.events,
    ],
  };

  return persistEnvelope(supabase, updatedEnvelope);
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((entry) => cleanStr(entry, 120)).filter(Boolean))];
}

export async function linkTransportationRequestsToRoutePlan(
  serviceClient: SupabaseClient,
  input: {
    requestIds: string[];
    routePlanId: string;
    routePlanName?: string | null;
    scheduledAt?: string | null;
    expectedArrival?: string | null;
    actorName?: string | null;
  }
): Promise<{ linkedIds: string[]; warnings: string[] }> {
  const uniqueIds = asStringArray(input.requestIds);
  const routePlanId = cleanStr(input.routePlanId, 120);
  if (!uniqueIds.length || !routePlanId) {
    return { linkedIds: [], warnings: [] };
  }

  const actorName = cleanStr(input.actorName, 160) || "Fleet Planner";
  const routePlanName = cleanStr(input.routePlanName, 200) || routePlanId;
  const nowIso = new Date().toISOString();
  const linkedIds: string[] = [];
  const warnings: string[] = [];

  for (const requestId of uniqueIds) {
    try {
      const existing = await getIncomingTransportationRequestDetail(serviceClient, requestId);
      if (!existing) {
        warnings.push(`Delivery request ${requestId} was not found.`);
        continue;
      }
      if (existing.route_plan_id === routePlanId && ["scheduled", "assigned"].includes(existing.status)) {
        linkedIds.push(existing.id);
        continue;
      }
      if (!["approved", "scheduled"].includes(existing.status)) {
        warnings.push(
          `Delivery request ${existing.request_reference} has status "${existing.status}" and could not be linked to route ${routePlanName}.`
        );
        continue;
      }

      const updated: IncomingTransportRequest = {
        ...existing,
        route_plan_id: routePlanId,
        status: "scheduled",
        scheduled_pickup_at: cleanStr(input.scheduledAt, 60) || existing.scheduled_pickup_at || null,
        scheduled_delivery_at: cleanStr(input.expectedArrival, 60) || existing.scheduled_delivery_at || null,
        events: [
          {
            id: crypto.randomUUID(),
            event_type: "route_planned",
            previous_status: existing.status,
            new_status: "scheduled",
            remarks: `Planned on route ${routePlanName} (${routePlanId})`,
            actor_name: actorName,
            created_at: nowIso,
          },
          ...existing.events,
        ],
      };

      await persistEnvelope(serviceClient, updated, { status: "Scheduled" });
      linkedIds.push(existing.id);
    } catch (err) {
      warnings.push(err instanceof Error ? err.message : `Unable to link delivery request ${requestId}.`);
    }
  }

  return { linkedIds, warnings };
}

export async function syncTransportationRequestsOnAssignment(
  serviceClient: SupabaseClient,
  input: {
    routePlanId: string;
    bookingId?: string | null;
    tripId: string;
    driverId: string;
    driverName?: string | null;
    vehicleId: string;
    vehiclePlate?: string | null;
    actorName?: string | null;
    actorId?: string | null;
  }
): Promise<{ syncedIds: string[]; warnings: string[] }> {
  const routePlanId = cleanStr(input.routePlanId, 120);
  const tripId = cleanStr(input.tripId, 120);
  if (!routePlanId || !tripId) return { syncedIds: [], warnings: [] };

  const actorName = cleanStr(input.actorName, 160) || "Dispatcher";
  const driverId = cleanStr(input.driverId, 120);
  const driverName = cleanStr(input.driverName, 160) || null;
  const vehicleId = cleanStr(input.vehicleId, 120);
  const vehiclePlate = cleanStr(input.vehiclePlate, 80) || null;
  const bookingId = cleanStr(input.bookingId, 120) || null;
  const nowIso = new Date().toISOString();
  const warnings: string[] = [];
  const syncedIds: string[] = [];

  const targetIds = new Set<string>();
  const { data: planRow, error: planErr } = await serviceClient
    .from("route_plans")
    .select("id, name, scheduled_at, expected_arrival, route_details")
    .eq("id", routePlanId)
    .maybeSingle();

  if (planErr) {
    warnings.push(`Unable to read linked route plan requests: ${planErr.message}`);
  } else if (planRow?.route_details && typeof planRow.route_details === "object") {
    const details = planRow.route_details as Record<string, unknown>;
    for (const reqId of asStringArray(details.linked_transport_request_ids ?? details.linkedTransportRequestIds)) {
      targetIds.add(reqId);
    }
  }

  let allEnvelopes: IncomingTransportRequest[] = [];
  try {
    allEnvelopes = await listIncomingTransportationRequests(serviceClient);
    for (const req of allEnvelopes) {
      if (req.route_plan_id === routePlanId) {
        targetIds.add(req.id);
      }
    }
  } catch (err) {
    warnings.push(err instanceof Error ? err.message : "Unable to inspect incoming transportation requests.");
  }

  if (!targetIds.size) return { syncedIds: [], warnings };

  const envelopeById = new Map(allEnvelopes.map((req) => [req.id, req]));
  const updatedRequests: IncomingTransportRequest[] = [];

  for (const requestId of targetIds) {
    try {
      const existing = envelopeById.get(requestId) || (await getIncomingTransportationRequestDetail(serviceClient, requestId));
      if (!existing) {
        warnings.push(`Linked delivery request ${requestId} was not found.`);
        continue;
      }
      if (!["approved", "scheduled", "assigned"].includes(existing.status)) {
        warnings.push(`Skipped ${existing.request_reference} (status: ${existing.status}).`);
        continue;
      }

      const updated: IncomingTransportRequest = {
        ...existing,
        status: "assigned",
        route_plan_id: routePlanId,
        booking_id: bookingId || existing.booking_id || null,
        trip_id: tripId,
        assigned_driver_id: driverId || existing.assigned_driver_id || null,
        assigned_driver_name: driverName || existing.assigned_driver_name || null,
        assigned_vehicle_id: vehicleId || existing.assigned_vehicle_id || null,
        assigned_vehicle_plate: vehiclePlate || existing.assigned_vehicle_plate || null,
        scheduled_pickup_at:
          cleanStr(planRow?.scheduled_at, 60) || existing.scheduled_pickup_at || null,
        scheduled_delivery_at:
          cleanStr(planRow?.expected_arrival, 60) || existing.scheduled_delivery_at || null,
        trip_status: "Assigned",
        events: [
          {
            id: crypto.randomUUID(),
            event_type: "assigned",
            previous_status: existing.status,
            new_status: "assigned",
            remarks: `Assigned vehicle ${vehiclePlate || vehicleId} and driver ${driverName || driverId} on trip ${tripId}`,
            actor_name: actorName,
            created_at: nowIso,
          },
          ...existing.events,
        ],
      };

      const persisted = await persistEnvelope(serviceClient, updated, {
        status: "Assigned",
        ...(driverId ? { driver_id: driverId } : {}),
        ...(driverName ? { driver_name: driverName } : {}),
        ...(vehicleId ? { vehicle_id: vehicleId } : {}),
        ...(vehiclePlate ? { vehicle_plate: vehiclePlate } : {}),
      });
      updatedRequests.push(persisted);
      syncedIds.push(persisted.id);
    } catch (err) {
      warnings.push(err instanceof Error ? err.message : `Unable to sync request ${requestId} on assignment.`);
    }
  }

  // Best-effort seed trip_supply_items for Supply Operations manifests without duplicating existing items
  if (updatedRequests.length > 0) {
    try {
      const { data: existingSupplyRows, error: supplyCheckErr } = await serviceClient
        .from("trip_supply_items")
        .select("item_name, delivery_location")
        .eq("trip_id", tripId);

      if (!supplyCheckErr) {
        const existingKeys = new Set(
          (existingSupplyRows || []).map((row) =>
            `${String(row.item_name || "").trim().toLowerCase()}::${String(row.delivery_location || "").trim().toLowerCase()}`
          )
        );
        const rowsToInsert: Array<Record<string, unknown>> = [];
        for (const req of updatedRequests) {
          for (const item of req.items) {
            const dept = item.department || req.receiving_department || req.requesting_department;
            const dest = req.destination_branch || req.delivery_complete_address;
            const key = `${item.item_name.trim().toLowerCase()}::${String(dest || "").trim().toLowerCase()}`;
            if (existingKeys.has(key)) continue;
            existingKeys.add(key);
            rowsToInsert.push({
              trip_id: tripId,
              item_name: item.item_name,
              description: item.item_description || item.item_category,
              quantity: item.quantity,
              unit: item.unit_of_measurement,
              weight_kg: item.total_weight_kg,
              receiving_department: dept,
              delivery_location: dest,
              status: "pending",
              notes: `SC_REQ=${req.request_reference}; SC_ITEM_ID=${item.sc_item_id}`,
              created_by: cleanStr(input.actorId, 80) || null,
            });
          }
        }
        if (rowsToInsert.length > 0) {
          await serviceClient.from("trip_supply_items").insert(rowsToInsert);
        }
      }
    } catch {
      // Non-fatal if trip_supply_items table is absent in a partial schema
    }
  }

  return { syncedIds, warnings };
}

export async function syncTransportationItems(
  context: FtmRequestContext,
  requestReference: string,
  input: {
    action: "pickup" | "deliver" | "cancel" | "return" | "retry_sync";
    sc_status?: "On the Way" | "Picked Up";
    item_ids?: string[];
    delivery_proof_url?: string;
    delivery_proof_notes?: string;
    completion_remarks?: string;
    remarks?: string;
    skipTripUpdate?: boolean;
  }
): Promise<{
  request: IncomingTransportRequest;
  sync_summary: { succeeded: number; already_synced: number; failed: number };
}> {
  const existing = await getIncomingTransportationRequestDetail(context.serviceClient, requestReference);
  if (!existing) throw makeError("Transportation request not found.", 404);

  if (["rejected", "cancelled"].includes(existing.status)) {
    throw makeError(`Cannot update items on a ${existing.status} request.`, 409);
  }

  const actorName = cleanStr(context.profile?.full_name || context.user.email, 160) || "FTM Staff";
  const nowIso = new Date().toISOString();
  const requestedItemIds = Array.isArray(input.item_ids)
    ? [...new Set(input.item_ids.map((id) => String(id).trim()).filter(Boolean))]
    : [];
  const stage3Status: "On the Way" | "Picked Up" =
    input.sc_status === "Picked Up" ? "Picked Up" : "On the Way";

  const updatedItems = existing.items.map((item) => ({ ...item }));
  let updatedRequest: IncomingTransportRequest = { ...existing, items: updatedItems };

  const selectedTargets: Array<{
    item: IncomingTransportItem;
    targetStatus: "On the Way" | "Picked Up" | "Completed" | "Cancelled";
  }> = [];

  if (input.action === "cancel") {
    const candidates = updatedItems.filter((item) =>
      item.ftm_item_status === "pending" &&
      (!requestedItemIds.length || requestedItemIds.includes(item.id) || requestedItemIds.includes(item.sc_item_id))
    );
    if (!candidates.length) throw makeError("Only pending items can be cancelled before pickup. Picked-up items require the return workflow.", 409);
    for (const item of candidates) {
      item.ftm_item_status = "cancelled";
      selectedTargets.push({ item, targetStatus: "Cancelled" });
    }
  } else if (input.action === "return") {
    const candidates = updatedItems.filter((item) =>
      (item.ftm_item_status === "picked_up" || item.ftm_item_status === "returning") &&
      (!requestedItemIds.length || requestedItemIds.includes(item.id) || requestedItemIds.includes(item.sc_item_id))
    );
    const isConfirmedReturn = /return.*confirmed|returned/i.test(String(input.remarks || ""));
    for (const item of candidates) {
      item.ftm_item_status = isConfirmedReturn ? "returned" : "returning";
    }
  } else if (input.action === "pickup") {
    if (!["assigned", "scheduled", "partially_picked_up", "in_transit", "partially_delivered"].includes(existing.status)) {
      throw makeError("Assign a vehicle and driver before confirming cargo pickup.", 409);
    }
    const candidates = updatedItems.filter((item) =>
      requestedItemIds.length ? requestedItemIds.includes(item.id) || requestedItemIds.includes(item.sc_item_id) : item.ftm_item_status === "pending"
    );
    if (candidates.length === 0) {
      throw makeError("Select at least one pending cargo item to pick up.", 400);
    }
    const nonPending = candidates.filter((item) => item.ftm_item_status !== "pending");
    if (nonPending.length > 0) {
      throw makeError(
        `Item(s) ${nonPending.map((i) => i.item_name).join(", ")} have already been picked up (${nonPending[0].ftm_item_status}).`,
        409
      );
    }

    for (const item of candidates) {
      item.ftm_item_status = "picked_up";
      item.picked_up_at = nowIso;
      item.picked_up_by = actorName;
      selectedTargets.push({ item, targetStatus: stage3Status });
    }
  } else if (input.action === "deliver") {
    const candidates = updatedItems.filter((item) =>
      requestedItemIds.length ? requestedItemIds.includes(item.id) || requestedItemIds.includes(item.sc_item_id) : item.ftm_item_status === "picked_up"
    );
    if (candidates.length === 0) {
      throw makeError("Select at least one picked-up cargo item to mark delivered.", 400);
    }
    const notPickedUp = candidates.filter((item) => item.ftm_item_status !== "picked_up");
    if (notPickedUp.length > 0) {
      throw makeError(
        `Cannot mark ${notPickedUp.map((i) => `"${i.item_name}"`).join(", ")} as Completed before pickup confirmation.`,
        409
      );
    }

    for (const item of candidates) {
      item.ftm_item_status = "delivered";
      item.delivered_at = nowIso;
      item.delivered_by = actorName;
      selectedTargets.push({ item, targetStatus: "Completed" });
    }

    if (input.delivery_proof_url !== undefined) {
      updatedRequest.delivery_proof_url = cleanStr(input.delivery_proof_url, 600) || updatedRequest.delivery_proof_url;
    }
    if (input.delivery_proof_notes !== undefined) {
      updatedRequest.delivery_proof_notes = cleanStr(input.delivery_proof_notes, 1000) || updatedRequest.delivery_proof_notes;
    }
    if (input.completion_remarks !== undefined) {
      updatedRequest.completion_remarks = cleanStr(input.completion_remarks, 1000) || updatedRequest.completion_remarks;
    }
  } else {
    // retry_sync: retries only Stage 3 ("On the Way"), Stage 4 ("Completed"), or pre-Stage-3 ("Cancelled").
    const candidates = updatedItems.filter((item) => {
      const needsSync =
        (item.sc_sync_status === "sync_failed" || item.sc_sync_status === "not_synced") &&
        (item.ftm_item_status === "delivered" ||
          item.ftm_item_status === "picked_up" ||
          item.ftm_item_status === "cancelled");
      if (!needsSync) return false;
      if (!requestedItemIds.length) return true;
      return requestedItemIds.includes(item.id) || requestedItemIds.includes(item.sc_item_id);
    });
    if (candidates.length === 0) {
      throw makeError("No failed or unsynced pickup/delivery items found to retry.", 400);
    }
    for (const item of candidates) {
      const targetStatus: "On the Way" | "Picked Up" | "Completed" | "Cancelled" =
        item.ftm_item_status === "delivered"
          ? "Completed"
          : item.ftm_item_status === "cancelled"
            ? "Cancelled"
            : item.sc_reported_status === "Picked Up"
              ? "Picked Up"
              : "On the Way";
      selectedTargets.push({ item, targetStatus });
    }
  }

  // Group by targetStatus and dispatch SC item-level synchronization via Stage 3/4 endpoint
  const byTarget = new Map<"On the Way" | "Picked Up" | "Completed" | "Cancelled", IncomingTransportItem[]>();
  const pickupAcknowledged = (item: IncomingTransportItem) => ["on the way", "picked up", "released", "partially released", "completed"].includes(String(item.sc_reported_status || "").toLowerCase());
  const recoveryPickupIds = new Set<string>();
  for (const entry of selectedTargets) {
    if (input.action === "retry_sync" && existing.source_system === "SUPPLY_CHAIN" && entry.targetStatus === "Completed" && !pickupAcknowledged(entry.item)) {
      recoveryPickupIds.add(entry.item.id);
      byTarget.set("On the Way", [...(byTarget.get("On the Way") || []), entry.item]);
    }
    const arr = byTarget.get(entry.targetStatus) || [];
    arr.push(entry.item);
    byTarget.set(entry.targetStatus, arr);
  }

  let succeeded = 0;
  let alreadySynced = 0;
  let failed = 0;
  const newLogs: TransportItemSyncLogEntry[] = [];

  if (existing.source_system === "SUPPLY_CHAIN") {
    const order = ["On the Way", "Picked Up", "Completed", "Cancelled"];
    for (const [targetStatus, groupItems] of [...byTarget.entries()].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))) {
      const blocked = targetStatus === "Completed" ? groupItems.filter((item) => recoveryPickupIds.has(item.id) && !pickupAcknowledged(item)) : [];
      const eligible = groupItems.filter((item) => !blocked.includes(item));
      const dispatch = eligible.length ? await pushSupplyChainItemStatusUpdates({
        request_reference: existing.request_reference,
        fleet_delivery_id: existing.fleet_delivery_id || existing.request_reference,
        trip_id: existing.trip_id,
        target_status: targetStatus,
        driver_name: existing.assigned_driver_name,
        performed_by: actorName,
        items: eligible.map((i) => ({
          sc_item_id: i.sc_item_id,
          sc_purchase_request_id: i.sc_purchase_request_id,
          sc_request_number: i.sc_request_number,
          sc_item_code: i.sc_item_code,
          item_name: i.item_name,
        })),
        remarks: cleanStr(input.completion_remarks || input.remarks || "", 500),
      }) : { endpoint: newLogs[newLogs.length - 1]?.endpoint || "Supply Chain status endpoint", results: [] as Awaited<ReturnType<typeof pushSupplyChainItemStatusUpdates>>["results"] };
      dispatch.results.push(...blocked.map((item) => ({ sc_item_id: item.sc_item_id, ok: false, sync_result: "failed" as const, http_status: null, reported_status: null, error_message: "Completion was not sent because Supply Chain has not acknowledged pickup. Retry pickup synchronization first." })));

      const resultByScId = new Map(dispatch.results.map((r) => [r.sc_item_id, r]));
      for (const item of groupItems) {
        const res = resultByScId.get(item.sc_item_id)!;
        const previousAttempts = existing.sync_logs.filter(
          (l) => l.sc_item_id === item.sc_item_id && l.target_status === targetStatus
        ).length;

        if (res.ok) {
          if (res.sync_result === "already_synced") alreadySynced++;
          else succeeded++;
          item.sc_sync_status =
            targetStatus === "Completed"
              ? "synced_completed"
              : targetStatus === "On the Way" || targetStatus === "Picked Up"
                ? "synced_on_the_way"
                : "synced_cancelled";
          item.sc_reported_status = res.reported_status || targetStatus;
          item.sc_last_synced_at = nowIso;
          item.sc_last_sync_error = null;
        } else {
          failed++;
          item.sc_sync_status = "sync_failed";
          item.sc_last_synced_at = nowIso;
          item.sc_last_sync_error = res.error_message || "Supply Chain synchronization failed.";
        }

        newLogs.push({
          id: crypto.randomUUID(),
          request_item_id: item.id,
          sc_item_id: item.sc_item_id,
          item_name: item.item_name,
          target_status: targetStatus,
          sync_result: res.sync_result,
          http_status: res.http_status,
          endpoint: dispatch.endpoint,
          stock_changed: res.stock_changed,
          already_deducted: res.already_deducted,
          idempotency_key: `${existing.request_reference}:${item.sc_item_id}:${targetStatus}:v${previousAttempts + 1}`,
          attempt_number: previousAttempts + 1,
          error_message: res.error_message,
          triggered_by_name: actorName,
          created_at: nowIso,
        });
      }
    }
  }

  // Determine aggregate request status strictly from item execution states
  const allCancelled = updatedItems.length > 0 && updatedItems.every((i) => i.ftm_item_status === "cancelled");
  const allReturned = updatedItems.length > 0 && updatedItems.every((i) => i.ftm_item_status === "returned");
  const anyReturning = updatedItems.some((i) => i.ftm_item_status === "returning");
  const allDelivered = updatedItems.length > 0 && updatedItems.every((i) => i.ftm_item_status === "delivered");
  const anyDelivered = updatedItems.some((i) => i.ftm_item_status === "delivered");
  const allPickedOrDelivered = updatedItems.length > 0 && updatedItems.every((i) => i.ftm_item_status === "picked_up" || i.ftm_item_status === "delivered");
  const anyPickedUp = updatedItems.some((i) => i.ftm_item_status === "picked_up");

  let nextStatus: IncomingTransportStatus = existing.status;
  if (allCancelled) {
    nextStatus = "cancelled";
  } else if (allReturned) {
    nextStatus = "returned";
  } else if (anyReturning) {
    nextStatus = "returning";
  } else if (allDelivered) {
    nextStatus = "completed";
    updatedRequest.completed_at = nowIso;
  } else if (anyDelivered) {
    nextStatus = "partially_delivered";
  } else if (allPickedOrDelivered) {
    nextStatus = "in_transit";
  } else if (anyPickedUp) {
    nextStatus = "partially_picked_up";
  }

  // Synchronize linked FTM trip & trip_supply_items
  if (existing.trip_id) {
    const progress = updatedItems.length
      ? Math.round(
          (updatedItems.reduce((sum, i) => sum + (i.ftm_item_status === "delivered" ? 1 : i.ftm_item_status === "picked_up" ? 0.5 : 0), 0) /
            updatedItems.length) *
            100
        )
      : 0;

    if (!input.skipTripUpdate) {
      if (allDelivered) {
        await updateTripStatus(context.serviceClient, existing.trip_id, "Completed", 100, {
          bookingId: existing.id,
        });
        if (existing.assigned_driver_id) {
          await context.serviceClient
            .from("users")
            .update({ dispatch_status: "available" })
            .eq("id", existing.assigned_driver_id);
        }
        updatedRequest.trip_status = "Completed";
      } else if (anyPickedUp || anyDelivered) {
        await updateTripStatus(context.serviceClient, existing.trip_id, "In Transit", Math.max(10, Math.min(95, progress)), {
          pickupStatus: "confirmed",
          bookingId: existing.id,
        });
        updatedRequest.trip_status = "In Transit";
      }
    } else if (allDelivered) {
      if (existing.assigned_driver_id) {
        await context.serviceClient
          .from("users")
          .update({ dispatch_status: "available" })
          .eq("id", existing.assigned_driver_id);
      }
      updatedRequest.trip_status = "Completed";
    }

    const { data: tsiRows } = await context.serviceClient
      .from("trip_supply_items")
      .select("id, notes")
      .eq("trip_id", existing.trip_id);
    if (tsiRows?.length) {
      for (const tsi of tsiRows) {
        const match = updatedItems.find((item) => String(tsi.notes || "").includes(`SC_ITEM_ID=${item.sc_item_id}`));
        if (match && (match.ftm_item_status === "picked_up" || match.ftm_item_status === "delivered")) {
          const tsiStatus = match.ftm_item_status === "delivered" ? "delivered" : "in_transit";
          await context.serviceClient
            .from("trip_supply_items")
            .update({ status: tsiStatus, updated_at: nowIso })
            .eq("id", tsi.id);
        }
      }
    }
  }

  const eventLabel =
    input.action === "pickup"
      ? "items_picked_up"
      : input.action === "deliver"
        ? "items_delivered"
        : input.action === "cancel"
          ? "items_cancelled"
          : input.action === "return"
            ? "items_returning"
            : "sync_retried";

  updatedRequest = {
    ...updatedRequest,
    status: nextStatus,
    items: updatedItems,
    sync_logs: [...newLogs, ...existing.sync_logs].slice(0, 200),
    events: [
      {
        id: crypto.randomUUID(),
        event_type: eventLabel,
        previous_status: existing.status,
        new_status: nextStatus,
        remarks: `${selectedTargets.length} item(s): ${succeeded} synced, ${alreadySynced} already synced, ${failed} failed.${input.completion_remarks ? ` Remarks: ${cleanStr(input.completion_remarks, 250)}` : ""}`,
        actor_name: actorName,
        created_at: nowIso,
      },
      ...existing.events,
    ],
  };

  const saved = await persistEnvelope(
    context.serviceClient,
    updatedRequest,
    input.skipTripUpdate
      ? {}
      : {
          status:
            nextStatus === "completed"
              ? "Completed"
              : nextStatus === "cancelled"
                ? "Cancelled"
                : nextStatus === "returned"
                  ? "Returned"
                  : nextStatus === "in_transit" ||
                      nextStatus === "partially_picked_up" ||
                      nextStatus === "partially_delivered" ||
                      nextStatus === "returning"
                    ? "In Transit"
                    : undefined,
        }
  );

  return {
    request: saved,
    sync_summary: { succeeded, already_synced: alreadySynced, failed },
  };
}

/**
 * Triggers Supply Chain item status synchronization ("On the Way" / "Completed") when
 * a driver or trip endpoint confirms pickup, item-level cargo progress, or trip completion.
 * Failures are persisted as `sync_failed` for Fleet Manager Retry Sync without blocking the trip.
 */
export async function syncTransportRequestFromTrip(
  context: FtmRequestContext,
  bookingId: string | null | undefined,
  action: "pickup" | "deliver" | "cancel" | "return",
  options?: {
    scItemIds?: string[];
    scStatus?: "On the Way" | "Picked Up";
    remarks?: string;
    deliveryProofUrl?: string;
  }
): Promise<{
  synced: boolean;
  sync_summary?: { succeeded: number; already_synced: number; failed: number };
  error?: string;
}> {
  const refId = cleanStr(bookingId, 120);
  if (!refId) return { synced: false };

  try {
    const existing = await getIncomingTransportationRequestDetail(context.serviceClient, refId);
    if (!existing || ["rejected", "cancelled"].includes(existing.status)) {
      return { synced: false };
    }

    const filterIds = Array.isArray(options?.scItemIds)
      ? options.scItemIds.map((id) => String(id).trim()).filter(Boolean)
      : [];

    const eligibleItems = existing.items.filter((item) => {
      const stateMatch =
        action === "pickup" || action === "cancel"
          ? item.ftm_item_status === "pending"
          : action === "return"
            ? item.ftm_item_status === "picked_up" || item.ftm_item_status === "returning"
            : item.ftm_item_status === "picked_up";
      if (!stateMatch) return false;
      if (!filterIds.length) return true;
      return filterIds.includes(item.sc_item_id) || filterIds.includes(item.id);
    });

    if (eligibleItems.length === 0) {
      return { synced: false };
    }

    const res = await syncTransportationItems(context, existing.request_reference, {
      action,
      sc_status: options?.scStatus,
      item_ids: eligibleItems.map((i) => i.id),
      delivery_proof_url: options?.deliveryProofUrl,
      remarks: options?.remarks,
      skipTripUpdate: true,
    });

    return { synced: true, sync_summary: res.sync_summary };
  } catch (err) {
    return {
      synced: false,
      error: err instanceof Error ? err.message : "Unable to sync transportation request from trip.",
    };
  }
}


export interface CreateDepartmentPortalRequestPayload {
  idempotency_key?: string;
  request_type?: string;
  requester_name?: string;
  requester_contact_number?: string;
  request_priority?: string;
  requested_delivery_date?: string;
  preferred_delivery_time?: string;
  purpose_of_transportation?: string;
  external_reference?: string;
  sc_request_id?: string;
  sc_request_number?: string;
  origin_department?: string;
  receiving_department?: string;

  pickup_location_name?: string;
  pickup_complete_address?: string;
  pickup_contact_person?: string;
  pickup_contact_number?: string;
  pickup_instructions?: string;

  destination_branch?: string;
  delivery_complete_address?: string;
  recipient_name?: string;
  recipient_contact_number?: string;
  delivery_instructions?: string;
  delivery_destinations?: Array<{
    id?: string;
    name?: string;
    address?: string;
    recipient_name?: string;
    recipient_contact_number?: string;
    delivery_instructions?: string;
  }>;

  items?: Array<{
    catalog_item_id?: string;
    sc_item_id?: string;
    sc_request_id?: string;
    sc_request_number?: string;
    department?: string;
    item_name?: string;
    item_category?: string;
    item_description?: string;
    quantity?: number;
    unit_of_measurement?: string;
    total_weight_kg?: number;
    length_cm?: number | null;
    width_cm?: number | null;
    height_cm?: number | null;
    dimensions_text?: string;
    handling_requirements?: string[];
  }>;

  preferred_vehicle_type?: string;
  estimated_total_weight_kg?: number;
  total_items_packages?: number;
  special_vehicle_requirements?: string;
  loading_assistance_required?: boolean;
  unloading_assistance_required?: boolean;
  additional_remarks?: string;

  // Guard against department portals attempting to set FTM-only controls
  assigned_vehicle_id?: unknown;
  assigned_driver_id?: unknown;
  route_plan_id?: unknown;
  status?: unknown;
  trip_status?: unknown;
  delivery_proof_url?: unknown;
  completion_remarks?: unknown;
}

export function canBrowseSupplyChainDepartmentRequests(
  portalUser: Pick<DepartmentPortalUser, "role" | "is_supply_chain_department">
): boolean {
  return (
    Boolean(portalUser.is_supply_chain_department) ||
    ["admin", "fleet_manager", "dispatcher"].includes(portalUser.role)
  );
}

const INACTIVE_COMMITMENT_STATUSES = new Set<IncomingTransportStatus>([
  "cancelled",
  "rejected",
  "returned",
  "completed",
]);

export function supplyCommitmentKey(requestRef: string, itemId: string): string {
  return `${cleanStr(requestRef, 120).toLowerCase()}::${cleanStr(itemId, 120).toLowerCase()}`;
}

export function getCommittedSupplyItemQuantity(
  committedMap: Map<string, number>,
  requestId: string | null | undefined,
  requestNumber: string | null | undefined,
  itemId: string
): number {
  const byId = requestId
    ? committedMap.get(`id:${supplyCommitmentKey(requestId, itemId)}`) ?? 0
    : 0;
  const byNum = requestNumber
    ? committedMap.get(`num:${supplyCommitmentKey(requestNumber, itemId)}`) ?? 0
    : 0;
  return Math.max(byId, byNum);
}

export async function computeCommittedSupplyItemQuantities(
  serviceClient: SupabaseClient
): Promise<Map<string, number>> {
  const committed = new Map<string, number>();
  const existing = await listIncomingTransportationRequests(serviceClient);
  for (const req of existing) {
    if (INACTIVE_COMMITMENT_STATUSES.has(req.status)) continue;
    for (const item of req.items) {
      if (item.ftm_item_status === "cancelled" || item.ftm_item_status === "returned") continue;
      const qty = Math.max(0, Number(item.quantity) || 0);
      if (qty <= 0 || !item.sc_item_id) continue;
      const prId = cleanStr(item.sc_purchase_request_id || req.sc_request_id, 120);
      const prNum = cleanStr(item.sc_request_number || req.sc_request_number || req.external_reference, 120);
      if (prId) {
        const k = `id:${supplyCommitmentKey(prId, item.sc_item_id)}`;
        committed.set(k, (committed.get(k) || 0) + qty);
      }
      if (prNum) {
        const k = `num:${supplyCommitmentKey(prNum, item.sc_item_id)}`;
        committed.set(k, (committed.get(k) || 0) + qty);
      }
    }
  }
  return committed;
}

export function assertDepartmentCanAccessRequest(
  portalUser: DepartmentPortalUser,
  req: IncomingTransportRequest
): boolean {
  // FTM administrators and fleet managers monitor and manage requests across all departments.
  if (portalUser.role === "admin" || portalUser.role === "fleet_manager") {
    return true;
  }

  const userDeptNorm = portalUser.department_name.trim().toLowerCase();
  const reqDeptNorm = String(req.requesting_department || "").trim().toLowerCase();

  if (portalUser.is_supply_chain_department) {
    if (req.source_system === "SUPPLY_CHAIN") return true;
    if (req.requester_user_id && req.requester_user_id === portalUser.id) return true;
    if (userDeptNorm && String(req.submitted_by_department || "").trim().toLowerCase() === userDeptNorm) {
      return true;
    }
    if (req.sc_request_id || (Array.isArray(req.items) && req.items.some((item) => Boolean(item.sc_purchase_request_id)))) {
      return true;
    }
  }

  if (Array.isArray(req.source_departments) && req.source_departments.length > 0 && userDeptNorm) {
    if (req.source_departments.some((d) => String(d || "").trim().toLowerCase() === userDeptNorm)) {
      return true;
    }
  }

  if (userDeptNorm && Array.isArray(req.items) && req.items.some((i) => String(i.department || "").trim().toLowerCase() === userDeptNorm)) {
    return true;
  }

  if (portalUser.department_id && req.department_id) {
    if (portalUser.department_id === req.department_id) return true;
    return false;
  }

  if (userDeptNorm && reqDeptNorm && userDeptNorm === reqDeptNorm) {
    return true;
  }

  if (req.requester_user_id && req.requester_user_id === portalUser.id) {
    return !req.department_id || req.department_id === portalUser.department_id;
  }

  return false;
}

export async function createDepartmentPortalDeliveryRequest(
  serviceClient: SupabaseClient,
  portalUser: DepartmentPortalUser,
  payload: CreateDepartmentPortalRequestPayload,
  uploads: IncomingTransportAttachmentUpload[] = []
): Promise<IncomingTransportRequest> {
  if (
    payload.assigned_vehicle_id !== undefined ||
    payload.assigned_driver_id !== undefined ||
    payload.route_plan_id !== undefined ||
    payload.status !== undefined ||
    payload.trip_status !== undefined ||
    payload.delivery_proof_url !== undefined ||
    payload.completion_remarks !== undefined
  ) {
    throw makeError(
      "Vehicle assignment, driver assignment, route planning, trip status, and delivery proof are managed exclusively by FTM.",
      400
    );
  }

  const rawItemsInput = Array.isArray(payload.items) ? payload.items : [];
  const referencedScIds = [
    ...new Set(
      [
        cleanStr(payload.sc_request_id, 120),
        cleanStr(payload.sc_request_number, 120),
        ...rawItemsInput.map((entry) => cleanStr(entry?.sc_request_id || entry?.sc_request_number, 120)),
      ].filter(Boolean)
    ),
  ];

  type ApprovedFeedRequest = Awaited<ReturnType<typeof fetchApprovedSupplyChainRequests>>["requests"][number];
  const approvedRequestsByKey = new Map<string, ApprovedFeedRequest>();
  let committedMap = new Map<string, number>();

  if (referencedScIds.length > 0) {
    const itemPrRefs = [
      ...new Set(
        rawItemsInput
          .map((entry) => cleanStr(entry?.sc_request_id || entry?.sc_request_number, 120))
          .filter(Boolean)
      ),
    ];
    const idArg =
      itemPrRefs.length > 1
        ? ""
        : cleanStr(payload.sc_request_id || payload.sc_request_number, 120) ||
          itemPrRefs[0] ||
          "";
    const feed = await fetchApprovedSupplyChainRequests("", idArg);
    if (!feed.ok) {
      throw makeError(feed.error || "The live Supply Chain request feed is unavailable.", 502);
    }
    for (const row of feed.requests) {
      approvedRequestsByKey.set(row.request_id.toLowerCase(), row);
      approvedRequestsByKey.set(row.request_number.toLowerCase(), row);
    }
    if (!canBrowseSupplyChainDepartmentRequests(portalUser)) {
      const userDeptNorm = portalUser.department_name.trim().toLowerCase();
      for (const ref of referencedScIds) {
        const matched = approvedRequestsByKey.get(ref.toLowerCase());
        if (matched && matched.department.trim().toLowerCase() !== userDeptNorm) {
          throw makeError(
            "You may only select Supply Chain requests belonging to your own department.",
            403
          );
        }
      }
    }
    const missingRef = referencedScIds.find((ref) => !approvedRequestsByKey.has(ref.toLowerCase()));
    if (missingRef) {
      throw makeError(
        `Supply Chain request "${missingRef}" is no longer approved with available stock. Refresh and select an eligible request.`,
        409
      );
    }
    committedMap = await computeCommittedSupplyItemQuantities(serviceClient);
  }

  const primarySourceRequest =
    referencedScIds.length > 0 ? approvedRequestsByKey.get(referencedScIds[0].toLowerCase()) || null : null;

  const requestTypeRaw = (primarySourceRequest
    ? "company_supplies"
    : cleanStr(payload.request_type || "company_supplies", 60)) as DeliveryRequestType;
  if (!REQUEST_TYPE_SET.has(requestTypeRaw)) {
    throw makeError(
      "Select a valid request type: company_supplies, interdepartmental_transfer, warehouse_to_branch, or business_parcel.",
      400
    );
  }

  const requesterName = (
    cleanStr(payload.requester_name, 160) ||
    primarySourceRequest?.requested_by ||
    portalUser.full_name
  ).slice(0, 160);
  const requesterContactNumber =
    cleanStr(payload.requester_contact_number, 60) ||
    cleanStr(primarySourceRequest?.requester_contact, 60) ||
    cleanStr(portalUser.phone || portalUser.email, 60);
  const priorityCandidate = cleanStr(payload.request_priority || primarySourceRequest?.priority || "Normal", 20);
  const normalizedPriority = (
    priorityCandidate
      ? priorityCandidate.charAt(0).toUpperCase() + priorityCandidate.slice(1).toLowerCase()
      : "Normal"
  ) as TransportRequestPriority;
  if (!PRIORITY_SET.has(normalizedPriority)) {
    throw makeError("Request priority must be Low, Normal, High, or Urgent.", 400);
  }

  const requestedDeliveryDate = cleanStr(
    payload.requested_delivery_date || primarySourceRequest?.needed_by_date,
    20
  );
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(requestedDeliveryDate) ||
    !Number.isFinite(Date.parse(`${requestedDeliveryDate}T00:00:00Z`)) ||
    new Date(`${requestedDeliveryDate}T00:00:00Z`).toISOString().slice(0, 10) !== requestedDeliveryDate
  ) {
    throw makeError("Requested delivery date must be a valid YYYY-MM-DD date.", 400);
  }

  const preferredDeliveryTime = cleanStr(payload.preferred_delivery_time, 60);
  const purposeOfTransportation = cleanStr(payload.purpose_of_transportation, 1500);
  if (!requesterName || !requesterContactNumber || !purposeOfTransportation) {
    throw makeError(
      "Requester name, contact number, and purpose of transportation are required.",
      400
    );
  }

  const externalReference =
    cleanStr(payload.external_reference, 120) || primarySourceRequest?.request_number || null;
  const originDepartment =
    cleanStr(payload.origin_department, 120) ||
    primarySourceRequest?.department ||
    portalUser.department_name;
  const receivingDepartment = cleanStr(payload.receiving_department, 120) || null;
  if (requestTypeRaw === "interdepartmental_transfer" && !receivingDepartment) throw makeError("A receiving department is required for transfers.", 400);
  if (uploads.length > 10 || uploads.reduce((sum, file) => sum + file.buffer.byteLength, 0) > 25 * 1024 * 1024) throw makeError("Upload at most 10 attachments totaling 25 MB.", 400);

  const pickupLocationName = cleanStr(payload.pickup_location_name, 200);
  const pickupCompleteAddress = cleanStr(payload.pickup_complete_address, 500);
  const pickupContactPerson = cleanStr(payload.pickup_contact_person, 160);
  const pickupContactNumber = cleanStr(payload.pickup_contact_number, 60);
  const pickupInstructions = cleanStr(payload.pickup_instructions, 1000);
  if (!pickupLocationName || !pickupCompleteAddress || !pickupContactPerson || !pickupContactNumber) {
    throw makeError(
      "Pickup location, complete address, pickup contact person, and pickup contact number are required.",
      400
    );
  }

  const rawDestinations = Array.isArray(payload.delivery_destinations)
    ? payload.delivery_destinations
    : [];
  if (rawDestinations.length > 20) throw makeError("A delivery request supports at most 20 destinations.", 400);
  const normalizedDestinations: DeliveryDestinationStop[] = [];
  for (const dest of rawDestinations) {
    const dName = cleanStr(dest?.name, 200);
    const dAddr = cleanStr(dest?.address, 500);
    const dRecip = cleanStr(dest?.recipient_name, 160);
    const dContact = cleanStr(dest?.recipient_contact_number, 60);
    if (!dName && !dAddr && !dRecip && !dContact) continue;
    if (!dName || !dAddr || !dRecip || !dContact) {
      throw makeError(
        "Each delivery destination must include destination name, complete address, recipient name, and recipient contact number.",
        400
      );
    }
    normalizedDestinations.push({
      id: cleanStr(dest?.id, 80) || crypto.randomUUID(),
      name: dName,
      address: dAddr,
      recipient_name: dRecip,
      recipient_contact_number: dContact,
      delivery_instructions: cleanStr(dest?.delivery_instructions, 1000) || undefined,
      branch_id: cleanStr((dest as Record<string, unknown>)?.branch_id, 120) || null,
      branch_name: cleanStr((dest as Record<string, unknown>)?.branch_name, 200) || null,
      location_id: cleanStr((dest as Record<string, unknown>)?.location_id, 120) || null,
      location_name: cleanStr((dest as Record<string, unknown>)?.location_name, 200) || null,
      latitude: Number.isFinite(Number((dest as Record<string, unknown>)?.latitude)) && (dest as Record<string, unknown>)?.latitude !== null && (dest as Record<string, unknown>)?.latitude !== "" ? Number((dest as Record<string, unknown>)?.latitude) : null,
      longitude: Number.isFinite(Number((dest as Record<string, unknown>)?.longitude)) && (dest as Record<string, unknown>)?.longitude !== null && (dest as Record<string, unknown>)?.longitude !== "" ? Number((dest as Record<string, unknown>)?.longitude) : null,
    });
  }

  const primaryName = cleanStr(payload.destination_branch, 200) || normalizedDestinations[0]?.name || "";
  const primaryAddr = cleanStr(payload.delivery_complete_address, 500) || normalizedDestinations[0]?.address || "";
  const primaryRecipient = cleanStr(payload.recipient_name, 160) || normalizedDestinations[0]?.recipient_name || "";
  const primaryContact =
    cleanStr(payload.recipient_contact_number, 60) ||
    normalizedDestinations[0]?.recipient_contact_number ||
    "";
  const deliveryInstructions = cleanStr(payload.delivery_instructions, 1000);

  if (!primaryName || !primaryAddr || !primaryRecipient || !primaryContact) {
    throw makeError(
      "Delivery destination, complete delivery address, recipient name, and recipient contact number are required.",
      400
    );
  }

  if (normalizedDestinations.length === 0) {
    normalizedDestinations.push({
      id: crypto.randomUUID(),
      name: primaryName,
      address: primaryAddr,
      recipient_name: primaryRecipient,
      recipient_contact_number: primaryContact,
      delivery_instructions: deliveryInstructions || undefined,
    });
  }

  // Airship Express FTM operates in Metro Manila (NCR) only.
  const rawPayloadRecord = payload as unknown as Record<string, unknown>;
  const pickupGeo = isMetroManilaLocation({
    lat: rawPayloadRecord.pickup_lat,
    lng: rawPayloadRecord.pickup_lng,
    address: pickupCompleteAddress,
  });
  if (!pickupGeo.ok) {
    throw makeError(`Pickup location: ${pickupGeo.reason} Airship Express operates in Metro Manila only.`, 400);
  }
  for (const dest of normalizedDestinations) {
    const destGeo = isMetroManilaLocation({
      lat: (dest as { latitude?: unknown }).latitude,
      lng: (dest as { longitude?: unknown }).longitude,
      address: dest.address,
    });
    if (!destGeo.ok) {
      throw makeError(`Delivery destination "${dest.name}": ${destGeo.reason} Airship Express operates in Metro Manila only.`, 400);
    }
  }
  if (primaryAddr && !isMetroManilaLocation({ address: primaryAddr }).ok) {
    throw makeError("Primary delivery address is outside Metro Manila (NCR). Airship Express operates in Metro Manila only.", 400);
  }

  const canonicalize = (value: unknown): unknown => Array.isArray(value) ? value.map(canonicalize) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== "idempotency_key").sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, canonicalize(entry)])) : value;
  const submissionFingerprint = crypto.createHash("sha256").update(JSON.stringify(canonicalize(payload))).digest("hex");
  const idempotencyKey = "portal:" + crypto.createHash("sha256").update(`${portalUser.department_id || portalUser.department_name}:${cleanStr(payload.idempotency_key, 120) || submissionFingerprint}`).digest("hex");
  if (idempotencyKey) {
    const { data: existingIdem } = await serviceClient
      .from("bookings")
      .select("id")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (existingIdem) {
      const existing = await getIncomingTransportationRequestDetail(serviceClient, String(existingIdem.id));
      if (existing && assertDepartmentCanAccessRequest(portalUser, existing)) {
        if (existing.submission_fingerprint && existing.submission_fingerprint !== submissionFingerprint) throw makeError("A submission key cannot be reused for different request details.", 409);
        return existing;
      }
      throw makeError("This submission key is already in use.", 409);
    }
  }

  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  if (rawItems.length === 0 || rawItems.length > 50) {
    throw makeError("Add between 1 and 50 cargo items or parcels.", 400);
  }

  if (referencedScIds.length === 0 && rawItems.some((entry) => cleanStr(entry?.catalog_item_id, 120))) {
    throw makeError(
      "Direct selection from Supply Chain warehouse inventory is disabled. Select an approved Supply Chain request or enter a custom parcel/transfer item.",
      400
    );
  }
  const selectedSourceKeys = new Set<string>();
  const preparedItems: IncomingTransportItem[] = [];
  const nowIso = new Date().toISOString();

  for (let i = 0; i < rawItems.length; i++) {
    const entry = rawItems[i];
    const itemReqRef =
      cleanStr(entry?.sc_request_id || entry?.sc_request_number, 120) ||
      primarySourceRequest?.request_id ||
      "";
    const rowSourceRequest = itemReqRef
      ? approvedRequestsByKey.get(itemReqRef.toLowerCase()) || null
      : null;

    if (referencedScIds.length > 0 && !rowSourceRequest) {
      throw makeError(
        `Cargo item #${i + 1} is missing an eligible Supply Chain request reference. Refresh and select items again.`,
        409
      );
    }

    const sourceItemId = cleanStr(entry?.sc_item_id, 120);
    const sourceItem = rowSourceRequest
      ? rowSourceRequest.items.find((candidate) => candidate.item_id === sourceItemId)
      : undefined;

    if (rowSourceRequest) {
      if (!sourceItem) {
        throw makeError(
          `Supply item #${i + 1} is no longer eligible in Supply Chain request ${rowSourceRequest.request_number}. Refresh and select it again.`,
          409
        );
      }
      const dedupKey = `${rowSourceRequest.request_id.toLowerCase()}::${sourceItem.item_id.toLowerCase()}`;
      if (selectedSourceKeys.has(dedupKey)) {
        throw makeError(
          `Supply item "${sourceItem.item_name}" (${rowSourceRequest.request_number}) appears more than once in this request.`,
          409
        );
      }
      selectedSourceKeys.add(dedupKey);
    }

    const itemName = sourceItem?.item_name || cleanStr(entry?.item_name, 200);
    if (!itemName) {
      throw makeError(`Cargo item #${i + 1} requires an item or parcel name.`, 400);
    }
    const quantity = toNum(entry?.quantity, 0);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw makeError(`Quantity for "${itemName}" must be a positive number.`, 400);
    }

    let selectableQty: number | null = null;
    if (rowSourceRequest && sourceItem) {
      const committed = getCommittedSupplyItemQuantity(
        committedMap,
        rowSourceRequest.request_id,
        rowSourceRequest.request_number,
        sourceItem.item_id
      );
      selectableQty = Math.max(0, sourceItem.available_to_issue - committed);
      if (!Number.isInteger(quantity) || quantity > selectableQty) {
        throw makeError(
          selectableQty === 0
            ? `Item "${itemName}" from ${rowSourceRequest.request_number} has already been queued for FTM delivery (0 ${sourceItem.unit} remaining).`
            : `Quantity for "${itemName}" (${quantity}) exceeds the remaining available quantity (${selectableQty} ${sourceItem.unit} available).`,
          409
        );
      }
    }

    const unit =
      sourceItem?.unit || cleanStr(entry?.unit_of_measurement, 50) || "pcs";
    const totalWeightKg = Math.max(0, toNum(entry?.total_weight_kg, 0));
    const lengthCm = toNullablePositiveNum(entry?.length_cm);
    const widthCm = toNullablePositiveNum(entry?.width_cm);
    const heightCm = toNullablePositiveNum(entry?.height_cm);
    const dimensionsText =
      cleanStr(entry?.dimensions_text, 120) ||
      (lengthCm !== null && widthCm !== null && heightCm !== null
        ? `${lengthCm} x ${widthCm} x ${heightCm} cm`
        : "");
    const handlingReqs = Array.isArray(entry?.handling_requirements)
      ? [...new Set(entry.handling_requirements.map((v) => cleanStr(v, 60)).filter(Boolean))]
      : [];

    const itemUuid = crypto.randomUUID();
    preparedItems.push({
      id: itemUuid,
      sc_item_id:
        sourceItem?.item_id || `DEPT-ITEM-${itemUuid.slice(0, 8).toUpperCase()}`,
      sc_source_type: sourceItem ? "purchase_request_item" : "external",
      sc_purchase_request_id: rowSourceRequest?.request_id || null,
      sc_request_number: rowSourceRequest?.request_number || externalReference,
      sc_item_code: sourceItem?.item_code || null,
      department:
        rowSourceRequest?.department || cleanStr(entry?.department, 120) || originDepartment,
      item_name: itemName,
      item_category:
        sourceItem?.category ||
        cleanStr(entry?.item_category, 100) ||
        (requestTypeRaw === "business_parcel" ? "Business Parcel" : "Company Supplies"),
      item_description:
        sourceItem?.description ||
        cleanStr(entry?.item_description, 1000),
      quantity,
      unit_of_measurement: unit,
      total_weight_kg: Math.round(totalWeightKg * 1000) / 1000,
      length_cm: lengthCm,
      width_cm: widthCm,
      height_cm: heightCm,
      dimensions_text: dimensionsText,
      handling_requirements: handlingReqs,
      requested_qty: sourceItem?.requested_qty ?? null,
      approved_qty: sourceItem?.approved_qty ?? sourceItem?.requested_qty ?? null,
      issued_qty: sourceItem?.issued_qty ?? null,
      remaining_qty: sourceItem?.remaining_qty ?? null,
      in_stock: null,
      available_quantity: selectableQty ?? null,
      storage_location: null,
      ftm_item_status: "pending",
      picked_up_at: null,
      picked_up_by: null,
      delivered_at: null,
      delivered_by: null,
      sc_sync_status: "not_synced",
      sc_reported_status: null,
      sc_last_synced_at: null,
      sc_last_sync_error: null,
    });
  }

  // System ownership & deduplication rule:
  // If external_reference is supplied manually (without item-level SC availability selection),
  // prevent duplicate submissions matching an existing Supply Chain or FTM request.
  if (externalReference && referencedScIds.length === 0) {
    if (portalUser.is_supply_chain_department) {
      await syncIncomingSupplyChainDeliveryRequests(serviceClient).catch(() => null);
    }
    const existingAll = await listIncomingTransportationRequests(serviceClient);
    const refLower = externalReference.toLowerCase();
    const matchedSc = existingAll.find((row) =>
      [row.request_reference, row.fleet_delivery_id, row.sc_request_number, row.sc_request_id, row.external_reference]
        .filter(Boolean)
        .some((candidate) => String(candidate).trim().toLowerCase() === refLower)
    );
    if (matchedSc) {
      if (assertDepartmentCanAccessRequest(portalUser, matchedSc)) {
        throw makeError(
          `Reference "${externalReference}" is already connected to FTM request ${matchedSc.request_reference}. Duplicate submissions are not permitted.`,
          409,
          {
            already_linked_supply_chain: matchedSc.source_system === "SUPPLY_CHAIN",
            duplicate: true,
            existing_request_reference: matchedSc.request_reference,
            request: matchedSc,
          }
        );
      }
      throw makeError(
        `External reference "${externalReference}" is already registered on another request.`,
        409,
        { duplicate: true }
      );
    }
  }

  if (portalUser.is_supply_chain_department && referencedScIds.length === 0) {
    throw makeError(
      "Select at least one approved department supply request from Supply Chain before submitting transportation.",
      400
    );
  }

  for (const upload of uploads) {
    if (!ATTACHMENT_CATEGORIES.has(upload.category)) {
      throw makeError(`Unsupported attachment category: ${upload.category}`, 400);
    }
    if (upload.buffer.byteLength <= 0 || upload.buffer.byteLength > MAX_ATTACHMENT_BYTES) {
      throw makeError(`Attachment "${upload.file_name}" must be between 1 byte and 10 MB.`, 400);
    }
    if (!ALLOWED_ATTACHMENT_MIME.has(upload.content_type)) {
      throw makeError(`Attachment "${upload.file_name}" has unsupported file type (${upload.content_type}).`, 400);
    }
  }

  const couriers = await getAirshipCouriers(serviceClient);
  const airshipCourier = couriers[0];
  const datePart = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date(nowIso)).replaceAll("-", "");
  const requestReference = `DR-${datePart}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

  const computedTotalWeight = preparedItems.reduce((sum, item) => sum + item.total_weight_kg, 0);
  const estimatedWeightKg = Math.max(
    computedTotalWeight,
    toNum(payload.estimated_total_weight_kg, computedTotalWeight)
  );
  const totalPackages = Math.max(
    1,
    Math.trunc(toNum(payload.total_items_packages, preparedItems.length) || preparedItems.length)
  );

  const storedAttachments: IncomingTransportAttachment[] = [];
  if (uploads.length > 0) {
    await ensureAttachmentBucket(serviceClient);
    for (const upload of uploads) {
      const safeName = upload.file_name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-140) || "attachment";
      const storagePath = `${requestReference}/${upload.category}/${crypto.randomUUID()}-${safeName}`;
      const { error: uploadErr } = await serviceClient.storage
        .from(TRANSPORT_ATTACHMENT_BUCKET)
        .upload(storagePath, upload.buffer, {
          contentType: upload.content_type,
          upsert: false,
        });
      if (uploadErr) {
        if (storedAttachments.length > 0) {
          await serviceClient.storage
            .from(TRANSPORT_ATTACHMENT_BUCKET)
            .remove(storedAttachments.map((a) => a.storage_path));
        }
        throw makeError(`Failed to upload attachment "${upload.file_name}": ${uploadErr.message}`, 503);
      }
      storedAttachments.push({
        id: crypto.randomUUID(),
        category: upload.category,
        file_name: safeName,
        content_type: upload.content_type,
        file_size: upload.buffer.byteLength,
        storage_path: storagePath,
        uploaded_by_name: requesterName,
        uploaded_by_system: "DEPARTMENT_PORTAL",
        uploaded_at: nowIso,
      });
    }
  }

  const sourceDepartments = [
    ...new Set(preparedItems.map((i) => cleanStr(i.department, 120)).filter(Boolean)),
  ];
  const sourceRequestIds = [
    ...new Set(preparedItems.map((i) => cleanStr(i.sc_purchase_request_id, 120)).filter(Boolean)),
  ];
  const sourceRequestNumbers = [
    ...new Set(preparedItems.map((i) => cleanStr(i.sc_request_number, 120)).filter(Boolean)),
  ];
  const effectiveOriginDept = sourceDepartments.join(", ") || originDepartment;
  const scRequestNumberJoined = sourceRequestNumbers.join(", ") || externalReference || null;

  const initialEvent: TransportRequestEventEntry = {
    id: crypto.randomUUID(),
    event_type: "submitted",
    previous_status: null,
    new_status: "pending_review",
    remarks: sourceRequestIds.length
      ? `FTM delivery request submitted by ${portalUser.department_name} (${requesterName}) for ${sourceRequestNumbers.join(", ")} (${effectiveOriginDept}).`
      : `Submitted via FTM Delivery Request Portal by ${requesterName} (${portalUser.department_name})`,
    actor_name: requesterName,
    created_at: nowIso,
  };

  const requestRecord: IncomingTransportRequest = {
    delivery_submission_status: sourceRequestIds.length ? "pending" : undefined,
    id: requestReference,
    request_reference: requestReference,
    submission_fingerprint: submissionFingerprint,
    request_type: requestTypeRaw,
    department_id: portalUser.department_id,
    requester_user_id: portalUser.id,
    external_reference: externalReference || scRequestNumberJoined,
    origin_department: effectiveOriginDept,
    receiving_department: receivingDepartment,
    submitted_by_department: portalUser.department_name,
    source_departments: sourceDepartments,
    source_sc_request_ids: sourceRequestIds,
    source_sc_request_numbers: sourceRequestNumbers,
    fleet_delivery_id: null,
    sc_request_id: sourceRequestIds[0] || null,
    sc_request_number: scRequestNumberJoined,
    branch: primaryName,
    delivery_location: primaryAddr,
    idempotency_key: idempotencyKey,
    source_system: "DEPARTMENT_PORTAL",
    requesting_department: effectiveOriginDept,
    requester_name: requesterName,
    requester_contact_number: requesterContactNumber,
    requester_email: portalUser.email,
    request_date: nowIso,
    request_priority: normalizedPriority,
    requested_delivery_date: requestedDeliveryDate,
    preferred_delivery_time: preferredDeliveryTime,
    purpose_of_transportation: purposeOfTransportation,
    pickup_branch_id: cleanStr((payload as Record<string, unknown>).pickup_branch_id, 120) || null,
    pickup_branch_name: cleanStr((payload as Record<string, unknown>).pickup_branch_name, 200) || null,
    pickup_location_id: cleanStr((payload as Record<string, unknown>).pickup_location_id, 120) || null,
    pickup_lat: Number.isFinite(Number((payload as Record<string, unknown>).pickup_lat)) && (payload as Record<string, unknown>).pickup_lat !== null && (payload as Record<string, unknown>).pickup_lat !== "" ? Number((payload as Record<string, unknown>).pickup_lat) : null,
    pickup_lng: Number.isFinite(Number((payload as Record<string, unknown>).pickup_lng)) && (payload as Record<string, unknown>).pickup_lng !== null && (payload as Record<string, unknown>).pickup_lng !== "" ? Number((payload as Record<string, unknown>).pickup_lng) : null,
    pickup_location_name: pickupLocationName,
    pickup_complete_address: pickupCompleteAddress,
    pickup_contact_person: pickupContactPerson,
    pickup_contact_number: pickupContactNumber,
    pickup_instructions: pickupInstructions,
    destination_branch_id: cleanStr((payload as Record<string, unknown>).destination_branch_id, 120) || normalizedDestinations[0]?.branch_id || null,
    destination_location_id: cleanStr((payload as Record<string, unknown>).destination_location_id, 120) || normalizedDestinations[0]?.location_id || null,
    destination_location_name: cleanStr((payload as Record<string, unknown>).destination_location_name, 200) || normalizedDestinations[0]?.location_name || null,
    destination_lat: Number.isFinite(Number((payload as Record<string, unknown>).destination_lat)) && (payload as Record<string, unknown>).destination_lat !== null && (payload as Record<string, unknown>).destination_lat !== "" ? Number((payload as Record<string, unknown>).destination_lat) : (normalizedDestinations[0]?.latitude ?? null),
    destination_lng: Number.isFinite(Number((payload as Record<string, unknown>).destination_lng)) && (payload as Record<string, unknown>).destination_lng !== null && (payload as Record<string, unknown>).destination_lng !== "" ? Number((payload as Record<string, unknown>).destination_lng) : (normalizedDestinations[0]?.longitude ?? null),
    destination_branch: primaryName,
    delivery_complete_address: primaryAddr,
    recipient_name: primaryRecipient,
    recipient_contact_number: primaryContact,
    delivery_instructions: deliveryInstructions,
    delivery_destinations: normalizedDestinations,
    items: preparedItems,
    preferred_vehicle_type: cleanStr(payload.preferred_vehicle_type, 100),
    estimated_total_weight_kg: Math.round(estimatedWeightKg * 1000) / 1000,
    total_items_packages: totalPackages,
    special_vehicle_requirements: cleanStr(payload.special_vehicle_requirements, 500),
    loading_assistance_required: Boolean(payload.loading_assistance_required),
    unloading_assistance_required: Boolean(payload.unloading_assistance_required),
    attachments: storedAttachments,
    requester_confirmed: true,
    requester_confirmed_at: nowIso,
    additional_remarks: cleanStr(payload.additional_remarks, 1000),
    status: "pending_review",
    clarification_message: null,
    clarification_requested_by: null,
    clarification_requested_at: null,
    clarification_response: null,
    clarification_responded_at: null,
    reviewed_by: null,
    reviewed_by_name: null,
    reviewed_at: null,
    review_remarks: null,
    rejection_reason: null,
    assigned_vehicle_id: null,
    assigned_vehicle_plate: null,
    assigned_driver_id: null,
    assigned_driver_name: null,
    route_plan_id: null,
    booking_id: requestReference,
    trip_id: null,
    scheduled_pickup_at: null,
    scheduled_delivery_at: null,
    trip_status: null,
    delivery_proof_url: null,
    delivery_proof_notes: null,
    completion_remarks: null,
    completed_at: null,
    sync_logs: [],
    events: [initialEvent],
    created_at: nowIso,
    updated_at: nowIso,
  };

  const insertBooking = {
    id: requestReference,
    booking_type: DEPARTMENT_PORTAL_BOOKING_TYPE,
    courier: airshipCourier?.name || "Airship Express",
    courier_id: airshipCourier?.id || null,
    customer_name: `${portalUser.department_name} — ${requesterName}`,
    sender_name: pickupContactPerson,
    sender_phone: pickupContactNumber,
    pickup_location: `${pickupLocationName} — ${pickupCompleteAddress}`,
    dropoff_location: primaryAddr !== primaryName ? `${primaryName} — ${primaryAddr}` : primaryName,
    delivery_destinations: normalizedDestinations.map((dest) => ({
      id: dest.id,
      name: dest.name,
      address: dest.address,
      recipient: dest.recipient_name,
      contact: dest.recipient_contact_number,
    })),
    cargo_type: requestTypeRaw === "business_parcel" ? "Business Parcel" : DEPARTMENT_PORTAL_BOOKING_TYPE,
    cargo_description: `${requestReference}: ${preparedItems.map((i) => `${i.item_name} (${i.quantity} ${i.unit_of_measurement})`).join(", ")}`.slice(0, 500),
    cargo_weight: requestRecord.estimated_total_weight_kg,
    total_weight: requestRecord.estimated_total_weight_kg,
    quantity: totalPackages,
    priority: normalizedPriority.toLowerCase(),
    pickup_date: requestedDeliveryDate,
    status: "Pending Review",
    idempotency_key: idempotencyKey,
    special_instructions: serializeEnvelope(requestRecord),
  };

  const { data: created, error: insertError } = await serviceClient
    .from("bookings")
    .insert(insertBooking)
    .select("*")
    .single();

  if (insertError || !created) {
    if (storedAttachments.length > 0) {
      await serviceClient.storage
        .from(TRANSPORT_ATTACHMENT_BUCKET)
        .remove(storedAttachments.map((a) => a.storage_path));
    }
    const isDuplicate = /duplicate|unique|23505/i.test(insertError?.message || "");
    if (/DELIVERY_SLOT_UNAVAILABLE/i.test(insertError?.message || "")) {
      throw makeError("That delivery time was just booked or is no longer available. Choose an available schedule.", 409, { schedule_unavailable: true });
    }
    if (isDuplicate) {
      const { data: winner } = await serviceClient.from("bookings").select("id").eq("idempotency_key", idempotencyKey).maybeSingle();
      if (winner) {
        const existing = await getIncomingTransportationRequestDetail(serviceClient, String(winner.id));
        if (existing && assertDepartmentCanAccessRequest(portalUser, existing)) {
        if (existing.submission_fingerprint && existing.submission_fingerprint !== submissionFingerprint) throw makeError("A submission key cannot be reused for different request details.", 409);
        return existing;
      }
      }
    }
    throw makeError(
      isDuplicate
        ? "A delivery request with this reference or idempotency key already exists."
        : `Unable to save delivery request: ${insertError?.message || "Unknown error"}`,
      isDuplicate ? 409 : 500
    );
  }

  try {
    const { data: managers } = await serviceClient
      .from("users")
      .select("id")
      .in("role", ["admin", "fleet_manager"])
      .eq("is_active", true);
    if (managers?.length) {
      await serviceClient.from("notifications").insert(
        managers.map((m) => ({
          user_id: m.id,
          title: `New Department Delivery Request: ${requestReference}`,
          message: `${portalUser.department_name} (${requesterName}) requested ${normalizedPriority} delivery from ${pickupLocationName} to ${primaryName}.`,
          notification_type: "incoming_transport_request",
          is_read: false,
        }))
      );
    }
  } catch (notifErr) {
    console.warn("Department delivery request notification skipped:", notifErr);
  }

  return (await getIncomingTransportationRequestDetail(serviceClient, requestReference)) || requestRecord;
}

export async function listDepartmentPortalRequests(
  serviceClient: SupabaseClient,
  portalUser: DepartmentPortalUser,
  filters: { status?: string; priority?: string; request_type?: string; search?: string } = {}
) {
  if (portalUser.is_supply_chain_department) {
    await syncIncomingSupplyChainDeliveryRequests(serviceClient).catch(() => null);
  }

  const all = await listIncomingTransportationRequests(serviceClient);
  const scoped = all.filter((req) => assertDepartmentCanAccessRequest(portalUser, req));

  const summary = {
    total: scoped.length,
    pending_review: scoped.filter((r) => ["pending_review", "clarification_requested"].includes(r.status)).length,
    approved: scoped.filter((r) => r.status === "approved").length,
    scheduled: scoped.filter((r) => ["scheduled", "assigned"].includes(r.status)).length,
    active: scoped.filter((r) =>
      ["partially_picked_up", "in_transit", "partially_delivered", "returning"].includes(r.status)
    ).length,
    completed: scoped.filter((r) => r.status === "completed").length,
    rejected_or_cancelled: scoped.filter((r) => ["rejected", "cancelled", "returned"].includes(r.status)).length,
  };

  const statusFilter = cleanStr(filters.status, 40).toLowerCase();
  const priorityFilter = cleanStr(filters.priority, 20).toLowerCase();
  const typeFilter = cleanStr(filters.request_type, 60).toLowerCase();
  const search = cleanStr(filters.search, 160).toLowerCase();

  const requests = scoped.filter((req) => {
    if (statusFilter && statusFilter !== "all" && req.status !== statusFilter) return false;
    if (priorityFilter && priorityFilter !== "all" && req.request_priority.toLowerCase() !== priorityFilter) {
      return false;
    }
    if (typeFilter && typeFilter !== "all" && (req.request_type || "company_supplies") !== typeFilter) {
      return false;
    }
    if (search) {
      const hay = [
        req.request_reference,
        req.external_reference || "",
        req.sc_request_number || "",
        req.purpose_of_transportation,
        req.pickup_location_name,
        req.destination_branch,
        req.recipient_name,
        ...req.items.map((i) => i.item_name),
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  return { requests, summary };
}

export async function requestClarificationOnTransportationRequest(
  context: FtmRequestContext,
  requestReference: string,
  message: string
): Promise<IncomingTransportRequest> {
  const existing = await getIncomingTransportationRequestDetail(context.serviceClient, requestReference);
  if (!existing) throw makeError("Transportation request not found.", 404);

  if (!["pending_review", "clarification_requested", "approved"].includes(existing.status)) {
    throw makeError(
      `Clarification can only be requested before vehicle dispatch (current status: "${existing.status}").`,
      409
    );
  }

  const cleanMsg = cleanStr(message, 1000);
  if (cleanMsg.length < 5) {
    throw makeError("Provide a clarification note of at least 5 characters.", 400);
  }

  const actorName = cleanStr(context.profile?.full_name || context.user.email, 160) || "Fleet Manager";
  const nowIso = new Date().toISOString();

  const updated: IncomingTransportRequest = {
    ...existing,
    status: "clarification_requested",
    clarification_message: cleanMsg,
    clarification_requested_by: actorName,
    clarification_requested_at: nowIso,
    events: [
      {
        id: crypto.randomUUID(),
        event_type: "clarification_requested",
        previous_status: existing.status,
        new_status: "clarification_requested",
        remarks: cleanMsg,
        actor_name: actorName,
        created_at: nowIso,
      },
      ...existing.events,
    ],
  };

  if (existing.requester_user_id) {
    try {
      await context.serviceClient.from("notifications").insert({
        user_id: existing.requester_user_id,
        title: `Clarification Requested: ${existing.request_reference}`,
        message: `${actorName} requested clarification: ${cleanMsg}`,
        notification_type: "transport_clarification_requested",
        is_read: false,
      });
    } catch {
      // Non-fatal
    }
  }

  return persistEnvelope(context.serviceClient, updated, {
    status: "Clarification Requested",
  });
}

export async function respondToClarificationFromPortal(
  serviceClient: SupabaseClient,
  portalUser: DepartmentPortalUser,
  requestReference: string,
  responseText: string
): Promise<IncomingTransportRequest> {
  const existing = await getIncomingTransportationRequestDetail(serviceClient, requestReference);
  if (!existing) throw makeError("Delivery request not found.", 404);
  if (!assertDepartmentCanAccessRequest(portalUser, existing)) {
    throw makeError("Access denied: this request belongs to another department.", 403);
  }
  if (existing.status !== "clarification_requested") {
    throw makeError("Clarification response is only allowed while clarification is requested.", 409);
  }

  const cleanResponse = cleanStr(responseText, 1200);
  if (cleanResponse.length < 3) {
    throw makeError("Enter your clarification details before submitting.", 400);
  }

  const nowIso = new Date().toISOString();
  const updated: IncomingTransportRequest = {
    ...existing,
    status: "pending_review",
    clarification_response: cleanResponse,
    clarification_responded_at: nowIso,
    additional_remarks: existing.additional_remarks
      ? `${existing.additional_remarks}\n[Clarification ${nowIso.slice(0, 10)}]: ${cleanResponse}`
      : `[Clarification]: ${cleanResponse}`,
    events: [
      {
        id: crypto.randomUUID(),
        event_type: "clarification_submitted",
        previous_status: existing.status,
        new_status: "pending_review",
        remarks: cleanResponse,
        actor_name: portalUser.full_name,
        created_at: nowIso,
      },
      ...existing.events,
    ],
  };

  try {
    const { data: managers } = await serviceClient
      .from("users")
      .select("id")
      .in("role", ["admin", "fleet_manager"])
      .eq("is_active", true);
    if (managers?.length) {
      await serviceClient.from("notifications").insert(
        managers.map((m) => ({
          user_id: m.id,
          title: `Clarification Answered: ${existing.request_reference}`,
          message: `${portalUser.department_name} (${portalUser.full_name}) responded: ${cleanResponse}`,
          notification_type: "incoming_transport_request",
          is_read: false,
        }))
      );
    }
  } catch {
    // Non-fatal
  }

  return persistEnvelope(serviceClient, updated, {
    status: "Pending Review",
  });
}

export async function cancelDepartmentPortalRequest(
  serviceClient: SupabaseClient,
  portalUser: DepartmentPortalUser,
  requestReference: string,
  reason: string
): Promise<IncomingTransportRequest> {
  const existing = await getIncomingTransportationRequestDetail(serviceClient, requestReference);
  if (!existing) throw makeError("Delivery request not found.", 404);
  if (!assertDepartmentCanAccessRequest(portalUser, existing)) {
    throw makeError("Access denied: this request belongs to another department.", 403);
  }
  if (!["pending_review", "clarification_requested"].includes(existing.status)) {
    throw makeError(
      `Requests can only be cancelled from the portal before FTM approval or dispatch (current status: "${existing.status}").`,
      409
    );
  }

  if (existing.source_system === "SUPPLY_CHAIN") {
    if (existing.delivery_submission_status && existing.delivery_submission_status !== "acknowledged") throw makeError("Fleet staff must reconcile the pending Supply Chain reservation before cancellation.", 409);
    const result = await syncTransportationItems({ serviceClient, user: { id: portalUser.id, email: portalUser.email, role: portalUser.role, user_metadata: {}, created_at: existing.created_at }, profile: { full_name: portalUser.full_name } }, requestReference, { action: "cancel", remarks: cleanStr(reason, 600) || "Cancelled by requesting department" });
    return result.request;
  }

  const cleanReason = cleanStr(reason, 600) || "Cancelled by requesting department";
  const nowIso = new Date().toISOString();
  const updatedItems = existing.items.map((i) => ({ ...i, ftm_item_status: "cancelled" as const }));

  const updated: IncomingTransportRequest = {
    ...existing,
    status: "cancelled",
    items: updatedItems,
    events: [
      {
        id: crypto.randomUUID(),
        event_type: "cancelled_by_department",
        previous_status: existing.status,
        new_status: "cancelled",
        remarks: cleanReason,
        actor_name: portalUser.full_name,
        created_at: nowIso,
      },
      ...existing.events,
    ],
  };

  return persistEnvelope(serviceClient, updated, {
    status: "Cancelled",
  });
}
