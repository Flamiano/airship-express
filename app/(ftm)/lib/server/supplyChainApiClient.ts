import "server-only";
import type {
  ApprovedSupplyChainRequest,
  ApprovedSupplyChainRequestItem,
  ScReferenceRequisitionItem,
  ScWarehouseZoneRef,
} from "../incomingTransportTypes";
import { createFtmSupplyChainClient } from "./ftmSupabase";

export interface ApprovedRequestsFetchResult {
  ok: boolean;
  source: "supply_chain_api" | "supply_chain_readonly_bridge";
  apiConfigured: boolean;
  requests: ApprovedSupplyChainRequest[];
  warnings: string[];
  error: string | null;
}

export interface SupplyChainCatalogFetchResult {
  ok: boolean;
  source: "supply_chain_api" | "supply_chain_readonly_bridge";
  apiConfigured: boolean;
  items: ScReferenceRequisitionItem[];
  warnings: string[];
  error: string | null;
}

export interface SupplyChainWarehouseFetchResult {
  warehouses: (ScWarehouseZoneRef & { supervisor?: string | null })[];
  warnings: string[];
}

export interface SupplyChainSyncItemResult {
  sc_item_id: string;
  ok: boolean;
  sync_result: "success" | "already_synced" | "failed";
  http_status: number | null;
  reported_status: string | null;
  error_message: string | null;
  response_payload?: Record<string, unknown>;
  stock_changed?: boolean;
  already_deducted?: boolean;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cleanStr(value: unknown, maxLen = 1000): string {
  return String(value ?? "").trim().slice(0, maxLen);
}

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function resolveSupplyChainEndpoints() {
  const base = (process.env.SC_FLEET_API_BASE_URL || "").trim().replace(/\/+$/, "");
  return {
    approvedRequestsUrl:
      (process.env.SC_ITEMS_API_URL || "").trim() ||
      (base ? `${base}/api/warehousing/fleet/approved-requests` : ""),
    statusUrl:
      (process.env.SC_ITEM_STATUS_API_URL || "").trim() ||
      (base ? `${base}/api/warehousing/fleet/status` : ""),
  };
}

function buildServerAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const apiKey = (process.env.SC_FLEET_API_KEY || "").trim();
  const bearer = (process.env.SC_API_BEARER_TOKEN || "").trim();
  if (apiKey) headers["x-api-key"] = apiKey;
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  return headers;
}

