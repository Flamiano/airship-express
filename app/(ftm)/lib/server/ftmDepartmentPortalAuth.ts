import "server-only";
import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import type { DepartmentPortalUser } from "../incomingTransportTypes";
import { createFtmAuthClient, createFtmServiceClient } from "./ftmSupabase";

export const PORTAL_ACCESS_COOKIE = "ftm_portal_access_token";
export const PORTAL_REFRESH_COOKIE = "ftm_portal_refresh_token";

export function hasValidPortalOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const url = new URL(origin);
    // Next's internal request URL can use localhost behind the subdomain proxy.
    const requestHost = request.headers.get("host") || new URL(request.url).host;
    return ["http:", "https:"].includes(url.protocol) && url.host === requestHost;
  } catch {
    return false;
  }
}

const STAFF_PORTAL_ROLES = new Set(["admin", "fleet_manager", "dispatcher", "finance"]);

function readCookie(request: Request, name: string): string | null {
  const cookie = request.headers.get("cookie") || "";
  const entry = cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : null;
}

export function extractPortalToken(request: Request): string | null {
  const authHeader = request.headers.get("authorization") || "";
  if (authHeader.startsWith("Bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  return readCookie(request, PORTAL_ACCESS_COOKIE);
}

function normalizeRole(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");
}

function isSupplyChainDepartmentName(departmentName: string): boolean {
  return /supply[\s_-]*chain/i.test(departmentName);
}

export async function resolveDepartmentPortalUser(
  serviceClient: NonNullable<ReturnType<typeof createFtmServiceClient>>,
  authUser: User
): Promise<{ ok: true; user: DepartmentPortalUser } | { ok: false; status: number; error: string }> {
  let profile: Record<string, unknown> | null = null;

  const fullQuery = await serviceClient
    .from("users")
    .select(
      "id, email, full_name, role, department_id, job_position, employment_status, is_active, phone"
    )
    .eq("id", authUser.id)
    .maybeSingle();

  if (fullQuery.error && /employment_status|job_position|department_id/i.test(fullQuery.error.message)) {
    const fallbackQuery = await serviceClient
      .from("users")
      .select("id, email, full_name, role, department_id, is_active, phone")
      .eq("id", authUser.id)
      .maybeSingle();
    if (fallbackQuery.error) {
      const minimalQuery = await serviceClient
        .from("users")
        .select("id, email, full_name, role, is_active, phone")
        .eq("id", authUser.id)
        .maybeSingle();
      profile = (minimalQuery.data as Record<string, unknown> | null) ?? null;
    } else {
      profile = (fallbackQuery.data as Record<string, unknown> | null) ?? null;
    }
  } else {
    profile = (fullQuery.data as Record<string, unknown> | null) ?? null;
  }

  if (profile?.is_active === false || String(profile?.employment_status || "").toLowerCase() === "inactive") {
    return {
      ok: false,
      status: 403,
      error: "This department account is inactive. Contact an FTM Administrator.",
    };
  }

  const bannedUntil = (authUser as { banned_until?: string | null }).banned_until;
  if (bannedUntil && new Date(bannedUntil).getTime() > Date.now()) {
    return {
      ok: false,
      status: 403,
      error: "This department account has been deactivated. Contact an FTM Administrator.",
    };
  }

  const meta = (authUser.user_metadata || {}) as Record<string, unknown>;
  const appMeta = (authUser.app_metadata || {}) as Record<string, unknown>;
  if (appMeta.portal_access_enabled === false) {
    return {
      ok: false,
      status: 403,
      error: "Delivery Request Portal access has been disabled for this account.",
    };
  }
  const role = normalizeRole(profile?.role || appMeta.role);
  const isDepartmentRequester = role === "department_requester";
  const isAuthorizedRole = isDepartmentRequester || STAFF_PORTAL_ROLES.has(role);

  if (!isAuthorizedRole) {
    return {
      ok: false,
      status: 403,
      error:
        "This account is not authorized for the FTM Department Delivery Request Portal. Request department requester access from an FTM Administrator.",
    };
  }

  const departmentId = String(profile?.department_id || appMeta.department_id || "").trim() || null;
  let departmentName = "";

  if (departmentId) {
    const { data: deptRow } = await serviceClient
      .from("ftm_departments")
      .select("id, name, is_active")
      .eq("id", departmentId)
      .maybeSingle();
    if (deptRow) {
      if (deptRow.is_active === false) {
        return {
          ok: false,
          status: 403,
          error: `Department "${String(deptRow.name || departmentId)}" is currently inactive.`,
        };
      }
      departmentName = String(deptRow.name || "").trim();
    }
  }

  if (!profile || (departmentId && !departmentName)) {
    return { ok: false, status: 403, error: "An authorized account and active registered department are required." };
  }

  if (!departmentName && STAFF_PORTAL_ROLES.has(role)) {
    departmentName = "Fleet & Transportation Management";
  }

  if (!departmentName) {
    return {
      ok: false,
      status: 403,
      error:
        "No active department is assigned to this requester account. Ask an FTM Administrator to assign your department before submitting delivery requests.",
    };
  }

  const fullName =
    String(profile?.full_name || meta.full_name || authUser.email?.split("@")[0] || "Department Requester").trim();
  const email = String(profile?.email || authUser.email || "").trim().toLowerCase();

  return {
    ok: true,
    user: {
      id: authUser.id,
      email,
      full_name: fullName,
      phone: profile?.phone ? String(profile.phone) : meta.phone ? String(meta.phone) : null,
      role,
      department_id: departmentId,
      department_name: departmentName,
      job_position: profile?.job_position
        ? String(profile.job_position)
        : meta.job_position
          ? String(meta.job_position)
          : null,
      is_supply_chain_department: isSupplyChainDepartmentName(departmentName),
      must_change_password: appMeta.must_change_password === true,
      portal_access_enabled: appMeta.portal_access_enabled !== false,
    },
  };
}

export async function authenticateDepartmentPortalRequest(
  request: Request,
  options: { allowPasswordChangeRequired?: boolean } = {}
): Promise<
  | {
      context: {
        serviceClient: NonNullable<ReturnType<typeof createFtmServiceClient>>;
        user: DepartmentPortalUser;
      };
    }
  | { response: NextResponse }
> {
  if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && !hasValidPortalOrigin(request)) {
    return { response: NextResponse.json({ error: "Cross-origin portal updates are not permitted." }, { status: 403 }) };
  }
  const token = extractPortalToken(request);
  if (!token) {
    return {
      response: NextResponse.json(
        { error: "Department portal session expired or missing. Please sign in again." },
        { status: 401 }
      ),
    };
  }

  const serviceClient = createFtmServiceClient();
  if (!serviceClient) {
    return {
      response: NextResponse.json({ error: "FTM Supabase service role is not configured." }, { status: 503 }),
    };
  }

  try {
    const authClient = createFtmAuthClient();
    const { data, error } = await authClient.auth.getUser(token);
    if (error || !data.user) {
      return {
        response: NextResponse.json(
          { error: "Department portal session expired or invalid. Please sign in again." },
          { status: 401 }
        ),
      };
    }

    const resolved = await resolveDepartmentPortalUser(serviceClient, data.user);
    if (!resolved.ok) {
      return { response: NextResponse.json({ error: resolved.error }, { status: resolved.status }) };
    }

    if (!options.allowPasswordChangeRequired && resolved.user.must_change_password) {
      return {
        response: NextResponse.json(
          {
            error: "You must change your temporary password before accessing the Delivery Request Portal.",
            code: "PASSWORD_CHANGE_REQUIRED",
            must_change_password: true,
          },
          { status: 403 }
        ),
      };
    }

    // This RPC is created in the same transaction as the restrictive policies.
    // Keep department intake closed until the database migration is installed.
    const isolation = await serviceClient.rpc("ftm_portal_is_fleet_staff");
    if (isolation.error) {
      return { response: NextResponse.json({
        error: "Department portal database isolation is not ready. Apply the FTM portal security migration.",
        code: "PORTAL_DATABASE_ISOLATION_REQUIRED",
      }, { status: 503 }) };
    }

    return {
      context: {
        serviceClient,
        user: resolved.user,
      },
    };
  } catch (err) {
    console.error("Department portal auth check failed:", err);
    return {
      response: NextResponse.json({ error: "Department portal authentication failed." }, { status: 500 }),
    };
  }
}
