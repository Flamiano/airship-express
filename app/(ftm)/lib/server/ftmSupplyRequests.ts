import "server-only";
import crypto from "node:crypto";
import type { FtmRequestContext } from "./ftmRequestAuth";
import { createFtmSupplyChainClient } from "./ftmSupabase";

export type NormalizedSupplyRequestStatusKey =
  | "draft"
  | "pending_approval"
  | "approved"
  | "processing"
  | "partially_fulfilled"
  | "fulfilled"
  | "rejected";

export interface FtmRequestedSupplyItem {
  id: string;
  request_id: string;
  request_number: string;
  integration_ref: string | null;
  item_code: string | null;
  item_name: string;
  category: string;
  requested_quantity: number;
  approved_quantity: number | null;
  issued_quantity: number;
  unit: string;
  approval_status: string;
  delivery_status: string;
  status_key: NormalizedSupplyRequestStatusKey;
  purpose: string;
  needed_by_date: string | null;
  requested_by: string;
  updated_at: string | null;
}

export interface SupplyRequestLineItem {
  id: string;
  inventory_item_id: string | null;
  item_code: string | null;
  name: string;
  category: string;
  quantity: number;
  approved_quantity: number | null;
  issued_quantity: number;
  deficit_quantity: number;
  unit: string;
  specs: string;
  status: string;
  released_by: string | null;
  released_at: string | null;
  recipient_name: string | null;
  handover_notes: string | null;
}

export interface SupplyRequestRecord {
  id: string;
  request_number: string;
  integration_ref: string | null;
  source_system: "FTM";
  department: string;
  requested_for: string | null;
  requested_by: string;
  requester_position: string | null;
  priority: "Normal" | "Urgent" | "Critical" | string;
  urgency_reason: string | null;
  needed_by_date: string | null;
  purpose: string;
  requester_notes: string | null;
  sc_status: string;
  status_key: NormalizedSupplyRequestStatusKey;
  status_label: string;
  delivery_status: string;
  reviewed_at: string | null;
  completed_at: string | null;
  rejection_reason: string | null;
  items: SupplyRequestLineItem[];
  total_requested_units: number;
  total_approved_units: number;
  total_issued_units: number;
  total_deficit_units: number;
  created_at: string | null;
  updated_at: string | null;
  synced_at: string;
}

export interface CreateSupplyRequestInput {
  items: Array<{
    inventory_item_id?: string | number;
    quantity?: number;
    specs?: string;
  }>;
  purpose?: string;
  priority?: string;
  urgency_reason?: string;
  needed_by_date?: string;
  requester_notes?: string;
  idempotency_key?: string;
}

export interface SupplyRequestServiceError extends Error {
  statusCode: number;
  details?: Record<string, unknown>;
}

const PR_MINIMAL_COLUMNS =
  "id, request_number, department, requested_for, requested_by, requester_position, priority, urgency_reason, needed_by_date, purpose, description, requester_notes, status, reviewed_at, completed_at, rejection_reason, items, created_at, updated_at, delivery_location, branch";

const FTM_OWNERSHIP_FILTER =
  "department.ilike.Fleet%,requested_for.ilike.FTM%,requester_notes.ilike.%[Source: FTM]%";

function makeServiceError(message: string, statusCode: number, details?: Record<string, unknown>): SupplyRequestServiceError {
  const err = new Error(message) as SupplyRequestServiceError;
  err.statusCode = statusCode;
  err.details = details;
  return err;
}

function cleanText(value: unknown, maxLen = 1000): string {
  return String(value ?? "").trim().slice(0, maxLen);
}

function isFtmOwnedPurchaseRequest(row: Record<string, unknown>): boolean {
  const dept = String(row.department || "").trim().toLowerCase();
  const reqFor = String(row.requested_for || "").trim().toUpperCase();
  const meta = extractIntegrationMetadata(row.requester_notes);
  return (
    dept.startsWith("fleet") ||
    reqFor.startsWith("FTM") ||
    meta.sourceSystem?.toUpperCase() === "FTM"
  );
}