function parsePrItems(raw: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(raw)) {
    return raw.filter((it): it is Record<string, unknown> => Boolean(it && typeof it === "object"));
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((it): it is Record<string, unknown> => Boolean(it && typeof it === "object"))
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

function findInventoryMatch(
  rawItem: Record<string, unknown>,
  catalog: Array<Record<string, unknown>>
): Record<string, unknown> | null {
  const catId = cleanStr(rawItem.catalog_item_id, 120);
  if (catId) {
    const byId = catalog.find((inv) => cleanStr(inv.id, 120) === catId);
    if (byId) return byId;
  }
  const code = cleanStr(rawItem.item_code ?? rawItem.sc_item_code, 120).toLowerCase();
  if (code) {
    const byCode = catalog.find((inv) => cleanStr(inv.item_code, 120).toLowerCase() === code);
    if (byCode) return byCode;
  }
  const name = cleanStr(rawItem.item_name ?? rawItem.name, 200).toLowerCase();
  if (name) {
    const byName = catalog.find((inv) => cleanStr(inv.item_name, 200).toLowerCase() === name);
    if (byName) return byName;
  }
  return null;
}

function normalizeApprovedItem(
  raw: Record<string, unknown>,
  fallbackPr?: Record<string, unknown>
): ApprovedSupplyChainRequestItem | null {
  const itemId = cleanStr(raw.item_id ?? raw.sc_item_id ?? raw.id, 120);
  if (!itemId) return null;

  const requestedQty =
    toFiniteNumber(raw.requested_qty ?? raw.quantity ?? raw.quantity_requested) ?? 1;
  const approvedQty =
    toFiniteNumber(raw.approved_qty ?? raw.approved_quantity) ?? requestedQty;
  const issuedQty = toFiniteNumber(raw.issued_qty ?? raw.issued_quantity) ?? 0;
  const remainingQty =
    toFiniteNumber(raw.remaining_qty ?? raw.remaining_deficit) ??
    Math.max(0, approvedQty - issuedQty);
  const inStock = toFiniteNumber(raw.in_stock ?? raw.stock_on_hand ?? raw.current_stock);
  const explicitAvailable = toFiniteNumber(
    raw.available_to_issue ?? raw.available_quantity ?? raw.eligible_quantity
  );
  const computedAvailable = Math.max(
    0,
    explicitAvailable ?? (inStock == null ? 0 : Math.min(inStock, remainingQty))
  );

  return {
    item_id: itemId,
    catalog_item_id: cleanStr(raw.catalog_item_id ?? raw.sc_item_code, 120) || null,
    item_code: cleanStr(raw.item_code ?? raw.sc_item_code, 120) || null,
    item_name: cleanStr(raw.item_name ?? raw.name ?? raw.product_name, 200) || "Supply Item",
    description:
      cleanStr(
        raw.description ??
          raw.specs ??
          raw.specifications ??
          fallbackPr?.description ??
          fallbackPr?.purpose,
        500
      ) || null,
    unit: cleanStr(raw.unit ?? raw.unit_of_measurement, 50) || "pcs",
    category: cleanStr(raw.category ?? raw.item_category, 100) || null,
    requested_qty: Math.max(0, requestedQty),
    approved_qty: Math.max(0, approvedQty),
    issued_qty: Math.max(0, issuedQty),
    remaining_qty: Math.max(0, remainingQty),
    in_stock: null,
    available_to_issue: computedAvailable,
    item_status: cleanStr(raw.status, 60) || null,
    handling_instructions:
      cleanStr(raw.handling_instructions ?? raw.special_handling ?? raw.handling_notes, 300) || null,
    eligible_for_transport: computedAvailable > 0,
    ineligible_reason: computedAvailable > 0 ? null : "Currently unavailable for dispatch",
  };
}

export function normalizeApprovedRequestRow(
  raw: Record<string, unknown>
): ApprovedSupplyChainRequest | null {
  const requestId = cleanStr(raw.request_id ?? raw.id, 120);
  const requestNumber = cleanStr(raw.request_number ?? raw.sc_request_number ?? requestId, 120);
  if (!requestId && !requestNumber) return null;

  const rawItems = parsePrItems(raw.items);
  const seenItemIds = new Set<string>();
  const items: ApprovedSupplyChainRequestItem[] = [];
  for (const entry of rawItems) {
    const item = normalizeApprovedItem(entry, raw);
    if (!item || seenItemIds.has(item.item_id)) continue;
    seenItemIds.add(item.item_id);
    items.push(item);
  }

  return {
    request_id: requestId || requestNumber,
    request_number: requestNumber || requestId,
    status: cleanStr(raw.status, 80) || "Approved",
    department: cleanStr(raw.department, 120) || "Supply Chain",
    department_ref: cleanStr(raw.department_id ?? raw.department_code ?? raw.department, 120) || null,
    branch: cleanStr(raw.branch, 160) || null,
    pickup_location: cleanStr(raw.pickup_location ?? raw.warehouse_location, 240) || null,
    delivery_location: cleanStr(raw.delivery_location ?? raw.requested_for, 240) || null,
    requested_by: cleanStr(raw.requested_by, 160) || null,
    requester_contact: cleanStr(raw.requester_contact, 80) || null,
    requested_for: cleanStr(raw.requested_for, 160) || null,
    priority: cleanStr(raw.priority, 40) || null,
    needed_by_date: cleanStr(raw.needed_by_date, 40) || null,
    purpose: cleanStr(raw.purpose, 500) || null,
    description: cleanStr(raw.description, 500) || null,
    requester_notes: cleanStr(raw.requester_notes, 800) || null,
    admin_notes: null,
    reviewed_by: null,
    reviewed_at: cleanStr(raw.reviewed_at, 60) || null,
    urgency_reason: cleanStr(raw.urgency_reason, 400) || null,
    rejection_reason: cleanStr(raw.rejection_reason, 400) || null,
    partially_available:
      Boolean(raw.partially_available) ||
      items.some((item) => item.available_to_issue < item.remaining_qty),
    created_at: cleanStr(raw.created_at, 60) || null,
    eligible_for_transport: raw.eligible_for_transport !== false,
    eligibility_reason: cleanStr(raw.eligibility_reason, 200) || null,
    items,
  };
}

export function parseApprovedRequestsApiPayload(
  body: Record<string, unknown>
): ApprovedSupplyChainRequest[] | null {
  const candidates = Array.isArray(body.data)
    ? (body.data as Array<Record<string, unknown>>)
    : Array.isArray(body.requests)
      ? (body.requests as Array<Record<string, unknown>>)
      : Array.isArray(body)
        ? (body as unknown as Array<Record<string, unknown>>)
        : null;
  if (!candidates) return null;

  const grouped: ApprovedSupplyChainRequest[] = [];
  for (const entry of candidates) {
    if (!entry || typeof entry !== "object") continue;
    const norm = normalizeApprovedRequestRow(entry);
    if (norm) norm.items = norm.items.filter((item) => item.available_to_issue > 0);
    if (norm && norm.items.length > 0) {
      grouped.push(norm);
    }
  }
  return grouped;
}

function matchesApprovedRequestQuery(req: ApprovedSupplyChainRequest, query: string): boolean {
  const term = query.trim().toLowerCase();
  if (!term) return true;
  const hay = [
    req.request_number,
    req.request_id,
    req.department,
    req.branch || "",
    req.delivery_location || "",
    req.requested_by || "",
    req.purpose || "",
    ...req.items.map((i) => `${i.item_id} ${i.item_code || ""} ${i.item_name} ${i.category || ""}`),
  ]
    .join(" ")
    .toLowerCase();
  return hay.includes(term);
}

/**
 * Stage 1 (Warehousing-Fleet-API-Guide.pdf):
 * Retrieves approved Supply Chain requests strictly read-only via
 * GET /api/warehousing/fleet/approved-requests with `x-api-key`.
 * This read never reserves stock; reservation requires the explicit Stage 2 submit action.
 */
export async function fetchApprovedSupplyChainRequests(
  query = "",
  idFilter = ""
): Promise<ApprovedRequestsFetchResult> {
  const { approvedRequestsUrl } = resolveSupplyChainEndpoints();

  if (approvedRequestsUrl) {
    const headers = buildServerAuthHeaders();
    if (!headers["x-api-key"]) {
      return {
        ok: false,
        source: "supply_chain_api",
        apiConfigured: false,
        requests: [],
        warnings: ["SC_FLEET_API_KEY is missing from the FTM server environment."],
        error: "SC_FLEET_API_KEY is missing from the FTM server environment.",
      };
    }

    try {
      const targetUrl = new URL(approvedRequestsUrl);
      if (query.trim()) targetUrl.searchParams.set("q", query.trim());
      if (idFilter.trim()) targetUrl.searchParams.set("id", idFilter.trim());

      const response = await fetch(targetUrl.toString(), {
        method: "GET",
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });

      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok || body.success === false) {
        const message =
          cleanStr(body.message || body.error, 400) ||
          `Supply Chain approved-requests API returned HTTP ${response.status}.`;
        return {
          ok: false,
          source: "supply_chain_api",
          apiConfigured: true,
          requests: [],
          warnings: [message],
          error: message,
        };
      }

      const parsed = parseApprovedRequestsApiPayload(body);
      if (!parsed) {
        const message =
          "Supply Chain approved-requests API returned an unexpected payload shape (expected { success, count, data }).";
        return {
          ok: false,
          source: "supply_chain_api",
          apiConfigured: true,
          requests: [],
          warnings: [message],
          error: message,
        };
      }

      const filtered = parsed.filter((req) => (!query.trim() || matchesApprovedRequestQuery(req, query)) &&
        (!idFilter.trim() || [req.request_id, req.request_number].some((id) => id.toLowerCase() === idFilter.trim().toLowerCase())));

      return {
        ok: true,
        source: "supply_chain_api",
        apiConfigured: true,
        requests: filtered,
        warnings: Array.isArray(body.warnings) ? body.warnings.map(String) : [],
        error: null,
      };
    } catch (err) {
      const message =
        err instanceof Error
          ? `Unable to reach Supply Chain approved-requests API: ${err.message}`
          : "Unable to reach Supply Chain approved-requests API.";
      return {
        ok: false,
        source: "supply_chain_api",
        apiConfigured: true,
        requests: [],
        warnings: [message],
        error: message,
      };
    }
  }

  // Strictly read-only fallback while SC_FLEET_API_BASE_URL is unset on the FTM server
  let sc;
  try {
    sc = createFtmSupplyChainClient();
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Supply Chain API URL and read client are not configured.";
    return {
      ok: false,
      source: "supply_chain_readonly_bridge",
      apiConfigured: false,
      requests: [],
      warnings: [message],
      error: message,
    };
  }

  const [{ data: prRows, error: prErr }, { data: invRows }] = await Promise.all([
    sc
      .from("purchase_requests")
      .select(
        "id, request_number, status, department, branch, delivery_location, requested_by, requested_for, priority, needed_by_date, purpose, description, requester_notes, reviewed_at, urgency_reason, rejection_reason, items, stock_deducted, fleet_delivery_id, created_at"
      )
      .in("status", ["Approved", "Partially Released"])
      .order("created_at", { ascending: false })
      .limit(120),
    sc
      .from("inventory_items")
      .select("id, item_code, item_name, category, unit, description, current_stock, status")
      .limit(1000),
  ]);

  if (prErr) {
    const message = `Supply Chain approved requests lookup failed: ${prErr.message}`;
    return {
      ok: false,
      source: "supply_chain_readonly_bridge",
      apiConfigured: false,
      requests: [],
      warnings: [message],
      error: message,
    };
  }

  const catalog = Array.isArray(invRows) ? (invRows as Array<Record<string, unknown>>) : [];
  const requests: ApprovedSupplyChainRequest[] = [];
  for (const pr of (prRows || []) as Array<Record<string, unknown>>) {
    if (pr.stock_deducted === true || pr.fleet_delivery_id) continue;
    if (idFilter.trim()) {
      const idTerm = idFilter.trim().toLowerCase();
      if (
        String(pr.id || "").toLowerCase() !== idTerm &&
        String(pr.request_number || "").toLowerCase() !== idTerm
      ) {
        continue;
      }
    }

    const rawItems = parsePrItems(pr.items);
    const approvedItems: ApprovedSupplyChainRequestItem[] = [];
    let hadUnavailableOrPartialItem = false;
    for (const rawItem of rawItems) {
      const st = String(rawItem?.status || "").trim().toLowerCase();
      if (
        rawItem?.is_rejected === true ||
        Boolean(rawItem?.fleet_delivery_id) ||
        st === "rejected" ||
        st === "pending" ||
        st === "delivery requested" ||
        st === "on the way" ||
        st === "picked up" ||
        st === "released" ||
        st === "delivered"
      ) {
        if (st === "delivery requested" || st === "on the way" || st === "picked up") {
          hadUnavailableOrPartialItem = true;
        }
        continue;
      }

      const inv = findInventoryMatch(rawItem, catalog);
      const reqQty = toFiniteNumber(rawItem.requested_qty ?? rawItem.quantity ?? rawItem.quantity_requested) ?? 1;
      const appQty = toFiniteNumber(rawItem.approved_qty ?? rawItem.approved_quantity) ?? reqQty;
      const issuedQty = toFiniteNumber(rawItem.issued_qty ?? rawItem.issued_quantity) ?? 0;
      const remainingQty = Math.max(0, appQty - issuedQty);
      const invStock = inv ? toFiniteNumber(inv.current_stock) : null;
      const fallbackStock = toFiniteNumber(rawItem.in_stock ?? rawItem.stock_on_hand ?? rawItem.current_stock);
      const effectiveStock = invStock ?? fallbackStock ?? remainingQty;
      const availableToIssue = Math.max(0, Math.min(effectiveStock, remainingQty));
      if (availableToIssue < remainingQty) hadUnavailableOrPartialItem = true;

      const normItem = normalizeApprovedItem(
        {
          ...rawItem,
          catalog_item_id: rawItem.catalog_item_id ?? inv?.id ?? null,
          item_code: rawItem.item_code ?? inv?.item_code ?? null,
          item_name: inv?.item_name ?? rawItem.item_name ?? rawItem.name,
          description: rawItem.description ?? rawItem.specs ?? inv?.description ?? null,
          unit: inv?.unit ?? rawItem.unit ?? "pcs",
          category: inv?.category ?? rawItem.category ?? null,
          requested_qty: reqQty,
          approved_qty: appQty,
          issued_qty: issuedQty,
          remaining_qty: remainingQty,
          in_stock: invStock ?? fallbackStock,
          available_to_issue: availableToIssue,
        },
        pr
      );
      if (normItem && normItem.available_to_issue > 0) {
        approvedItems.push(normItem);
      } else {
        hadUnavailableOrPartialItem = true;
      }
    }

    if (approvedItems.length === 0) continue;

    const req = normalizeApprovedRequestRow({
      ...pr,
      partially_available:
        hadUnavailableOrPartialItem ||
        approvedItems.some((item) => item.available_to_issue < item.remaining_qty),
      eligible_for_transport: true,
      eligibility_reason: null,
      items: approvedItems,
    });
    if (req && matchesApprovedRequestQuery(req, query)) {
      requests.push(req);
    }
  }

  return {
    ok: true,
    source: "supply_chain_readonly_bridge",
    apiConfigured: false,
    requests,
    warnings: [
      "SC_FLEET_API_BASE_URL is not configured yet; showing read-only approved Supply Chain requisitions.",
    ],
    error: null,
  };
}

