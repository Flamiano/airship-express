import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import { createFtmServiceClient } from "../../../lib/server/ftmSupabase";
import {
  getFreightIntegrationSnapshot,
  retryFailedFreightSyncs,
  syncEligibleFreightShipments,
  verifyFreightWebhookAuth,
} from "../../../lib/server/ftmFreightIntegration";
import {
  loadAutoParcelAssignmentSettings,
  runAutomaticParcelAssignment,
} from "../../../lib/server/ftmAutoParcelAssignment";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AUTO_SYNC_COOLDOWN_MS = 30_000;

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "vrds", "view")) {
    return NextResponse.json({ error: "Permission denied: vrds.view" }, { status: 403 });
  }

  const url = new URL(request.url);
  const autoSync = url.searchParams.get("autoSync") === "true" || url.searchParams.get("autoSync") === "1";

  let syncResult: Awaited<ReturnType<typeof syncEligibleFreightShipments>> | null = null;
  let autoAssignment: Awaited<ReturnType<typeof runAutomaticParcelAssignment>> | null = null;
  if (autoSync) {
    syncResult = await syncEligibleFreightShipments(context.serviceClient, {
      cooldownMs: AUTO_SYNC_COOLDOWN_MS,
    });
    if (syncResult && syncResult.ingested > 0) {
      try {
        const { settings } = await loadAutoParcelAssignmentSettings(context.serviceClient);
        if (settings.enabled && settings.autoSyncOnFreightImport) {
          autoAssignment = await runAutomaticParcelAssignment(context.serviceClient, {
            triggeredBy: "freight_auto_sync",
            respectEnabledFlag: true,
          });
        }
      } catch (autoErr) {
        console.warn("[freight-integration/sync] Non-blocking auto-assignment warning:", autoErr);
      }
    }
  }

  const snapshot = await getFreightIntegrationSnapshot(context.serviceClient, { probeHealth: true });
  return NextResponse.json({
    ...snapshot,
    syncResult,
    autoAssignment,
  });
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  const webhookAuth = verifyFreightWebhookAuth(request, rawBody);

  let serviceClient = createFtmServiceClient();
  if (!webhookAuth.ok) {
    const auth = await authenticateFtmRequest(request);
    if (!("context" in auth)) return auth.response;
    if (!hasPermission(auth.context.user.role, "vrds", "update")) {
      return NextResponse.json({ error: "Permission denied: vrds.update" }, { status: 403 });
    }
    serviceClient = auth.context.serviceClient;
  }

  if (!serviceClient) {
    return NextResponse.json({ error: "FTM service role is not configured." }, { status: 503 });
  }

  let body: { retryFailed?: boolean } = {};
  try {
    body = rawBody ? (JSON.parse(rawBody) as { retryFailed?: boolean }) : {};
  } catch {
    body = {};
  }

  const syncResult = await syncEligibleFreightShipments(serviceClient, { cooldownMs: 0 });
  const retryResult = body.retryFailed ? await retryFailedFreightSyncs(serviceClient) : null;
  let autoAssignment: Awaited<ReturnType<typeof runAutomaticParcelAssignment>> | null = null;
  if (syncResult.ingested > 0) {
    try {
      const { settings } = await loadAutoParcelAssignmentSettings(serviceClient);
      if (settings.enabled && settings.autoSyncOnFreightImport) {
        autoAssignment = await runAutomaticParcelAssignment(serviceClient, {
          triggeredBy: webhookAuth.ok ? "freight_webhook_auto_assign" : "freight_manual_sync_auto_assign",
          respectEnabledFlag: true,
        });
      }
    } catch (autoErr) {
      console.warn("[freight-integration/sync] Non-blocking auto-assignment warning:", autoErr);
    }
  }
  const snapshot = await getFreightIntegrationSnapshot(serviceClient, { probeHealth: true });

  return NextResponse.json({
    ok: true,
    syncResult,
    retryResult,
    autoAssignment,
    ...snapshot,
  });
}
