import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import {
  getAutoParcelAssignmentSnapshot,
  reassignParcelToDriver,
  runAutomaticParcelAssignment,
  saveAutoParcelAssignmentSettings,
} from "../../../lib/server/ftmAutoParcelAssignment";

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
    const snapshot = await getAutoParcelAssignmentSnapshot(context.serviceClient);
    return NextResponse.json(snapshot);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to load automatic parcel assignment snapshot." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "vrds", "update")) {
    return NextResponse.json({ error: "Permission denied: vrds.update" }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ error: "A JSON object body is required." }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  try {
    const settings = await saveAutoParcelAssignmentSettings(
      context.serviceClient,
      {
        ...(body.enabled !== undefined ? { enabled: Boolean(body.enabled) } : {}),
        ...(body.maxDistanceKmFromZoneCentroid !== undefined
          ? { maxDistanceKmFromZoneCentroid: Number(body.maxDistanceKmFromZoneCentroid) }
          : {}),
        ...(body.respectPriorityOrder !== undefined
          ? { respectPriorityOrder: Boolean(body.respectPriorityOrder) }
          : {}),
        ...(body.autoSyncOnFreightImport !== undefined
          ? { autoSyncOnFreightImport: Boolean(body.autoSyncOnFreightImport) }
          : {}),
        ...(body.dailyParcelTarget !== undefined
          ? { dailyParcelTarget: Number(body.dailyParcelTarget) }
          : {}),
        ...(body.suggestedDailyParcelLimit !== undefined
          ? { suggestedDailyParcelLimit: Number(body.suggestedDailyParcelLimit) }
          : {}),
        ...(body.maxVeryHighDailyParcels !== undefined
          ? { maxVeryHighDailyParcels: Number(body.maxVeryHighDailyParcels) }
          : {}),
        ...(body.allowAutomaticReplenishment !== undefined
          ? { allowAutomaticReplenishment: Boolean(body.allowAutomaticReplenishment) }
          : {}),
        ...(body.driverId !== undefined
          ? { driverId: String(body.driverId), designatedZones: body.designatedZones }
          : {}),
      },
      context.user.id
    );
    const snapshot = await getAutoParcelAssignmentSnapshot(context.serviceClient);
    return NextResponse.json({ ok: true, settings, snapshot });
  } catch (error) {
    const status = (error as { status?: number })?.status || 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to update automatic parcel assignment settings." },
      { status }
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

  let body: Record<string, unknown> = {};
  try {
    const raw = await request.text();
    body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const action = String(body.action || "run_auto_assign").trim();
  const actorName = String(context.profile?.full_name || context.user.email || context.user.role);

  try {
    if (action === "run_auto_assign") {
      const parcelIds = Array.isArray(body.parcelIds)
        ? body.parcelIds.map(String).filter(Boolean)
        : undefined;
      const result = await runAutomaticParcelAssignment(context.serviceClient, {
        parcelIds,
        actorId: context.user.id,
        actorName,
        triggeredBy: "manual_run",
        respectEnabledFlag: false,
      });
      const snapshot = await getAutoParcelAssignmentSnapshot(context.serviceClient);
      return NextResponse.json({ ...result, snapshot });
    }

    if (action === "reassign_parcel") {
      const result = await reassignParcelToDriver(
        context.serviceClient,
        {
          parcelId: String(body.parcelId || ""),
          targetDriverId: String(body.targetDriverId || ""),
          targetVehicleId: body.targetVehicleId ? String(body.targetVehicleId) : null,
          allowZoneOverride: Boolean(body.allowZoneOverride),
          reason: body.reason ? String(body.reason) : null,
        },
        {
          id: context.user.id,
          name: actorName,
          role: context.user.role,
        }
      );
      const snapshot = await getAutoParcelAssignmentSnapshot(context.serviceClient);
      return NextResponse.json({ ...result, snapshot });
    }

    return NextResponse.json({ error: `Unsupported action: ${action}` }, { status: 400 });
  } catch (error) {
    const status = (error as { status?: number })?.status || 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Automatic parcel assignment action failed." },
      { status }
    );
  }
}