/**
 * Strictly read-only reference list of non-eligible Supply Chain department requests
 * (Pending approval, Rejected, Completed, Released, Already in Fleet Delivery, or 0 stock)
 * so Supply Chain personnel have full context without allowing selection.
 */
export async function fetchSupplyChainReferenceRequests(
  query = ""
): Promise<ApprovedSupplyChainRequest[]> {
  let sc;
  try {
    sc = createFtmSupplyChainClient();
  } catch {
    return [];
  }

  try {
    const [{ data: prRows, error: prErr }, { data: invRows }] = await Promise.all([
      sc
        .from("purchase_requests")
        .select(
          "id, request_number, status, department, branch, delivery_location, requested_by, requested_for, priority, needed_by_date, purpose, description, requester_notes, reviewed_at, urgency_reason, rejection_reason, items, stock_deducted, fleet_delivery_id, created_at"
        )
        .order("created_at", { ascending: false })
        .limit(80),
      sc
        .from("inventory_items")
        .select("id, item_code, item_name, category, unit, description, current_stock, status")
        .limit(1000),
    ]);
    if (prErr || !Array.isArray(prRows)) return [];

    const catalog = Array.isArray(invRows) ? (invRows as Array<Record<string, unknown>>) : [];
    const results: ApprovedSupplyChainRequest[] = [];

    for (const pr of prRows as Array<Record<string, unknown>>) {
      const prStatus = cleanStr(pr.status, 80) || "Pending";
      const stLower = prStatus.toLowerCase();
      const rawItems = parsePrItems(pr.items);
      if (rawItems.length === 0) continue;

      let eligibilityReason = "";
      if (stLower === "pending" || stLower === "pending review") {
        eligibilityReason = "Pending Supply Chain approval — cannot be selected";
      } else if (stLower === "rejected" || stLower === "cancelled" || stLower === "canceled") {
        eligibilityReason = `Status "${prStatus}" — not eligible for delivery`;
      } else if (pr.stock_deducted === true || pr.fleet_delivery_id || ["delivery requested", "on the way", "picked up"].includes(stLower)) {
        eligibilityReason = "Already dispatched / in Fleet delivery";
      } else if (["completed", "released", "delivered"].includes(stLower)) {
        eligibilityReason = "Already fulfilled / released";
      } else {
        eligibilityReason = "No available approved stock to transport";
      }

      const refItems: ApprovedSupplyChainRequestItem[] = [];
      for (const rawItem of rawItems) {
        const inv = findInventoryMatch(rawItem, catalog);
        const itemSt = cleanStr(rawItem.status, 60) || prStatus;
        const reqQty = toFiniteNumber(rawItem.requested_qty ?? rawItem.quantity ?? rawItem.quantity_requested) ?? 1;
        const appQty = toFiniteNumber(rawItem.approved_qty ?? rawItem.approved_quantity) ?? (stLower === "pending" ? 0 : reqQty);
        const issuedQty = toFiniteNumber(rawItem.issued_qty ?? rawItem.issued_quantity) ?? 0;
        const remainingQty = Math.max(0, appQty - issuedQty);
        const inStock = inv ? toFiniteNumber(inv.current_stock) : null;
        const norm = normalizeApprovedItem(
          {
            ...rawItem,
            catalog_item_id: rawItem.catalog_item_id ?? inv?.id ?? null,
            item_code: rawItem.item_code ?? inv?.item_code ?? null,
            item_name: inv?.item_name ?? rawItem.item_name ?? rawItem.name,
            description: rawItem.description ?? rawItem.specs ?? inv?.description ?? null,
            unit: inv?.unit ?? rawItem.unit ?? "pcs",
            category: inv?.category ?? rawItem.category ?? null,
            requested_qty: reqQty,
            approved_qty: appQty,
            issued_qty: issuedQty,
            remaining_qty: remainingQty,
            in_stock: inStock,
            available_to_issue: 0,
            status: itemSt,
          },
          pr
        );
        if (norm) {
          norm.eligible_for_transport = false;
          norm.selectable_qty = 0;
          norm.ineligible_reason = eligibilityReason;
          refItems.push(norm);
        }
      }
      if (refItems.length === 0) continue;

      const req = normalizeApprovedRequestRow({
        ...pr,
        eligible_for_transport: false,
        eligibility_reason: eligibilityReason,
        items: refItems,
      });
      if (req && matchesApprovedRequestQuery(req, query)) {
        results.push(req);
      }
    }

    return results;
  } catch {
    return [];
  }
}

