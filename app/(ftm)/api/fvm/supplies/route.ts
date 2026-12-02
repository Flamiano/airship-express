import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import { buildInventoryItemPayload } from "../../../lib/server/ftmInventory";
import { createFtmSupplyChainClient } from "../../../lib/server/ftmSupabase";

export const dynamic = "force-dynamic";

function hasSchemaCacheError(error: { message?: string } | null) {
  return Boolean(error?.message && /schema cache|does not exist|could not find/i.test(error.message));
}
function isRlsDenied(error: { message?: string } | null) {
  return Boolean(error?.message && /row-level security|permission denied|not authorized|insufficient privilege/i.test(error.message));
}

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "fvm", "view")) return NextResponse.json({ error: "Permission denied: fvm.view" }, { status: 403 });

  let client;
  try { client = createFtmSupplyChainClient(); } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to connect to Supply Chain inventory." }, { status: 503 }); }
  const [items, zones, suppliers] = await Promise.all([
    client.from("inventory_items").select("*").order("item_name", { ascending: true }).limit(5000),
    client.from("warehouse_storage_zones").select("*"),
    client.from("suppliers").select("*"),
  ]);
  if (items.error) return NextResponse.json({ error: `Unable to load Supply Chain inventory: ${items.error.message}` }, { status: hasSchemaCacheError(items.error) ? 503 : isRlsDenied(items.error) ? 403 : 500 });
  return NextResponse.json({
    items: items.data || [],
    zones: zones.error ? [] : zones.data || [],
    suppliers: suppliers.error ? [] : suppliers.data || [],
    lookupWarnings: [zones.error && `Warehouse zones unavailable: ${zones.error.message}`, suppliers.error && `Supplier directory unavailable: ${suppliers.error.message}`].filter(Boolean),
  });
}

export async function POST(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "fvm", "create")) return NextResponse.json({ error: "Permission denied: fvm.create" }, { status: 403 });
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 }); }
  const normalized = buildInventoryItemPayload(body);
  if (normalized.error) return NextResponse.json({ error: normalized.error }, { status: 400 });
  let client;
  try { client = createFtmSupplyChainClient(); } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to connect to Supply Chain inventory." }, { status: 503 }); }
  const { data, error } = await client.from("inventory_items").insert(normalized.payload).select("*").single();
  if (error) return NextResponse.json({ error: `Unable to create supply item: ${error.message}` }, { status: /duplicate|unique/i.test(error.message) ? 409 : isRlsDenied(error) ? 403 : 400 });
  return NextResponse.json(data, { status: 201 });
}
