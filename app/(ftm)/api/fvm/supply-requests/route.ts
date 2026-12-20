import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import {
  fetchFtmSupplyRequests,
  submitFtmSupplyRequest,
  type CreateSupplyRequestInput,
  type SupplyRequestServiceError,
} from "../../../lib/server/ftmSupplyRequests";

export const dynamic = "force-dynamic";

function handleError(error: unknown, fallbackMessage: string) {
  const err = error as Partial<SupplyRequestServiceError>;
  const status = typeof err?.statusCode === "number" ? err.statusCode : 500;
  const message = error instanceof Error ? error.message : fallbackMessage;
  return NextResponse.json({ error: message, ...(err?.details || {}) }, { status });
}

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;

  if (!hasPermission(context.user.role, "fvm", "view")) {
    return NextResponse.json({ error: "Permission denied: fvm.view" }, { status: 403 });
  }

  const canRequest =
    ["admin", "fleet_manager"].includes(context.user.role) &&
    hasPermission(context.user.role, "fvm", "create");

  const view = (new URL(request.url).searchParams.get("view") || "requests").toLowerCase();

  if (view === "catalog") {
    return NextResponse.json(
      {
        error:
          "Direct Supply Chain inventory catalog access is restricted. Use the Supply Chain Request Portal to request supplies.",
      },
      { status: 403 }
    );
  }

  try {
    const reqData = await fetchFtmSupplyRequests();
    return NextResponse.json(
      {
        requests: reqData.requests,
        summary: {
          total: reqData.requests.length,
          pending: reqData.requests.filter((r) => r.status_key === "pending_approval" || r.status_key === "draft").length,
          approved: reqData.requests.filter((r) => r.status_key === "approved" || r.status_key === "processing").length,
          partially_fulfilled: reqData.requests.filter((r) => r.status_key === "partially_fulfilled").length,
          fulfilled: reqData.requests.filter((r) => r.status_key === "fulfilled").length,
          rejected: reqData.requests.filter((r) => r.status_key === "rejected").length,
        },
        canRequest,
        transport: reqData.transport,
        warnings: reqData.warnings,
        synced_at: reqData.synced_at,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    return handleError(error, "Unable to synchronize with Supply Chain Request Portal.");
  }
}

export async function POST(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;

  if (
    !["admin", "fleet_manager"].includes(context.user.role) ||
    !hasPermission(context.user.role, "fvm", "create")
  ) {
    return NextResponse.json(
      {
        error: "Only Fleet Managers and Administrators are authorized to submit Supply Chain supply requests.",
      },
      { status: 403 }
    );
  }

  let body: CreateSupplyRequestInput;
  try {
    body = (await request.json()) as CreateSupplyRequestInput;
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  try {
    const result = await submitFtmSupplyRequest(context, body);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleError(error, "Unable to submit supply request to Supply Chain.");
  }
}
