import "server-only";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasPermission } from "../permissions";
import { authenticateFtmRequest } from "./ftmRequestAuth";
import { authenticateDepartmentPortalRequest } from "./ftmDepartmentPortalAuth";
import { verifyScIntegrationSecret } from "./ftmIncomingTransport";
import { createFtmServiceClient } from "./ftmSupabase";
import {
  DEFAULT_SEED_BRANCHES,
  DEFAULT_SEED_LOCATIONS,
  normalizeBranchInput,
  normalizeBranchLocationInput,
  normalizeStatus,
  type BranchLocationRecord,
  type BranchRecord,
  type BranchStatus,
  type BranchWithLocations,
} from "../branchLocations";
import { isMetroManilaLocation } from "../metroManilaGeo";

const SETTINGS_CATEGORY = "branch_location_directory";

export interface BranchRepoError extends Error {
  status: number;
}

function makeError(message: string, status: number): BranchRepoError {
  const err = new Error(message) as BranchRepoError;
  err.status = status;
  return err;
}

function isMissingTableError(error: unknown): boolean {
  const msg = String((error as { message?: string })?.message || error || "");
  const code = String((error as { code?: string })?.code || "");
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    /could not find the table|does not exist|schema cache|relation .* does not exist/i.test(msg)
  );
}

function isUniqueViolation(error: unknown): boolean {
  const msg = String((error as { message?: string })?.message || error || "");
  const code = String((error as { code?: string })?.code || "");
  return code === "23505" || /duplicate key|unique constraint/i.test(msg);
}

export function buildCorsHeaders(request: Request): Record<string, string> {
  const origin = (request.headers.get("origin") || "").trim();
  const allowed =
    origin &&
    /^https?:\/\/(sc\.localhost|ftm\.localhost|localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
      ? origin
      : origin && /^https:\/\/([a-z0-9-]+\.)?airship-express\.com$/i.test(origin)
        ? origin
        : "";
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, x-api-key, x-airship-integration-secret",
    "Cache-Control": "no-store",
  };
  if (allowed) {
    headers["Access-Control-Allow-Origin"] = allowed;
    headers["Access-Control-Allow-Credentials"] = "true";
    headers["Vary"] = "Origin";
  }
  return headers;
}

export function jsonWithCors(request: Request, body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: buildCorsHeaders(request) });
}

export function optionsResponse(request: Request) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(request) });
}

export interface BranchReadContext {
  serviceClient: SupabaseClient;
  authMethod: "sc_integration" | "ftm_session" | "portal_session";
  role: string;
}

export async function authenticateBranchReadRequest(
  request: Request
): Promise<{ context: BranchReadContext } | { response: NextResponse }> {
  // 1. Supply Chain server-to-server API key / integration secret
  const hasIntegrationHeader = Boolean(
    request.headers.get("x-api-key") || request.headers.get("x-airship-integration-secret")
  );
  if (hasIntegrationHeader) {
    const scCheck = verifyScIntegrationSecret(request);
    if (!scCheck.ok) {
      return { response: jsonWithCors(request, { error: scCheck.message }, scCheck.status) };
    }
    const serviceClient = createFtmServiceClient();
    if (!serviceClient) {
      return {
        response: jsonWithCors(request, { error: "FTM Supabase service role is not configured." }, 503),
      };
    }
    return {
      context: { serviceClient, authMethod: "sc_integration", role: "integration" },
    };
  }

  // 2. Bearer token matching SC integration secret directly
  const authHeader = request.headers.get("authorization") || "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const scCheck = verifyScIntegrationSecret(request);
    if (scCheck.ok) {
      const serviceClient = createFtmServiceClient();
      if (!serviceClient) {
        return {
          response: jsonWithCors(request, { error: "FTM Supabase service role is not configured." }, 503),
        };
      }
      return {
        context: { serviceClient, authMethod: "sc_integration", role: "integration" },
      };
    }
  }

  // 3. FTM staff / driver session
  const ftmAuth = await authenticateFtmRequest(request);
  if ("context" in ftmAuth) {
    return {
      context: {
        serviceClient: ftmAuth.context.serviceClient,
        authMethod: "ftm_session",
        role: ftmAuth.context.user.role,
      },
    };
  }

  // 4. Department Delivery Portal session
  const portalAuth = await authenticateDepartmentPortalRequest(request);
  if ("context" in portalAuth) {
    return {
      context: {
        serviceClient: portalAuth.context.serviceClient,
        authMethod: "portal_session",
        role: portalAuth.context.user.role,
      },
    };
  }

  return {
    response: jsonWithCors(
      request,
      {
        error:
          "Authentication required. Provide an FTM session, Delivery Portal session, or x-api-key header.",
      },
      401
    ),
  };
}

