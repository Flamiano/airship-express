import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import {
  getIncomingTransportationRequestDetail,
  requestClarificationOnTransportationRequest,
  reviewTransportationRequest,
  scheduleAndAssignTransportationRequest,
  syncTransportationItems,
  type IncomingTransportError,
} from "../../../lib/server/ftmIncomingTransport";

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
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;

  if (!hasPermission(context.user.role, "vrds", "view")) {
    return NextResponse.json({ error: "Permission denied: vrds.view" }, { status: 403 });
  }

  const { id } = await params;
  try {
    const detail = await getIncomingTransportationRequestDetail(
      context.serviceClient,
      decodeURIComponent(id)
    );
    if (!detail) {
      return NextResponse.json({ error: "Transportation request not found." }, { status: 404 });
    }
    return NextResponse.json({ request: detail });
  } catch (error) {
    return handleError(error, "Unable to load transportation request details.");
  }
}

export async function PATCH(request: Request, { params }: RouteContext) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;

  if (!hasPermission(context.user.role, "vrds", "update")) {
    return NextResponse.json({ error: "Permission denied: vrds.update" }, { status: 403 });
  }

  const isFleetManagerOrAdmin = ["admin", "fleet_manager"].includes(context.user.role);
  const { id } = await params;
  const requestRef = decodeURIComponent(id);

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }

  const action = String(body.action || "").trim();

  try {
    if (action === "approve" || action === "reject") {
      if (!isFleetManagerOrAdmin) {
        return NextResponse.json(
          { error: "Only Fleet Managers and Administrators can approve or reject incoming transportation requests." },
          { status: 403 }
        );
      }
      const updated = await reviewTransportationRequest(
        context,
        requestRef,
        action,
        String(body.remarks || body.rejection_reason || "")
      );
      return NextResponse.json({ success: true, request: updated });
    }

    if (action === "request_clarification") {
      if (!isFleetManagerOrAdmin) {
        return NextResponse.json(
          { error: "Only Fleet Managers and Administrators can request clarification on incoming requests." },
          { status: 403 }
        );
      }
      const updated = await requestClarificationOnTransportationRequest(
        context,
        requestRef,
        String(body.remarks || body.message || "")
      );
      return NextResponse.json({ success: true, request: updated });
    }

    if (action === "schedule_assign") {
      if (!isFleetManagerOrAdmin) {
        return NextResponse.json(
          { error: "Only Fleet Managers and Administrators can assign vehicles, drivers, and schedules." },
          { status: 403 }
        );
      }
      const updated = await scheduleAndAssignTransportationRequest(context, requestRef, {
        vehicle_id: typeof body.vehicle_id === "string" ? body.vehicle_id : undefined,
        driver_id: typeof body.driver_id === "string" ? body.driver_id : undefined,
        route_plan_id: typeof body.route_plan_id === "string" ? body.route_plan_id : null,
        scheduled_pickup_at: typeof body.scheduled_pickup_at === "string" ? body.scheduled_pickup_at : undefined,
        scheduled_delivery_at: typeof body.scheduled_delivery_at === "string" ? body.scheduled_delivery_at : undefined,
        notes: typeof body.notes === "string" ? body.notes : undefined,
      });
      return NextResponse.json({ success: true, request: updated });
    }

    if (action === "pickup_items" || action === "deliver_items" || action === "retry_sync") {
      if (!isFleetManagerOrAdmin) {
        return NextResponse.json(
          { error: "Only Fleet Managers and Administrators can confirm item pickup/delivery status synchronization." },
          { status: 403 }
        );
      }
      const syncAction =
        action === "pickup_items" ? "pickup" : action === "deliver_items" ? "deliver" : "retry_sync";
      const scStatus =
        action === "pickup_items" && body.sc_status === "Picked Up"
          ? "Picked Up"
          : action === "pickup_items"
            ? "On the Way"
            : undefined;
      if (action === "deliver_items") {
        const hasConfirmation =
          Boolean(String(body.delivery_proof_url || "").trim()) ||
          Boolean(String(body.delivery_proof_notes || "").trim()) ||
          Boolean(String(body.completion_remarks || "").trim()) ||
          body.recipient_confirmed === true;
        if (!hasConfirmation) {
          return NextResponse.json(
            {
              error:
                "Provide delivery proof, recipient confirmation, or completion remarks before marking items Completed.",
            },
            { status: 400 }
          );
        }
      }
      const result = await syncTransportationItems(context, requestRef, {
        action: syncAction,
        sc_status: scStatus,
        item_ids: Array.isArray(body.item_ids) ? body.item_ids.map(String) : undefined,
        delivery_proof_url: typeof body.delivery_proof_url === "string" ? body.delivery_proof_url : undefined,
        delivery_proof_notes: typeof body.delivery_proof_notes === "string" ? body.delivery_proof_notes : undefined,
        completion_remarks: typeof body.completion_remarks === "string" ? body.completion_remarks : undefined,
        remarks: typeof body.remarks === "string" ? body.remarks : undefined,
      });
      return NextResponse.json({ success: true, ...result });
    }

    return NextResponse.json(
      { error: "Unsupported action. Expected approve, reject, request_clarification, schedule_assign, pickup_items, deliver_items, or retry_sync." },
      { status: 400 }
    );
  } catch (error) {
    return handleError(error, "Unable to process transportation request update.");
  }
}