/**
 * Flattened view over Stage 1 GET /api/warehousing/fleet/approved-requests.
 */
export async function fetchSupplyChainItemsCatalog(
  query = ""
): Promise<SupplyChainCatalogFetchResult> {
  const res = await fetchApprovedSupplyChainRequests(query);
  const items: ScReferenceRequisitionItem[] = [];
  for (const pr of res.requests) {
    for (const item of pr.items) {
      items.push({
        sc_item_id: item.item_id,
        sc_purchase_request_id: pr.request_id,
        sc_request_number: pr.request_number,
        sc_item_code: item.item_code,
        item_name: item.item_name,
        category: item.category || "Supplies",
        quantity: Math.max(1, item.available_to_issue || item.remaining_qty || item.requested_qty),
        available_quantity: item.available_to_issue,
        stock_on_hand: null,
        storage_location: pr.delivery_location,
        unit: item.unit,
        specs: item.description || pr.purpose || "",
        current_status: pr.status,
        department: pr.department,
        requested_by: pr.requested_by,
        branch: pr.branch,
        delivery_location: pr.delivery_location,
      });
    }
  }
  return {
    ok: res.ok,
    source: res.source,
    apiConfigured: res.apiConfigured,
    items,
    warnings: res.warnings,
    error: res.error,
  };
}