export async function authenticateBranchManageRequest(
  request: Request
): Promise<
  | { context: { serviceClient: SupabaseClient; userId: string; role: string } }
  | { response: NextResponse }
> {
  const ftmAuth = await authenticateFtmRequest(request);
  if (!("context" in ftmAuth)) {
    return {
      response: jsonWithCors(
        request,
        { error: "FTM administrator or fleet manager session required." },
        ftmAuth.response.status
      ),
    };
  }
  const role = ftmAuth.context.user.role;
  const canManage =
    hasPermission(role, "systemSettings", "update") || hasPermission(role, "fvm", "update");
  if (!canManage) {
    return {
      response: jsonWithCors(
        request,
        { error: "Permission denied: admin or fleet_manager role required to manage branches and locations." },
        403
      ),
    };
  }
  return {
    context: {
      serviceClient: ftmAuth.context.serviceClient,
      userId: ftmAuth.context.user.id,
      role,
    },
  };
}

interface DirectoryFallbackState {
  branches: BranchRecord[];
  locations: BranchLocationRecord[];
}

async function readFallbackDirectory(client: SupabaseClient): Promise<DirectoryFallbackState> {
  const { data, error } = await client
    .from("ftm_system_settings")
    .select("config")
    .eq("category", SETTINGS_CATEGORY)
    .maybeSingle();

  if (!error && data?.config && typeof data.config === "object") {
    const cfg = data.config as Partial<DirectoryFallbackState>;
    if (Array.isArray(cfg.branches) && Array.isArray(cfg.locations)) {
      return {
        branches: cfg.branches.map((b) => ({ ...b })),
        locations: cfg.locations.map((l) => ({ ...l })),
      };
    }
  }

  const seeded: DirectoryFallbackState = {
    branches: DEFAULT_SEED_BRANCHES.map((b) => ({ ...b })),
    locations: DEFAULT_SEED_LOCATIONS.map((l) => ({ ...l })),
  };
  await writeFallbackDirectory(client, seeded).catch(() => {});
  return seeded;
}

async function writeFallbackDirectory(client: SupabaseClient, state: DirectoryFallbackState): Promise<void> {
  const { error } = await client.from("ftm_system_settings").upsert(
    {
      category: SETTINGS_CATEGORY,
      config: state,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "category" }
  );
  if (error) {
    throw makeError(`Unable to save branch directory: ${error.message}`, 500);
  }
}

function attachBranchMeta(
  loc: BranchLocationRecord,
  branchById: Map<string, BranchRecord>
): BranchLocationRecord {
  const branch = branchById.get(loc.branch_id);
  if (!branch) return loc;
  return {
    ...loc,
    branch: {
      id: branch.id,
      branch_code: branch.branch_code,
      branch_name: branch.branch_name,
      city_municipality: branch.city_municipality,
      barangay: branch.barangay,
      status: branch.status,
    },
  };
}

function isNcrBranch(b: BranchRecord | undefined): boolean {
  if (!b) return false;
  return isMetroManilaLocation({
    lat: b.latitude,
    lng: b.longitude,
    city: b.city_municipality,
    address: b.branch_address,
  }).ok;
}

function isNcrLocation(l: BranchLocationRecord, branch: BranchRecord | undefined): boolean {
  if (branch && !isNcrBranch(branch)) return false;
  return isMetroManilaLocation({ lat: l.latitude, lng: l.longitude, address: l.specific_address }).ok;
}

function matchesBranchQuery(b: BranchRecord, q: string, city: string, status: string): boolean {
  if (!isNcrBranch(b)) return false;
  if (status !== "all" && b.status !== status) return false;
  if (city && !b.city_municipality.toLowerCase().includes(city.toLowerCase())) return false;
  if (!q) return true;
  const hay = [b.branch_code, b.branch_name, b.branch_address, b.city_municipality, b.barangay]
    .join(" ")
    .toLowerCase();
  return hay.includes(q);
}

