import { NextResponse } from "next/server";
import { authenticateDepartmentPortalRequest } from "../../../lib/server/ftmDepartmentPortalAuth";
import {
  canBrowseSupplyChainDepartmentRequests,
  computeCommittedSupplyItemQuantities,
  getCommittedSupplyItemQuantity,
} from "../../../lib/server/ftmIncomingTransport";
import {
  fetchApprovedSupplyChainRequests,
  fetchSupplyChainReferenceRequests,
} from "../../../lib/server/supplyChainApiClient";
import type { ApprovedSupplyChainRequest } from "../../../lib/incomingTransportTypes";

export const dynamic = "force-dynamic";

const OFFICIAL_DEPARTMENT_ORDER = ["HRMS", "FMS", "SCIM", "FTM", "FOSE", "SPNC", "CRBC"];

export async function GET(request: Request) {
  const auth = await authenticateDepartmentPortalRequest(request);
  if (!("context" in auth)) return auth.response;

  const canBrowseAll = canBrowseSupplyChainDepartmentRequests(auth.context.user);
  const userDeptNorm = auth.context.user.department_name.trim().toLowerCase();

  const url = new URL(request.url);
  const search = (url.searchParams.get("q") || "").trim().slice(0, 120);
  const id = (url.searchParams.get("id") || "").trim().slice(0, 120);
  const includeReference = url.searchParams.get("includeReference") !== "false";

  const [result, committedMap, rawReference, activeDepartmentsRes] = await Promise.all([
    fetchApprovedSupplyChainRequests(search, id),
    computeCommittedSupplyItemQuantities(auth.context.serviceClient).catch(() => new Map<string, number>()),
    includeReference ? fetchSupplyChainReferenceRequests(search) : Promise.resolve([]),
    canBrowseAll
      ? Promise.resolve(
          auth.context.serviceClient
            .from("ftm_departments")
            .select("id, code, name")
            .eq("is_active", true)
        ).catch(() => ({ data: [] }))
      : Promise.resolve({ data: [] }),
  ]);

  const allEligibleRequests: ApprovedSupplyChainRequest[] = result.requests.map((req) => {
    const items = req.items.map((item) => {
      const alreadyCommitted = getCommittedSupplyItemQuantity(
        committedMap,
        req.request_id,
        req.request_number,
        item.item_id
      );
      const selectableQty = Math.max(0, item.available_to_issue - alreadyCommitted);
      return {
        ...item,
        in_stock: null,
        already_committed_qty: alreadyCommitted,
        selectable_qty: selectableQty,
        eligible_for_transport: selectableQty > 0,
        ineligible_reason:
          selectableQty > 0
            ? null
            : alreadyCommitted > 0
              ? "All available units are already queued in an active FTM delivery"
              : "Currently unavailable for dispatch",
      };
    });
    const anySelectable = items.some((i) => (i.selectable_qty ?? 0) > 0);
    const isPartiallyAvailable =
      Boolean(req.partially_available) ||
      items.some(
        (i) => (i.selectable_qty ?? 0) < i.remaining_qty || (i.already_committed_qty ?? 0) > 0
      );
    return {
      ...req,
      admin_notes: null,
      reviewed_by: null,
      partially_available: isPartiallyAvailable,
      eligible_for_transport: anySelectable,
      eligibility_reason: anySelectable
        ? isPartiallyAvailable
          ? "Partially available — only remaining eligible items/quantities can be transported"
          : null
        : "All eligible quantities are already queued in active FTM deliveries",
      items,
    };
  });

  const eligibleIds = new Set(allEligibleRequests.map((r) => r.request_id));
  const allReferenceRequests = rawReference.filter((r) => !eligibleIds.has(r.request_id));

  const eligibleRequests = canBrowseAll
    ? allEligibleRequests
    : allEligibleRequests.filter((r) => (r.department || "").trim().toLowerCase() === userDeptNorm);
  const sanitizedReference = (canBrowseAll
    ? allReferenceRequests
    : allReferenceRequests.filter((r) => (r.department || "").trim().toLowerCase() === userDeptNorm)
  ).map((req) => ({
    ...req,
    admin_notes: null,
    reviewed_by: null,
    items: req.items.map((item) => ({ ...item, in_stock: null })),
  }));
  const referenceRequests = sanitizedReference;

  const deptMap = new Map<
    string,
    {
      id?: string;
      code?: string;
      name: string;
      eligible_request_count: number;
      reference_request_count: number;
      eligible_item_count: number;
    }
  >();
  const ensureDept = (name: string, meta?: { id?: string; code?: string }) => {
    const clean = (name || "Unassigned").trim() || "Unassigned";
    const key = clean.toLowerCase();
    const existing = deptMap.get(key) || {
      ...(meta?.id ? { id: meta.id } : {}),
      ...(meta?.code ? { code: meta.code } : {}),
      name: clean,
      eligible_request_count: 0,
      reference_request_count: 0,
      eligible_item_count: 0,
    };
    deptMap.set(key, existing);
    return existing;
  };

  if (canBrowseAll) {
    const activeRows = Array.isArray(activeDepartmentsRes?.data)
      ? (activeDepartmentsRes.data as Array<{ id?: string; code?: string; name?: string }>)
      : [];
    for (const row of activeRows) {
      if (row.name) {
        ensureDept(String(row.name), {
          id: row.id ? String(row.id) : undefined,
          code: row.code ? String(row.code).toUpperCase() : undefined,
        });
      }
    }
  } else {
    ensureDept(auth.context.user.department_name, {
      id: auth.context.user.department_id || undefined,
    });
  }

  for (const req of eligibleRequests) {
    const entry = ensureDept(req.department);
    if (req.eligible_for_transport !== false) {
      entry.eligible_request_count += 1;
      entry.eligible_item_count += req.items.filter((i) => (i.selectable_qty ?? 0) > 0).length;
    } else {
      entry.reference_request_count += 1;
    }
  }
  for (const req of referenceRequests) {
    const entry = ensureDept(req.department);
    entry.reference_request_count += 1;
  }

  const officialOrderIndex = (code?: string) => {
    const idx = code ? OFFICIAL_DEPARTMENT_ORDER.indexOf(code.toUpperCase()) : -1;
    return idx >= 0 ? idx : Number.MAX_SAFE_INTEGER;
  };
  const departments = [...deptMap.values()].sort((a, b) => {
    const oa = officialOrderIndex(a.code);
    const ob = officialOrderIndex(b.code);
    if (oa !== ob) return oa - ob;
    return a.name.localeCompare(b.name);
  });

  return NextResponse.json(
    {
      ok: result.ok,
      source: result.source,
      scope: canBrowseAll ? "all_departments" : "own_department",
      apiConfigured: result.apiConfigured,
      requests: eligibleRequests,
      referenceRequests,
      departments,
      warnings: result.warnings,
      error: result.error,
      synced_at: new Date().toISOString(),
    },
    {
      status: result.ok ? 200 : result.apiConfigured ? 502 : 503,
      headers: { "Cache-Control": "private, no-store" },
    }
  );
}
