import { NextResponse } from "next/server";
import { createFtmServiceClient, getFtmFreightConfig } from "../../../../lib/server/ftmSupabase";
import {
  getFreightIntegrationSnapshot,
  ingestFreightShipment,
  verifyFreightWebhookAuth,
} from "../../../../lib/server/ftmFreightIntegration";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = verifyFreightWebhookAuth(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const serviceClient = createFtmServiceClient();
  if (!serviceClient) {
    return NextResponse.json({ error: "FTM service role is not configured." }, { status: 503 });
  }

  const config = getFtmFreightConfig();
  const snapshot = await getFreightIntegrationSnapshot(serviceClient, { probeHealth: true });
  return NextResponse.json({
    ok: true,
    authMethod: auth.method,
    integration: "FTM <-> Freight & Shipment",
    configured: config.configured,
    primaryChannel: snapshot.primaryChannel,
    health: snapshot.health,
    migrationPending: snapshot.migrationPending,
    supportedOutboundStatuses: [
      "Picked Up",
      "In Transit",
      "Out for Delivery",
      "Delivered",
      "Delivery Failed",
      "Returned",
      "Cancelled",
    ],
    summary: snapshot.summary,
  });
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  const auth = verifyFreightWebhookAuth(request, rawBody);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const serviceClient = createFtmServiceClient();
  if (!serviceClient) {
    return NextResponse.json({ error: "FTM service role is not configured." }, { status: 503 });
  }

  let parsed: Record<string, unknown> | Array<Record<string, unknown>>;
  try {
    parsed = JSON.parse(rawBody || "{}") as typeof parsed;
  } catch {
    return NextResponse.json({ error: "A valid JSON payload is required." }, { status: 400 });
  }

  const items: Array<Record<string, unknown>> = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.shipments)
      ? (parsed.shipments as Array<Record<string, unknown>>)
      : [parsed as Record<string, unknown>];

  if (!items.length) {
    return NextResponse.json({ error: "At least one Freight shipment payload is required." }, { status: 400 });
  }
  if (items.length > 100) {
    return NextResponse.json({ error: "Batch ingestion is limited to 100 shipments per request." }, { status: 400 });
  }

  const results: Array<{
    ok: boolean;
    duplicate: boolean;
    ftmParcelId?: string | null;
    freightShipmentId?: string | null;
    freightDispatchId?: string | null;
    ackStatus?: string;
    migrationPending?: boolean;
    error?: string;
  }> = [];
  for (const item of items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      results.push({ ok: false, duplicate: false, error: "Each shipment item must be a JSON object." });
      continue;
    }
    const dispatchObj =
      item.dispatch && typeof item.dispatch === "object" && !Array.isArray(item.dispatch)
        ? (item.dispatch as Record<string, unknown>)
        : item.dispatch_id
          ? { id: item.dispatch_id, shipment_id: item.shipment_id ?? item.id }
          : null;
    const res = await ingestFreightShipment(serviceClient, item, {
      dispatchRecord: dispatchObj,
      sourceChannel: "freight_webhook_push",
    });
    results.push(res);
  }

  const ingestedCount = results.filter((r) => r.ok && !r.duplicate).length;
  const duplicateCount = results.filter((r) => r.ok && r.duplicate).length;
  const errorCount = results.filter((r) => !r.ok).length;

  if (items.length === 1 && errorCount === 1) {
    return NextResponse.json(
      { ok: false, error: results[0].error || "Invalid Freight shipment payload.", results },
      { status: 400 },
    );
  }

  return NextResponse.json(
    {
      ok: errorCount === 0,
      received: ingestedCount,
      duplicates: duplicateCount,
      errors: errorCount,
      results,
    },
    { status: ingestedCount > 0 ? 201 : 200 },
  );
}