function matchesLocationQuery(
  l: BranchLocationRecord,
  branch: BranchRecord | undefined,
  filters: { branchId?: string; branchCode?: string; city?: string; barangay?: string; status?: string; q?: string }
): boolean {
  if (!isNcrLocation(l, branch)) return false;
  if (filters.status && filters.status !== "all" && l.status !== filters.status) return false;
  if (filters.branchId && l.branch_id !== filters.branchId) return false;
  if (filters.branchCode && (!branch || branch.branch_code.toLowerCase() !== filters.branchCode.toLowerCase())) {
    return false;
  }
  if (filters.city && (!branch || !branch.city_municipality.toLowerCase().includes(filters.city.toLowerCase()))) {
    return false;
  }
  if (filters.barangay && (!branch || !branch.barangay.toLowerCase().includes(filters.barangay.toLowerCase()))) {
    return false;
  }
  if (!filters.q) return true;
  const hay = [
    l.location_name,
    l.building_name,
    l.floor_number,
    l.room_or_department,
    l.specific_address,
    branch?.branch_name || "",
    branch?.branch_code || "",
    branch?.city_municipality || "",
    branch?.barangay || "",
  ]
    .join(" ")
    .toLowerCase();
  return hay.includes(filters.q);
}

export async function listBranches(
  client: SupabaseClient,
  options: { status?: string; q?: string; city?: string; includeLocations?: boolean } = {}
): Promise<{ branches: BranchWithLocations[]; migrationPending: boolean }> {
  const statusParam = String(options.status || "active").trim().toLowerCase();
  const statusFilter = statusParam === "all" ? "all" : normalizeStatus(statusParam, "active");
  const q = String(options.q || "").trim().toLowerCase();
  const city = String(options.city || "").trim();
  const includeLocations = Boolean(options.includeLocations);

  const { data, error } = await client
    .from("branches")
    .select("*")
    .order("branch_name", { ascending: true });

  if (!error && Array.isArray(data)) {
    const { data: locRows, error: locErr } = await client
      .from("branch_locations")
      .select("*")
      .order("location_name", { ascending: true });
    const allLocs = !locErr && Array.isArray(locRows) ? (locRows as BranchLocationRecord[]) : [];
    const locsByBranch = new Map<string, BranchLocationRecord[]>();
    for (const loc of allLocs) {
      const list = locsByBranch.get(loc.branch_id) || [];
      list.push(loc);
      locsByBranch.set(loc.branch_id, list);
    }

    const filtered = (data as BranchRecord[])
      .filter((b) => matchesBranchQuery(b, q, city, statusFilter))
      .map((b) => {
        const bLocs = locsByBranch.get(b.id) || [];
        const visibleLocs = statusFilter === "all" ? bLocs : bLocs.filter((l) => l.status === statusFilter);
        return {
          ...b,
          location_count: bLocs.length,
          active_location_count: bLocs.filter((l) => l.status === "active").length,
          ...(includeLocations ? { locations: visibleLocs } : {}),
        };
      });

    return { branches: filtered, migrationPending: false };
  }

  if (error && !isMissingTableError(error)) {
    throw makeError(`Unable to load branches: ${error.message}`, 500);
  }

  const state = await readFallbackDirectory(client);
  const locsByBranch = new Map<string, BranchLocationRecord[]>();
  for (const loc of state.locations) {
    const list = locsByBranch.get(loc.branch_id) || [];
    list.push(loc);
    locsByBranch.set(loc.branch_id, list);
  }

  const filtered = state.branches
    .filter((b) => matchesBranchQuery(b, q, city, statusFilter))
    .sort((a, b) => a.branch_name.localeCompare(b.branch_name))
    .map((b) => {
      const bLocs = (locsByBranch.get(b.id) || []).sort((a, c) =>
        a.location_name.localeCompare(c.location_name)
      );
      const visibleLocs = statusFilter === "all" ? bLocs : bLocs.filter((l) => l.status === statusFilter);
      return {
        ...b,
        location_count: bLocs.length,
        active_location_count: bLocs.filter((l) => l.status === "active").length,
        ...(includeLocations ? { locations: visibleLocs } : {}),
      };
    });

  return { branches: filtered, migrationPending: true };
}