/**
 * Supply Chain warehouse storage zones and internal supervisor directories are restricted to Supply Chain.
 */
export async function fetchSupplyChainWarehouseLocations(): Promise<SupplyChainWarehouseFetchResult> {
  return { warehouses: [], warnings: [] };
}

function groupItemsByPurchaseRequest<
  T extends { sc_item_id: string; sc_purchase_request_id?: string | null; sc_request_number?: string | null }
>(items: T[], fallbackKey: string) {
  const groups = new Map<
    string,
    { request_id: string | null; request_number: string | null; items: T[] }
  >();
  for (const item of items) {
    const prId = cleanStr(item.sc_purchase_request_id, 120) || null;
    const prNum = cleanStr(item.sc_request_number, 120) || null;
    const key = prNum || prId || fallbackKey;
    const existing = groups.get(key) || {
      request_id: prId,
      request_number: prNum,
      items: [],
    };
    existing.items.push(item);
    groups.set(key, existing);
  }
  return groups;
}

/**
 * Stage 3 ("On the Way" / "Picked Up"), Stage 4 ("Completed" -> "Released"),
 * and pre-Stage-3 Cancellation ("Cancelled"):
 * Posts to Supply Chain POST /api/warehousing/fleet/status using server-only `x-api-key`.
 * This status update never writes Supply Chain tables or creates a new delivery reservation.
 */
