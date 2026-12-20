import { NextResponse } from "next/server";
import { authenticateDepartmentPortalRequest } from "../../../../lib/server/ftmDepartmentPortalAuth";
import {
  assertDepartmentCanAccessRequest,
  cancelDepartmentPortalRequest,
  getIncomingTransportationRequestDetail,
  respondToClarificationFromPortal,
  type IncomingTransportError,
} from "../../../../lib/server/ftmIncomingTransport";

type RouteContext = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

function handleError(error: unknown, fallback: string) {
  const err = error as Partial<IncomingTransportError>;
  const status = typeof err?.statusCode === "number" ? err.statusCode : 500;
  return NextResponse.json(
    { error: error instanceof Error ? error.message : fallback, ...(err?.details || {}) },
    { status }
  );
}

export async function GET(request: Request, { params }: RouteContext) {
  const auth = await authenticateDepartmentPortalRequest(request);
  if (!("context" in auth)) return auth.response;
  const { serviceClient, user } = auth.context;

  const { id } = await params;
  const requestRef = decodeURIComponent(id);

  try {
    const detail = await getIncomingTransportationRequestDetail(serviceClient, requestRef);
    if (!detail) {
      return NextResponse.json({ error: "Delivery request not found." }, { status: 404 });
    }
    if (!assertDepartmentCanAccessRequest(user, detail)) {
      return NextResponse.json(
        { error: "Access denied: this delivery request belongs to another department." },
        { status: 403 }
      );
    }
    return NextResponse.json({ request: detail });
  } catch (error) {
    return handleError(error, "Unable to load delivery request details.");
  }
}

export async function PATCH(request: Request, { params }: RouteContext) {
  const auth = await authenticateDepartmentPortalRequest(request);
  if (!("context" in auth)) return auth.response;
  const { serviceClient, user } = auth.context;

  const { id } = await params;
  const requestRef = decodeURIComponent(id);

  let body: { action?: unknown; response?: unknown; reason?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }

  const action = String(body.action || "").trim();

  try {
    if (action === "respond_clarification") {
      const updated = await respondToClarificationFromPortal(
        serviceClient,
        user,
        requestRef,
        String(body.response || "")
      );
      return NextResponse.json({ success: true, request: updated });
    }

    if (action === "cancel") {
      const updated = await cancelDepartmentPortalRequest(
        serviceClient,
        user,
        requestRef,
        String(body.reason || "")
      );
      return NextResponse.json({ success: true, request: updated });
    }

    return NextResponse.json(
      { error: "Unsupported portal action. Expected respond_clarification or cancel." },
      { status: 400 }
    );
  } catch (error) {
    return handleError(error, "Unable to update delivery request.");
  }
}
