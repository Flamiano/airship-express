import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import {
  getBulkTruckAssignmentSnapshot,
  runAutomaticBulkTruckAssignment,
} from "../../../lib/server/ftmBulkTruckAssignment";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "vrds", "view")) {
    return NextResponse.json({ error: "Permission denied: vrds.view" }, { status: 403 });
  }

  try {
    const snapshot = await getBulkTruckAssignmentSnapshot(context.serviceClient);
    return NextResponse.json(snapshot);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to load bulk transportation queue." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "vrds", "update")) {
    return NextResponse.json({ error: "Permission denied: vrds.update" }, { status: 403 });
  }

  let body: { requestIds?: string[] } = {};
  try {
    const raw = await request.text();
    body = raw ? (JSON.parse(raw) as { requestIds?: string[] }) : {};
  } catch {
    body = {};
  }

  try {
    const actorName = String(context.profile?.full_name || context.user.email || context.user.role);
    const result = await runAutomaticBulkTruckAssignment(context.serviceClient, {
      requestIds: Array.isArray(body.requestIds) ? body.requestIds.map(String).filter(Boolean) : undefined,
      actorId: context.user.id,
      actorName,
    });
    const snapshot = await getBulkTruckAssignmentSnapshot(context.serviceClient);
    return NextResponse.json({ ...result, snapshot });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Bulk auto-assignment failed." },
      { status: 500 }
    );
  }
}