export async function getBranchById(
  client: SupabaseClient,
  id: string,
  options: { includeLocations?: boolean; status?: string } = {}
): Promise<{ branch: BranchWithLocations | null; migrationPending: boolean }> {
  const cleanId = String(id || "").trim();
  if (!cleanId) return { branch: null, migrationPending: false };
  const statusParam = String(options.status || "all").trim().toLowerCase();
  const statusFilter = statusParam === "all" ? "all" : normalizeStatus(statusParam, "active");

  const { data, error } = await client.from("branches").select("*").eq("id", cleanId).maybeSingle();
  if (!error) {
    if (!data) return { branch: null, migrationPending: false };
    const b = data as BranchRecord;
    const { locations } = await listLocationsForBranch(client, b.id, { status: statusFilter });
    return {
      branch: {
        ...b,
        location_count: locations.length,
        active_location_count: locations.filter((l) => l.status === "active").length,
        ...(options.includeLocations ? { locations } : {}),
      },
      migrationPending: false,
    };
  }
  if (!isMissingTableError(error)) {
    throw makeError(`Unable to load branch: ${error.message}`, 500);
  }

  const state = await readFallbackDirectory(client);
  const found = state.branches.find((b) => b.id === cleanId);
  if (!found) return { branch: null, migrationPending: true };
  const bLocs = state.locations
    .filter((l) => l.branch_id === found.id)
    .filter((l) => statusFilter === "all" || l.status === statusFilter)
    .sort((a, b) => a.location_name.localeCompare(b.location_name));
  return {
    branch: {
      ...found,
      location_count: state.locations.filter((l) => l.branch_id === found.id).length,
      active_location_count: state.locations.filter((l) => l.branch_id === found.id && l.status === "active").length,
      ...(options.includeLocations ? { locations: bLocs } : {}),
    },
    migrationPending: true,
  };
}

