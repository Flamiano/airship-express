import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import {
  getActiveDesignatedVehicles,
  setDriverDesignatedVehicle,
} from "../../../lib/server/ftmDesignatedVehicles";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;

  const isDriver = context.user.role === "driver";
  const allowed =
    isDriver ||
    hasPermission(context.user.role, "vrds", "view") ||
    hasPermission(context.user.role, "fvm", "view") ||
    hasPermission(context.user.role, "driverPerformance", "view");
  if (!allowed) {
    return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  }

  try {
    const { links } = await getActiveDesignatedVehicles(context.serviceClient);
    return NextResponse.json({
      links: isDriver ? links.filter((l) => l.driverId === context.user.id) : links,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to load designated vehicles." },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;

  if (context.user.role !== "admin") {
    return NextResponse.json(
      { error: "Administrator access is required to update designated vehicles." },
      { status: 403 }
    );
  }

  let body: { driverId?: string; vehicleId?: string | null; remarks?: string | null };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }

  const driverId = String(body.driverId || "").trim();
  if (!driverId) {
    return NextResponse.json({ error: "driverId is required." }, { status: 400 });
  }

  try {
    const link = await setDriverDesignatedVehicle(context.serviceClient, {
      driverId,
      vehicleId: body.vehicleId ? String(body.vehicleId).trim() : null,
      actorId: context.user.id,
      remarks: typeof body.remarks === "string" ? body.remarks : null,
    });
    const { links } = await getActiveDesignatedVehicles(context.serviceClient);
    return NextResponse.json({ ok: true, link, links });
  } catch (error) {
    const err = error as Error & { status?: number };
    return NextResponse.json(
      { error: err.message || "Unable to update designated vehicle." },
      { status: err.status || 500 }
    );
  }
}
