import { NextResponse } from "next/server";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });

  const startedAt = Date.now();
  const databaseStartedAt = Date.now();
  const { error: databaseError } = await auth.context.serviceClient.from("vehicles").select("id").limit(1);
  const databaseLatencyMs = Date.now() - databaseStartedAt;

  const routingStartedAt = Date.now();
  let routingStatus: "available" | "unavailable" = "unavailable";
  let routingDetail = "OSRM probe failed.";
  try {
    const response = await fetch("https://router.project-osrm.org/route/v1/driving/121.0,14.5;121.01,14.51?overview=false", { cache: "no-store", signal: AbortSignal.timeout(5000) });
    const result = await response.json().catch(() => ({}));
    if (response.ok && result.code === "Ok") {
      routingStatus = "available";
      routingDetail = "OSRM returned a valid route response.";
    } else {
      routingDetail = `OSRM returned HTTP ${response.status}.`;
    }
  } catch (error) {
    routingDetail = error instanceof Error ? error.name === "TimeoutError" ? "OSRM health check timed out." : error.message : "OSRM health check failed.";
  }

  return NextResponse.json({
    application: { status: "available", responseMs: Date.now() - startedAt, nodeVersion: process.version, uptimeSeconds: Math.floor(process.uptime()) },
    database: { status: databaseError ? "unavailable" : "available", responseMs: databaseLatencyMs, detail: databaseError ? databaseError.message : "FTM vehicle table query succeeded." },
    routing: { status: routingStatus, responseMs: Date.now() - routingStartedAt, detail: routingDetail },
    checkedAt: new Date().toISOString(),
  });
}