export async function pushSupplyChainItemStatusUpdates(params: {
  request_reference: string;
  fleet_delivery_id?: string | null;
  trip_id: string | null;
  target_status: "On the Way" | "Picked Up" | "Completed" | "Cancelled";
  driver_name?: string | null;
  performed_by?: string | null;
  items: Array<{
    sc_item_id: string;
    sc_purchase_request_id?: string | null;
    sc_request_number?: string | null;
    sc_item_code?: string | null;
    item_name: string;
  }>;
  remarks: string;
}): Promise<{ endpoint: string; results: SupplyChainSyncItemResult[] }> {
  const { statusUrl } = resolveSupplyChainEndpoints();
  const fleetDeliveryId = cleanStr(params.fleet_delivery_id || params.request_reference, 120);

  if (!statusUrl) {
    return {
      endpoint: "SC_FLEET_API_BASE_URL/api/warehousing/fleet/status (unconfigured)",
      results: params.items.map((item) => ({
        sc_item_id: item.sc_item_id,
        ok: false,
        sync_result: "failed",
        http_status: 503,
        reported_status: null,
        error_message:
          "Supply Chain status API (/api/warehousing/fleet/status) is not configured yet. Set SC_FLEET_API_BASE_URL or SC_ITEM_STATUS_API_URL, then retry sync.",
      })),
    };
  }

  const headers = buildServerAuthHeaders();
  if (!headers["x-api-key"]) {
    return {
      endpoint: statusUrl,
      results: params.items.map((item) => ({
        sc_item_id: item.sc_item_id,
        ok: false,
        sync_result: "failed",
        http_status: 503,
        reported_status: null,
        error_message: "SC_FLEET_API_KEY is missing from the FTM server environment.",
      })),
    };
  }

  const groups = groupItemsByPurchaseRequest(params.items, fleetDeliveryId);
  const resultMap = new Map<string, SupplyChainSyncItemResult>();

  for (const group of groups.values()) {
    const requestBody: Record<string, unknown> = {
      fleet_delivery_id: fleetDeliveryId,
      status: params.target_status,
      performed_by: params.performed_by || undefined,
      driver_name: params.driver_name || undefined,
      notes: params.remarks || undefined,
      items: group.items.map((i) => ({
        item_id: i.sc_item_id,
        ...(i.sc_item_code ? { item_code: i.sc_item_code } : {}),
      })),
    };
    if (group.request_id && UUID_REGEX.test(group.request_id) && group.request_id !== group.items[0]?.sc_item_id) {
      requestBody.request_id = group.request_id;
    }
    if (group.request_number) {
      requestBody.request_number = group.request_number;
    }

    try {
      const response = await fetch(statusUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(requestBody),
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      });

      const json = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        success?: boolean;
        message?: string;
        error?: string;
        status?: string;
        stock_changed?: boolean;
        already_synced?: boolean;
        already_deducted?: boolean;
        already_completed?: boolean;
        data?: {
          status?: string;
          delivery_status?: string;
          request_number?: string;
          items?: Array<Record<string, unknown>>;
        };
        results?: Array<
          Partial<SupplyChainSyncItemResult> & {
            item_id?: string;
            status?: string | null;
            error?: string | null;
            already_synced?: boolean;
            success?: boolean;
            stock_changed?: boolean;
            already_deducted?: boolean;
          }
        >;
      };

      const defaultReported =
        params.target_status === "Completed"
          ? "Released"
          : params.target_status === "Cancelled"
            ? "Approved"
            : params.target_status;

      const acknowledged = response.ok && json.ok !== false && json.success !== false && (json.ok === true || json.success === true);
      const stockViolation = params.target_status === "Completed" && json.stock_changed === true;
      const reportedFor = (itemId: string, value?: string | null) => {
        const returned = json.data?.items?.find((item) => [item.id, item.item_id, item.sc_item_id].some((id) => String(id || "") === itemId));
        const reported = cleanStr(returned?.status || value || json.data?.delivery_status || json.status || defaultReported, 80);
        return params.target_status === "Completed" && /^completed$/i.test(reported) ? "Released"
          : params.target_status === "Cancelled" && /^cancelled$/i.test(reported) ? "Approved" : reported;
      };
      if (Array.isArray(json.results)) {
        const byId = new Map(
          json.results.map((r) => [String(r.sc_item_id || r.item_id || ""), r])
        );
        for (const item of group.items) {
          const entry = byId.get(item.sc_item_id);
          if (!entry) {
            resultMap.set(item.sc_item_id, {
              sc_item_id: item.sc_item_id,
              ok: false,
              sync_result: "failed",
              http_status: response.status,
              reported_status: null,
              error_message:
                "Supply Chain endpoint did not return a status result for this item ID.",
            });
            continue;
          }
          const entryStockViolation = stockViolation || (params.target_status === "Completed" && entry.stock_changed === true);
          const isOk = response.ok && json.ok !== false && json.success !== false && entry.ok !== false && entry.success !== false &&
            !entryStockViolation && (entry.ok === true || entry.success === true || (acknowledged && ["success", "already_synced"].includes(String(entry.sync_result || ""))));
          const reported = isOk ? reportedFor(item.sc_item_id, entry.reported_status ?? entry.status) : null;
          const syncResult: SupplyChainSyncItemResult["sync_result"] = !isOk
            ? "failed"
            : entry.sync_result === "already_synced" || entry.already_synced
              ? "already_synced"
              : entry.sync_result || "success";

          resultMap.set(item.sc_item_id, {
            sc_item_id: item.sc_item_id,
            ok: isOk,
            sync_result: syncResult,
            http_status: Number(entry.http_status || response.status),
            reported_status: reported,
            error_message: isOk ? null : entryStockViolation ? "Supply Chain reported a stock change on Completed; completion must not deduct stock."
              : entry.error_message || entry.error || json.error || json.message || "Supply Chain did not acknowledge this item update.",
            stock_changed: entry.stock_changed ?? json.stock_changed,
            already_deducted: entry.already_deducted ?? json.already_deducted,
          });
        }
        continue;
      }

      const groupOk = acknowledged && !stockViolation;
      const alreadySynced = Boolean(
        json.already_synced || json.already_deducted || json.already_completed
      );

      for (const item of group.items) {
        resultMap.set(item.sc_item_id, {
          sc_item_id: item.sc_item_id,
          ok: groupOk,
          sync_result: !groupOk
            ? "failed"
            : alreadySynced
              ? "already_synced"
              : "success",
          http_status: response.status,
          reported_status: groupOk ? reportedFor(item.sc_item_id) : null,
          error_message: groupOk
            ? null
            : stockViolation ? "Supply Chain reported a stock change on Completed; completion must not deduct stock."
              : json.message || json.error || `Supply Chain status endpoint did not acknowledge the update (HTTP ${response.status}).`,
          stock_changed: json.stock_changed,
          already_deducted: json.already_deducted,
          response_payload: json as Record<string, unknown>,
        });
      }
    } catch (err) {
      for (const item of group.items) {
        resultMap.set(item.sc_item_id, {
          sc_item_id: item.sc_item_id,
          ok: false,
          sync_result: "failed",
          http_status: 503,
          reported_status: null,
          error_message:
            err instanceof Error
              ? err.message
              : "Network error calling Supply Chain item-status API.",
        });
      }
    }
  }

  return {
    endpoint: statusUrl,
    results: params.items.map((item) => resultMap.get(item.sc_item_id)!),
  };
}


