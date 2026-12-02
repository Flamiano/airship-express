import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import { createFtmSupplyChainClient } from "../../../lib/server/ftmSupabase";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (!hasPermission(auth.context.user.role, "vrds", "view")) {
    return NextResponse.json({ error: "Permission denied: vrds.view" }, { status: 403 });
  }

  let client;
  try {
    client = createFtmSupplyChainClient();
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to connect to Supply Chain inventory." }, { status: 503 });
  }

  const { data, error } = await client
    .from("inventory_items")
    .select("id,item_code,item_name,category,unit,current_stock,minimum_stock,quarantine_stock,storage_location,warehouse_storage_zone_id,status,is_active,description,updated_at")
    .order("item_name", { ascending: true })
    .limit(5000);

  if (error) {
    const missingSchema = /schema cache|does not exist|could not find/i.test(error.message);
    return NextResponse.json({ error: `Unable to load Supply Chain stock: ${error.message}` }, { status: missingSchema ? 503 : 500 });
  }

  return NextResponse.json({ items: data || [] });
}
