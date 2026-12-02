import { NextResponse } from "next/server";
import { hasPermission } from "../../../../lib/permissions";
import { authenticateFtmRequest } from "../../../../lib/server/ftmRequestAuth";
import { buildInventoryItemPayload } from "../../../../lib/server/ftmInventory";
import { createFtmSupplyChainClient } from "../../../../lib/server/ftmSupabase";

type RouteContext = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";
function isRlsDenied(error: { message?: string } | null) {
  return Boolean(error?.message && /row-level security|permission denied|not authorized|insufficient privilege/i.test(error.message));
}

export async function PATCH(request: Request, { params }: RouteContext) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "fvm", "update")) return NextResponse.json({ error: "Permission denied: fvm.update" }, { status: 403 });
  const { id } = await params;
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 }); }
  const normalized = buildInventoryItemPayload(body, true);
  if (normalized.error) return NextResponse.json({ error: normalized.error }, { status: 400 });
  if (!Object.keys(normalized.payload || {}).some((key) => key !== "updated_by")) return NextResponse.json({ error: "No supply fields were provided." }, { status: 400 });
  let client;
  try { client = createFtmSupplyChainClient(); } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to connect to Supply Chain inventory." }, { status: 503 }); }
  const { data, error } = await client.from("inventory_items").update(normalized.payload).eq("id", id).select("*").maybeSingle();
  if (error) return NextResponse.json({ error: `Unable to update supply item: ${error.message}` }, { status: /duplicate|unique/i.test(error.message) ? 409 : isRlsDenied(error) ? 403 : 400 });
  if (!data) return NextResponse.json({ error: "Supply item not found." }, { status: 404 });
  return NextResponse.json(data);
}

export async function DELETE(request: Request, { params }: RouteContext) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "fvm", "delete")) return NextResponse.json({ error: "Permission denied: fvm.delete" }, { status: 403 });
  const { id } = await params;
  let client;
  try { client = createFtmSupplyChainClient(); } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to connect to Supply Chain inventory." }, { status: 503 }); }
  const { data, error } = await client.from("inventory_items").delete().eq("id", id).select("id").maybeSingle();
  if (error) return NextResponse.json({ error: `Unable to delete supply item: ${error.message}` }, { status: isRlsDenied(error) ? 403 : 409 });
  if (!data) return NextResponse.json({ error: "Supply item not found." }, { status: 404 });
  return NextResponse.json({ deleted: true, id });
}