function extractIntegrationMetadata(rawNotes: unknown): {
  sourceSystem: string | null;
  integrationRef: string | null;
  idempotencyKey: string | null;
  requesterId: string | null;
  cleanNotes: string | null;
} {
  const text = String(rawNotes ?? "").trim();
  if (!text) {
    return { sourceSystem: null, integrationRef: null, idempotencyKey: null, requesterId: null, cleanNotes: null };
  }

  const sourceMatch = text.match(/\[Source:\s*([^\]]+)\]/i);
  const refMatch = text.match(/\[Ref:\s*([^\]]+)\]/i);
  const idemMatch = text.match(/\[Idempotency:\s*([^\]]+)\]/i);
  const reqIdMatch = text.match(/\[RequesterID:\s*([^\]]+)\]/i);

  const cleaned = text
    .replace(/\[Source:\s*[^\]]+\]/gi, "")
    .replace(/\[Ref:\s*[^\]]+\]/gi, "")
    .replace(/\[Idempotency:\s*[^\]]+\]/gi, "")
    .replace(/\[RequesterID:\s*[^\]]+\]/gi, "")
    .replace(/^\s*[\r\n]+/, "")
    .trim();

  return {
    sourceSystem: sourceMatch ? sourceMatch[1].trim() : null,
    integrationRef: refMatch ? refMatch[1].trim() : null,
    idempotencyKey: idemMatch ? idemMatch[1].trim() : null,
    requesterId: reqIdMatch ? reqIdMatch[1].trim() : null,
    cleanNotes: cleaned || null,
  };
}

function mapSupplyChainStatus(
  rawStatus: unknown,
  items: SupplyRequestLineItem[],
  completedAt: string | null
): { sc_status: string; status_key: NormalizedSupplyRequestStatusKey; status_label: string; delivery_status: string } {
  const scStatus = String(rawStatus || "Pending").trim() || "Pending";
  const lower = scStatus.toLowerCase();

  const totalReq = items.reduce((sum, item) => sum + item.quantity, 0);
  const totalIssued = items.reduce((sum, item) => sum + item.issued_quantity, 0);
  const totalDeficit = items.reduce((sum, item) => sum + item.deficit_quantity, 0);
  const allRejected = items.length > 0 && items.every((item) => item.status.toLowerCase().includes("reject"));

  if (lower.includes("draft")) {
    return { sc_status: scStatus, status_key: "draft", status_label: "Draft", delivery_status: "Pending Review" };
  }

  if (lower.includes("reject") || lower.includes("cancel") || lower.includes("declin") || allRejected) {
    return { sc_status: scStatus, status_key: "rejected", status_label: "Rejected", delivery_status: "Rejected" };
  }

  if (
    lower.includes("partial") ||
    (totalIssued > 0 && (totalDeficit > 0 || totalIssued < totalReq))
  ) {
    return { sc_status: scStatus, status_key: "partially_fulfilled", status_label: "Partially Fulfilled", delivery_status: "Partially Delivered" };
  }

  if (
    lower === "completed" ||
    lower === "fulfilled" ||
    lower === "released" ||
    lower === "delivered" ||
    lower === "received" ||
    Boolean(completedAt)
  ) {
    return { sc_status: scStatus, status_key: "fulfilled", status_label: "Fulfilled", delivery_status: "Delivered" };
  }

  if (
    lower.includes("process") ||
    lower.includes("ordered") ||
    lower.includes("procure") ||
    lower === "po created" ||
    lower === "on the way" ||
    lower === "picked up" ||
    lower === "delivery requested"
  ) {
    return { sc_status: scStatus, status_key: "processing", status_label: "Processing", delivery_status: "In Fulfillment" };
  }

  if (lower.includes("approv")) {
    return { sc_status: scStatus, status_key: "approved", status_label: "Approved", delivery_status: "Approved — Ready for Fulfillment" };
  }

  return { sc_status: scStatus, status_key: "pending_approval", status_label: "Pending Approval", delivery_status: "Pending Review" };
}