export async function createBranch(
  client: SupabaseClient,
  raw: Record<string, unknown>
): Promise<{ branch: BranchRecord; migrationPending: boolean }> {
  const parsed = normalizeBranchInput(raw, { partial: false });
  if (!parsed.ok) throw makeError(parsed.error, 400);
  const payload = parsed.value;
  const nowIso = new Date().toISOString();

  const { data, error } = await client
    .from("branches")
    .insert({
      branch_code: payload.branch_code,
      branch_name: payload.branch_name,
      branch_address: payload.branch_address,
      city_municipality: payload.city_municipality,
      barangay: payload.barangay ?? "",
      latitude: payload.latitude ?? null,
      longitude: payload.longitude ?? null,
      status: payload.status ?? "active",
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select("*")
    .single();

  if (!error && data) {
    return { branch: data as BranchRecord, migrationPending: false };
  }
  if (error && isUniqueViolation(error)) {
    throw makeError("A branch with the same branch code or branch name already exists.", 409);
  }
  if (error && !isMissingTableError(error)) {
    throw makeError(`Unable to create branch: ${error.message}`, 500);
  }

  const state = await readFallbackDirectory(client);
  const codeLower = String(payload.branch_code).toLowerCase();
  const nameLower = String(payload.branch_name).toLowerCase();
  if (
    state.branches.some(
      (b) => b.branch_code.toLowerCase() === codeLower || b.branch_name.toLowerCase() === nameLower
    )
  ) {
    throw makeError("A branch with the same branch code or branch name already exists.", 409);
  }
  const created: BranchRecord = {
    id: crypto.randomUUID(),
    branch_code: String(payload.branch_code),
    branch_name: String(payload.branch_name),
    branch_address: String(payload.branch_address),
    city_municipality: String(payload.city_municipality),
    barangay: payload.barangay ?? "",
    latitude: payload.latitude ?? null,
    longitude: payload.longitude ?? null,
    status: (payload.status ?? "active") as BranchStatus,
    created_at: nowIso,
    updated_at: nowIso,
  };
  state.branches.push(created);
  await writeFallbackDirectory(client, state);
  return { branch: created, migrationPending: true };
}

export async function updateBranch(
  client: SupabaseClient,
  id: string,
  raw: Record<string, unknown>
): Promise<{ branch: BranchRecord; migrationPending: boolean }> {
  const cleanId = String(id || "").trim();
  if (!cleanId) throw makeError("Branch ID is required.", 400);
  const parsed = normalizeBranchInput(raw, { partial: true });
  if (!parsed.ok) throw makeError(parsed.error, 400);
  const patch = parsed.value;
  if (Object.keys(patch).length === 0) throw makeError("No fields provided to update.", 400);
  const nowIso = new Date().toISOString();

  const { data, error } = await client
    .from("branches")
    .update({ ...patch, updated_at: nowIso })
    .eq("id", cleanId)
    .select("*")
    .maybeSingle();

  if (!error) {
    if (!data) throw makeError("Branch not found.", 404);
    return { branch: data as BranchRecord, migrationPending: false };
  }
  if (isUniqueViolation(error)) {
    throw makeError("Another branch already uses that branch code or branch name.", 409);
  }
  if (!isMissingTableError(error)) {
    throw makeError(`Unable to update branch: ${error.message}`, 500);
  }

  const state = await readFallbackDirectory(client);
  const idx = state.branches.findIndex((b) => b.id === cleanId);
  if (idx < 0) throw makeError("Branch not found.", 404);
  const next: BranchRecord = { ...state.branches[idx], ...patch, updated_at: nowIso };
  const duplicate = state.branches.some(
    (b, i) =>
      i !== idx &&
      (b.branch_code.toLowerCase() === next.branch_code.toLowerCase() ||
        b.branch_name.toLowerCase() === next.branch_name.toLowerCase())
  );
  if (duplicate) {
    throw makeError("Another branch already uses that branch code or branch name.", 409);
  }
  state.branches[idx] = next;
  await writeFallbackDirectory(client, state);
  return { branch: next, migrationPending: true };
}

export async function deactivateBranch(
  client: SupabaseClient,
  id: string
): Promise<{ branch: BranchRecord; migrationPending: boolean }> {
  return updateBranch(client, id, { status: "inactive" });
}

export async function listLocationsForBranch(
  client: SupabaseClient,
  branchId: string,
  options: { status?: string; q?: string } = {}
): Promise<{ locations: BranchLocationRecord[]; migrationPending: boolean }> {
  return listLocations(client, {
    branchId,
    status: options.status ?? "active",
    q: options.q,
  });
}

export async function listLocations(
  client: SupabaseClient,
  options: {
    branchId?: string;
    branchCode?: string;
    city?: string;
    barangay?: string;
    status?: string;
    q?: string;
  } = {}
): Promise<{ locations: BranchLocationRecord[]; migrationPending: boolean }> {
  const statusParam = String(options.status || "active").trim().toLowerCase();
  const statusFilter = statusParam === "all" ? "all" : normalizeStatus(statusParam, "active");
  const filters = {
    branchId: String(options.branchId || "").trim(),
    branchCode: String(options.branchCode || "").trim(),
    city: String(options.city || "").trim(),
    barangay: String(options.barangay || "").trim(),
    status: statusFilter,
    q: String(options.q || "").trim().toLowerCase(),
  };

  const { data: locRows, error: locErr } = await client
    .from("branch_locations")
    .select("*")
    .order("location_name", { ascending: true });

  if (!locErr && Array.isArray(locRows)) {
    const { data: branchRows } = await client.from("branches").select("*");
    const branchById = new Map<string, BranchRecord>();
    for (const b of ((branchRows || []) as BranchRecord[])) {
      branchById.set(b.id, b);
    }
    const filtered = (locRows as BranchLocationRecord[])
      .filter((loc) => matchesLocationQuery(loc, branchById.get(loc.branch_id), filters))
      .map((loc) => attachBranchMeta(loc, branchById));
    return { locations: filtered, migrationPending: false };
  }

  if (locErr && !isMissingTableError(locErr)) {
    throw makeError(`Unable to load branch locations: ${locErr.message}`, 500);
  }

  const state = await readFallbackDirectory(client);
  const branchById = new Map<string, BranchRecord>();
  for (const b of state.branches) branchById.set(b.id, b);

  const filtered = state.locations
    .filter((loc) => matchesLocationQuery(loc, branchById.get(loc.branch_id), filters))
    .sort((a, b) => a.location_name.localeCompare(b.location_name))
    .map((loc) => attachBranchMeta(loc, branchById));

  return { locations: filtered, migrationPending: true };
}

export async function createBranchLocation(
  client: SupabaseClient,
  branchId: string,
  raw: Record<string, unknown>
): Promise<{ location: BranchLocationRecord; migrationPending: boolean }> {
  const cleanBranchId = String(branchId || raw.branch_id || raw.branchId || "").trim();
  if (!cleanBranchId) throw makeError("Branch ID is required.", 400);
  const parsed = normalizeBranchLocationInput(raw, { partial: false });
  if (!parsed.ok) throw makeError(parsed.error, 400);
  const payload = parsed.value;
  const nowIso = new Date().toISOString();

  // Verify parent branch exists
  const { branch, migrationPending } = await getBranchById(client, cleanBranchId);
  if (!branch) throw makeError("Selected branch was not found.", 404);

  if (!migrationPending) {
    const { data, error } = await client
      .from("branch_locations")
      .insert({
        branch_id: cleanBranchId,
        location_name: payload.location_name,
        building_name: payload.building_name ?? "",
        floor_number: payload.floor_number ?? "",
        room_or_department: payload.room_or_department ?? "",
        specific_address: payload.specific_address ?? "",
        latitude: payload.latitude ?? null,
        longitude: payload.longitude ?? null,
        status: payload.status ?? "active",
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select("*")
      .single();

    if (!error && data) {
      return {
        location: attachBranchMeta(data as BranchLocationRecord, new Map([[branch.id, branch]])),
        migrationPending: false,
      };
    }
    if (error && isUniqueViolation(error)) {
      throw makeError("This branch already has a location with the same name.", 409);
    }
    if (error && !isMissingTableError(error)) {
      throw makeError(`Unable to create location: ${error.message}`, 500);
    }
  }

  const state = await readFallbackDirectory(client);
  const nameLower = String(payload.location_name).toLowerCase();
  if (
    state.locations.some(
      (l) => l.branch_id === cleanBranchId && l.location_name.toLowerCase() === nameLower
    )
  ) {
    throw makeError("This branch already has a location with the same name.", 409);
  }
  const created: BranchLocationRecord = {
    id: crypto.randomUUID(),
    branch_id: cleanBranchId,
    location_name: String(payload.location_name),
    building_name: payload.building_name ?? "",
    floor_number: payload.floor_number ?? "",
    room_or_department: payload.room_or_department ?? "",
    specific_address: payload.specific_address ?? "",
    latitude: payload.latitude ?? null,
    longitude: payload.longitude ?? null,
    status: (payload.status ?? "active") as BranchStatus,
    created_at: nowIso,
    updated_at: nowIso,
  };
  state.locations.push(created);
  await writeFallbackDirectory(client, state);
  return {
    location: attachBranchMeta(created, new Map([[branch.id, branch]])),
    migrationPending: true,
  };
}

export async function updateBranchLocation(
  client: SupabaseClient,
  id: string,
  raw: Record<string, unknown>
): Promise<{ location: BranchLocationRecord; migrationPending: boolean }> {
  const cleanId = String(id || "").trim();
  if (!cleanId) throw makeError("Location ID is required.", 400);
  const parsed = normalizeBranchLocationInput(raw, { partial: true });
  if (!parsed.ok) throw makeError(parsed.error, 400);
  const patch = parsed.value;
  if (Object.keys(patch).length === 0) throw makeError("No fields provided to update.", 400);
  const nowIso = new Date().toISOString();

  const { data, error } = await client
    .from("branch_locations")
    .update({ ...patch, updated_at: nowIso })
    .eq("id", cleanId)
    .select("*")
    .maybeSingle();

  if (!error) {
    if (!data) throw makeError("Location not found.", 404);
    const loc = data as BranchLocationRecord;
    const { branch } = await getBranchById(client, loc.branch_id);
    return {
      location: branch ? attachBranchMeta(loc, new Map([[branch.id, branch]])) : loc,
      migrationPending: false,
    };
  }
  if (isUniqueViolation(error)) {
    throw makeError("This branch already has a location with the same name.", 409);
  }
  if (!isMissingTableError(error)) {
    throw makeError(`Unable to update location: ${error.message}`, 500);
  }

  const state = await readFallbackDirectory(client);
  const idx = state.locations.findIndex((l) => l.id === cleanId);
  if (idx < 0) throw makeError("Location not found.", 404);
  const targetBranchId = patch.branch_id || state.locations[idx].branch_id;
  if (!state.branches.some((b) => b.id === targetBranchId)) {
    throw makeError("Target branch was not found.", 404);
  }
  const next: BranchLocationRecord = {
    ...state.locations[idx],
    ...patch,
    branch_id: targetBranchId,
    updated_at: nowIso,
  };
  const duplicate = state.locations.some(
    (l, i) =>
      i !== idx &&
      l.branch_id === next.branch_id &&
      l.location_name.toLowerCase() === next.location_name.toLowerCase()
  );
  if (duplicate) {
    throw makeError("This branch already has a location with the same name.", 409);
  }
  state.locations[idx] = next;
  await writeFallbackDirectory(client, state);
  const branch = state.branches.find((b) => b.id === next.branch_id);
  return {
    location: branch ? attachBranchMeta(next, new Map([[branch.id, branch]])) : next,
    migrationPending: true,
  };
}

export async function deactivateBranchLocation(
  client: SupabaseClient,
  id: string
): Promise<{ location: BranchLocationRecord; migrationPending: boolean }> {
  return updateBranchLocation(client, id, { status: "inactive" });
}