function mapSupplyRequestRow(
  row: Record<string, unknown>,
  syncedAt = new Date().toISOString()
): SupplyRequestRecord {
  const rawItems = Array.isArray(row.items)
    ? row.items
    : typeof row.items === "string"
      ? (() => {
          try {
            const parsed = JSON.parse(row.items);
            return Array.isArray(parsed) ? parsed : [];
          } catch {
            return [];
          }
        })()
      : [];

  const meta = extractIntegrationMetadata(row.requester_notes);
  const rawStatus = String(row.status || "Pending");
  const isWholeCompleted = ["completed", "fulfilled", "released", "delivered", "received"].includes(rawStatus.toLowerCase()) || Boolean(row.completed_at);

  const items: SupplyRequestLineItem[] = rawItems.map((entry: Record<string, unknown>, index: number) => {
    const qty = Math.max(0, Number(entry.quantity ?? entry.quantity_requested ?? 0) || 0);
    const issued =
      entry.issued_quantity !== undefined && entry.issued_quantity !== null
        ? Math.max(0, Number(entry.issued_quantity) || 0)
        : isWholeCompleted || entry.is_released === true || entry.is_issued === true
          ? Number(entry.approved_quantity ?? qty) || qty
          : 0;
    const isRejected = String(entry.status || "").toLowerCase().includes("reject");
    const deficit =
      isRejected
        ? 0
        : entry.deficit_quantity !== undefined && entry.deficit_quantity !== null
          ? Math.max(0, Number(entry.deficit_quantity) || 0)
          : Math.max(0, qty - issued);
    const approvedQty =
      entry.approved_quantity !== undefined && entry.approved_quantity !== null
        ? Math.max(0, Number(entry.approved_quantity) || 0)
        : rawStatus.toLowerCase() === "approved"
          ? qty
          : null;

    return {
      id: String(entry.id || entry.item_id || `item-${index + 1}`),
      inventory_item_id:
        entry.inventory_item_id !== undefined && entry.inventory_item_id !== null
          ? String(entry.inventory_item_id)
          : entry.catalog_item_id !== undefined && entry.catalog_item_id !== null
            ? String(entry.catalog_item_id)
            : null,
      item_code: entry.item_code ? String(entry.item_code) : entry.catalog_item_code ? String(entry.catalog_item_code) : null,
      name: String(entry.name || entry.item_name || "Supply Item"),
      category: String(entry.category || "General"),
      quantity: qty,
      approved_quantity: approvedQty,
      issued_quantity: issued,
      deficit_quantity: deficit,
      unit: String(entry.unit || "pcs"),
      specs: String(entry.specs || entry.specifications || entry.remarks || ""),
      status: String(entry.status || rawStatus || "Pending"),
      released_by: entry.released_by ? String(entry.released_by) : null,
      released_at: entry.released_at ? String(entry.released_at) : null,
      recipient_name: entry.recipient_name ? String(entry.recipient_name) : null,
      handover_notes: entry.handover_notes ? String(entry.handover_notes) : null,
    };
  });

  const statusMeta = mapSupplyChainStatus(
    row.status,
    items,
    row.completed_at ? String(row.completed_at) : null
  );

  const totalRequested = items.reduce((sum, item) => sum + item.quantity, 0);
  const totalApproved = items.reduce((sum, item) => sum + (item.approved_quantity ?? 0), 0);
  const totalIssued = items.reduce((sum, item) => sum + item.issued_quantity, 0);
  const totalDeficit = items.reduce((sum, item) => sum + item.deficit_quantity, 0);

  return {
    id: String(row.id),
    request_number: String(row.request_number || `REQ-${String(row.id).slice(0, 8)}`),
    integration_ref: meta.integrationRef,
    source_system: "FTM",
    department: String(row.department || "Fleet"),
    requested_for: row.requested_for ? String(row.requested_for) : null,
    requested_by: String(row.requested_by || "FTM Staff"),
    requester_position: row.requester_position ? String(row.requester_position) : null,
    priority: String(row.priority || "Normal"),
    urgency_reason: row.urgency_reason ? String(row.urgency_reason) : null,
    needed_by_date: row.needed_by_date ? String(row.needed_by_date) : null,
    purpose: String(row.purpose || row.description || ""),
    requester_notes: meta.cleanNotes,
    sc_status: statusMeta.sc_status,
    status_key: statusMeta.status_key,
    status_label: statusMeta.status_label,
    delivery_status: statusMeta.delivery_status,
    reviewed_at: row.reviewed_at ? String(row.reviewed_at) : null,
    completed_at: row.completed_at ? String(row.completed_at) : null,
    rejection_reason: row.rejection_reason ? String(row.rejection_reason) : null,
    items,
    total_requested_units: totalRequested,
    total_approved_units: totalApproved,
    total_issued_units: totalIssued,
    total_deficit_units: totalDeficit,
    created_at: row.created_at ? String(row.created_at) : null,
    updated_at: row.updated_at ? String(row.updated_at) : null,
    synced_at: syncedAt,
  };
}

function getHttpBridgeConfig(): { baseUrl: string; secret: string } | null {
  const baseUrl = (process.env.FTM_SUPPLYCHAIN_API_BASE_URL || "").trim().replace(/\/+$/, "");
  const secret = (process.env.SC_FTM_INTEGRATION_SECRET || "").trim();
  if (!baseUrl || !secret) return null;
  return { baseUrl, secret };
}

async function fetchFromHttpBridge(
  bridge: { baseUrl: string; secret: string },
  path: string,
  init: RequestInit = {}
) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(`${bridge.baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        "x-sc-integration-secret": bridge.secret,
        ...(init.headers || {}),
      },
      cache: "no-store",
      signal: controller.signal,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw makeServiceError(json.message || json.error || `Supply Chain API error (${res.status}).`, res.status, json);
    }
    return json;
  } catch (err) {
    if ((err as SupplyRequestServiceError)?.statusCode) throw err;
    throw makeServiceError("Unable to reach Supply Chain Request Portal API.", 503);
  } finally {
    clearTimeout(timeout);
  }
}

function getSupabaseTransport() {
  try {
    return createFtmSupplyChainClient();
  } catch (err) {
    throw makeServiceError(
      err instanceof Error ? err.message : "Supply Chain connection is not configured.",
      503
    );
  }
}

export async function fetchFtmSupplyRequests(): Promise<{
  requests: SupplyRequestRecord[];
  warnings: string[];
  synced_at: string;
  transport: "http" | "supabase";
}> {
  const syncedAt = new Date().toISOString();
  const bridge = getHttpBridgeConfig();

  if (bridge) {
    const data = await fetchFromHttpBridge(bridge, "/api/request-portal/external?view=requests&source=FTM&department=Fleet");
    const rows = Array.isArray(data.requests) ? (data.requests as Record<string, unknown>[]) : [];
    const requests = rows.filter(isFtmOwnedPurchaseRequest).map((row) => mapSupplyRequestRow(row, syncedAt));
    return { requests, warnings: [], synced_at: syncedAt, transport: "http" };
  }

  const sc = getSupabaseTransport();
  const { data: rows, error } = await sc
    .from("purchase_requests")
    .select(PR_MINIMAL_COLUMNS)
    .or(FTM_OWNERSHIP_FILTER)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    const code = /row-level security|permission denied|not authorized/i.test(error.message) ? 403 : 503;
    throw makeServiceError(`Unable to load Supply Chain requests: ${error.message}`, code);
  }

  const prRows = ((rows || []) as Record<string, unknown>[]).filter(isFtmOwnedPurchaseRequest);
  const requests = prRows.map((row) => mapSupplyRequestRow(row, syncedAt));

  return { requests, warnings: [], synced_at: syncedAt, transport: "supabase" };
}

export async function fetchFtmRequestedSupplyItems(): Promise<{
  items: FtmRequestedSupplyItem[];
  requests: SupplyRequestRecord[];
  warnings: string[];
  synced_at: string;
}> {
  const reqData = await fetchFtmSupplyRequests();
  const items: FtmRequestedSupplyItem[] = [];

  for (const req of reqData.requests) {
    for (const line of req.items) {
      items.push({
        id: `${req.id}:${line.id}`,
        request_id: req.id,
        request_number: req.request_number,
        integration_ref: req.integration_ref,
        item_code: line.item_code,
        item_name: line.name,
        category: line.category,
        requested_quantity: line.quantity,
        approved_quantity: line.approved_quantity,
        issued_quantity: line.issued_quantity,
        unit: line.unit,
        approval_status: req.status_label,
        delivery_status: req.delivery_status,
        status_key: req.status_key,
        purpose: req.purpose,
        needed_by_date: req.needed_by_date,
        requested_by: req.requested_by,
        updated_at: req.updated_at || req.created_at,
      });
    }
  }

  return {
    items,
    requests: reqData.requests,
    warnings: reqData.warnings,
    synced_at: reqData.synced_at,
  };
}

export async function fetchFtmSupplyRequestById(idOrNumber: string): Promise<SupplyRequestRecord | null> {
  const key = idOrNumber.trim();
  if (!key) return null;
  const syncedAt = new Date().toISOString();
  const bridge = getHttpBridgeConfig();

  if (bridge) {
    const param = key.toUpperCase().startsWith("PR-")
      ? `request_number=${encodeURIComponent(key)}`
      : `source=FTM&department=Fleet`;
    const data = await fetchFromHttpBridge(bridge, `/api/request-portal/external?view=requests&${param}`);
    const rows = Array.isArray(data.requests) ? (data.requests as Record<string, unknown>[]) : [];
    const found = rows.find((row) => String(row.id) === key || String(row.request_number) === key);
    if (!found || !isFtmOwnedPurchaseRequest(found)) return null;
    return mapSupplyRequestRow(found, syncedAt);
  }

  const sc = getSupabaseTransport();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key);
  let query = sc.from("purchase_requests").select(PR_MINIMAL_COLUMNS);
  if (isUuid || /^\d+$/.test(key)) {
    query = query.eq("id", key);
  } else {
    query = query.eq("request_number", key);
  }

  const { data: row, error } = await query.maybeSingle();
  if (error) {
    const code = /row-level security|permission denied|not authorized/i.test(error.message) ? 403 : 503;
    throw makeServiceError(`Unable to fetch supply request status: ${error.message}`, code);
  }
  if (!row) return null;

  const recordRow = row as Record<string, unknown>;
  if (!isFtmOwnedPurchaseRequest(recordRow)) return null;

  return mapSupplyRequestRow(recordRow, syncedAt);
}

export async function submitFtmSupplyRequest(
  context: FtmRequestContext,
  input: CreateSupplyRequestInput
): Promise<{
  request: SupplyRequestRecord;
  warnings: string[];
}> {
  const rawItems = Array.isArray(input.items) ? input.items : [];
  if (rawItems.length === 0) {
    throw makeServiceError("Select at least one supply item before submitting.", 400);
  }
  if (rawItems.length > 50) {
    throw makeServiceError("A single supply request can include at most 50 line items.", 400);
  }

  const purpose = cleanText(input.purpose, 1000);
  if (purpose.length < 5) {
    throw makeServiceError("Purpose must be at least 5 characters explaining the operational need.", 400);
  }

  const rawPriority = cleanText(input.priority || "Normal", 20);
  const priority: "Normal" | "Urgent" | "Critical" =
    rawPriority === "Urgent" || rawPriority === "Critical" ? rawPriority : "Normal";
  const urgencyReason = cleanText(input.urgency_reason, 500);
  if (priority !== "Normal" && urgencyReason.length < 3) {
    throw makeServiceError("Urgency reason is required for Urgent or Critical supply requests.", 400);
  }

  const neededByDate = cleanText(input.needed_by_date, 20) || undefined;
  if (neededByDate) {
    const todayStr = new Date().toISOString().split("T")[0];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(neededByDate) || !Number.isFinite(Date.parse(`${neededByDate}T00:00:00Z`))) {
      throw makeServiceError("Needed By Date must be a valid YYYY-MM-DD date.", 400);
    }
    if (neededByDate < todayStr) {
      throw makeServiceError("Needed By Date cannot be in the past.", 400);
    }
  }

  const requesterNotes = cleanText(input.requester_notes, 500);
  const idempotencyKey = cleanText(input.idempotency_key, 80).replace(/[^a-zA-Z0-9_-]/g, "");

  const parsedItems: Array<{ inventory_item_id: string; quantity: number; specs: string }> = [];
  const seenItemIds = new Set<string>();
  for (let i = 0; i < rawItems.length; i++) {
    const item = rawItems[i];
    const itemId = cleanText(item?.inventory_item_id, 80);
    if (!itemId) {
      throw makeServiceError(`Item #${i + 1} is missing its Supply Chain inventory ID.`, 400);
    }
    if (seenItemIds.has(itemId)) {
      throw makeServiceError("Duplicate items must be combined into a single line before submitting.", 400);
    }
    seenItemIds.add(itemId);

    const qty = Number(item?.quantity);
    if (!Number.isInteger(qty) || qty <= 0 || qty > 100000) {
      throw makeServiceError(`Quantity for item #${i + 1} must be a whole number between 1 and 100,000.`, 400);
    }

    parsedItems.push({
      inventory_item_id: itemId,
      quantity: qty,
      specs: cleanText(item?.specs, 300),
    });
  }

  const profileName =
    cleanText(context.profile?.full_name, 160) ||
    cleanText(context.user.user_metadata?.full_name, 160) ||
    cleanText(context.user.email, 160) ||
    "FTM Staff";
  const roleLabel = context.user.role === "admin" ? "Admin (FTM)" : "Fleet Manager (FTM)";
  const requesterEmail = cleanText(context.user.email, 180) || null;
  const integrationRef = `FTM-SR-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

  const bridge = getHttpBridgeConfig();
  if (bridge) {
    const created = await fetchFromHttpBridge(bridge, "/api/request-portal/external", {
      method: "POST",
      body: JSON.stringify({
        items: parsedItems,
        purpose,
        priority,
        urgency_reason: priority !== "Normal" ? urgencyReason : undefined,
        needed_by_date: neededByDate,
        requester_notes: requesterNotes,
        idempotency_key: idempotencyKey || undefined,
        integration_ref: integrationRef,
        requested_by: profileName,
        requester_position: roleLabel,
        requester_contact: requesterEmail,
        requester_id: context.user.id,
        department: "Fleet",
        requested_for: "FTM — Fleet & Transportation Management",
      }),
    });

    const mapped = mapSupplyRequestRow((created.data || {}) as Record<string, unknown>);
    const warnings: string[] = [];
    const { error: ftmNotifErr } = await context.serviceClient.from("notifications").insert({
      user_id: context.user.id,
      title: `Supply Request Submitted: ${mapped.request_number}`,
      message: `Submitted ${mapped.items.length} supply item(s) to Supply Chain (${integrationRef}).`,
      notification_type: "supply_request",
      is_read: false,
    });
    if (ftmNotifErr) {
      warnings.push("Supply request submitted to Supply Chain, but local FTM notification could not be saved.");
    }
    return { request: mapped, warnings };
  }

  const sc = getSupabaseTransport();

  // 1. Verify selected items internally without returning Supply Chain stock counts
  const { data: catalogRows, error: catalogErr } = await sc
    .from("inventory_items")
    .select("id, item_code, item_name, category, unit, current_stock, is_active")
    .in("id", parsedItems.map((entry) => entry.inventory_item_id));

  if (catalogErr) {
    throw makeServiceError(`Unable to verify Supply Chain availability: ${catalogErr.message}`, 503);
  }

  const catalogMap = new Map(
    ((catalogRows || []) as Array<Record<string, unknown>>).map((row) => [String(row.id), row])
  );

  const lineItems: Array<Record<string, unknown>> = [];
  for (const entry of parsedItems) {
    const inv = catalogMap.get(entry.inventory_item_id);
    if (!inv || inv.is_active === false) {
      throw makeServiceError(
        `Selected supply item (${entry.inventory_item_id}) is unavailable in Supply Chain.`,
        400
      );
    }

    const available = Math.max(0, Number(inv.current_stock ?? 0) || 0);
    if (available <= 0) {
      throw makeServiceError(
        `"${String(inv.item_name)}" is currently unavailable in Supply Chain.`,
        409
      );
    }
    if (entry.quantity > available) {
      throw makeServiceError(
        `Requested ${entry.quantity} ${String(inv.unit || "pcs")} of "${String(inv.item_name)}" exceeds the quantity currently eligible for Supply Chain dispatch.`,
        409
      );
    }

    const lineId = crypto.randomUUID();
    lineItems.push({
      id: lineId,
      item_id: lineId,
      inventory_item_id: inv.id,
      item_code: inv.item_code || "",
      name: String(inv.item_name),
      item_name: String(inv.item_name),
      category: String(inv.category || "General"),
      quantity: entry.quantity,
      unit: String(inv.unit || "pcs"),
      specs: entry.specs,
      status: "Pending",
    });
  }

  // 2. Duplicate submission protection (idempotency key + recent identical pending fingerprint)
  const { data: recentFtmRequests, error: recentErr } = await sc
    .from("purchase_requests")
    .select("id, request_number, status, purpose, requester_contact, requester_notes, items, created_at")
    .or(FTM_OWNERSHIP_FILTER)
    .order("created_at", { ascending: false })
    .limit(50);

  if (!recentErr && Array.isArray(recentFtmRequests)) {
    if (idempotencyKey) {
      const idemHit = recentFtmRequests.find((row) =>
        String(row.requester_notes || "").includes(`[Idempotency: ${idempotencyKey}]`)
      );
      if (idemHit) {
        throw makeServiceError(
          `Duplicate submission blocked. Request #${String(idemHit.request_number)} has already been received by Supply Chain.`,
          409,
          { duplicate: true, existing_id: idemHit.id, existing_request_number: idemHit.request_number }
        );
      }
    }

    const nowMs = Date.now();
    const incomingSignature = parsedItems
      .map((i) => `${i.inventory_item_id}:${i.quantity}`)
      .sort()
      .join("|");
    const normalizedPurpose = purpose.toLowerCase().replace(/\s+/g, " ");

    const duplicatePending = recentFtmRequests.find((row) => {
      if (String(row.status || "").toLowerCase() !== "pending") return false;
      const createdAtMs = row.created_at ? new Date(String(row.created_at)).getTime() : 0;
      if (!createdAtMs || nowMs - createdAtMs > 5 * 60 * 1000) return false;
      if (requesterEmail && String(row.requester_contact || "").toLowerCase() !== requesterEmail.toLowerCase()) {
        return false;
      }
      if (String(row.purpose || "").trim().toLowerCase().replace(/\s+/g, " ") !== normalizedPurpose) {
        return false;
      }
      const rowItems = Array.isArray(row.items) ? row.items : [];
      const rowSig = rowItems
        .map((ri: Record<string, unknown>) => `${String(ri.inventory_item_id ?? ri.name)}:${Number(ri.quantity || 0)}`)
        .sort()
        .join("|");
      const fallbackByNameSig = parsedItems
        .map((pi) => `${String(catalogMap.get(pi.inventory_item_id)?.item_name || "")}:${pi.quantity}`)
        .sort()
        .join("|");
      return rowSig === incomingSignature || rowSig === fallbackByNameSig;
    });

    if (duplicatePending) {
      throw makeServiceError(
        `An identical pending request (#${String(duplicatePending.request_number)}) was submitted recently.`,
        409,
        {
          duplicate: true,
          existing_id: duplicatePending.id,
          existing_request_number: duplicatePending.request_number,
        }
      );
    }
  }

  // 3. Insert into Supply Chain `purchase_requests` using its exact schema
  const requestNumber = `PR-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
  const nowIso = new Date().toISOString();
  const tagParts = [`[Source: FTM]`, `[Ref: ${integrationRef}]`];
  if (idempotencyKey) tagParts.push(`[Idempotency: ${idempotencyKey}]`);
  tagParts.push(`[RequesterID: ${context.user.id}]`);
  const taggedNotes = `${tagParts.join(" ")}${requesterNotes ? `\n${requesterNotes}` : ""}`;

  const insertPayload = {
    request_number: requestNumber,
    request_type: "Regular",
    type: "Department Item Request",
    description: purpose,
    purpose,
    requested_by: profileName,
    requester_position: roleLabel,
    requester_contact: requesterEmail,
    department: "Fleet",
    requested_for: "FTM — Fleet & Transportation Management",
    items: lineItems,
    priority,
    needed_by_date: neededByDate || null,
    urgency_reason: priority !== "Normal" ? urgencyReason : null,
    advance_reason: null,
    requester_notes: taggedNotes,
    status: "Pending",
    created_at: nowIso,
    updated_at: nowIso,
  };

  const { data: created, error: insertError } = await sc
    .from("purchase_requests")
    .insert([insertPayload])
    .select(PR_MINIMAL_COLUMNS)
    .single();

  if (insertError || !created) {
    const msg = insertError?.message || "Supply Chain rejected the supply request.";
    const status = /row-level security|permission denied|not authorized/i.test(msg)
      ? 403
      : /duplicate|unique/i.test(msg)
        ? 409
        : 500;
    throw makeServiceError(`Failed to create Supply Chain request: ${msg}`, status);
  }

  const warnings: string[] = [];
  const itemSummary = lineItems
    .map((item) => `${String(item.name)} (${String(item.quantity)} ${String(item.unit)})`)
    .join(", ");

  // Best-effort notifications in Supply Chain and FTM
  const [scNotifRes, ftmNotifRes] = await Promise.all([
    sc.from("notifications").insert({
      creator_name: profileName,
      creator_email: requesterEmail || "ftm@airshipexpress.ph",
      title: `New FTM Supply Request: ${String(created.request_number)}`,
      message: `FTM (${roleLabel}) submitted request ${String(created.request_number)} (${integrationRef}): ${itemSummary.slice(0, 220)}`,
      type: "purchase_request",
      link: `/inventory?tab=requests`,
      role: ["Admin", "Executive"],
      is_read: false,
      po_request_id: String(created.id),
    }),
    context.serviceClient.from("notifications").insert({
      user_id: context.user.id,
      title: `Supply Request Submitted: ${String(created.request_number)}`,
      message: `Sent ${lineItems.length} item(s) to Supply Chain (${integrationRef}) for review.`,
      notification_type: "supply_request",
      is_read: false,
    }),
  ]);

  if (scNotifRes.error) {
    warnings.push(`Supply Chain alert notification skipped: ${scNotifRes.error.message}`);
  }
  if (ftmNotifRes.error) {
    warnings.push(`Local FTM notification skipped: ${ftmNotifRes.error.message}`);
  }

  return {
    request: mapSupplyRequestRow(created as Record<string, unknown>, nowIso),
    warnings,
  };
}
