import { NextResponse } from "next/server";
import { hasPermission } from "../../../../lib/permissions";
import { authenticateFtmRequest, type FtmRequestContext } from "../../../../lib/server/ftmRequestAuth";
import { belongsToAirshipCourier, getAirshipCouriers } from "../../../../lib/server/ftmCourier";
import { createFtmOwnedParcelClient } from "../../../../lib/server/ftmSupabase";
import { syncTransportRequestFromTrip } from "../../../../lib/server/ftmIncomingTransport";

export const dynamic = "force-dynamic";

const CARGO_STATUSES = new Set(["pending", "loaded", "in_transit", "delivered", "issue"]);
type Params = { params: Promise<{ id: string }> };

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error || "Unknown error");
}

function getParcelIds(trip: Record<string, unknown>, booking?: Record<string, unknown>, routePlan?: Record<string, unknown>) {
  const cargoDescription = String(booking?.cargo_description || "");
  const encodedIds = cargoDescription.match(/parcel_ids=([^;\s]+)/i)?.[1]?.split(",").map((id) => id.trim()).filter(Boolean) || [];
  const bookingIds = Array.isArray(booking?.parcel_ids) ? booking.parcel_ids.map(String) : [];
  const tripIds = Array.isArray(trip.parcel_ids) ? trip.parcel_ids.map(String) : [];
  const details = (routePlan?.route_details || routePlan?.routeDetails || {}) as Record<string, unknown>;
  const planIds = Array.isArray(details.included_parcel_ids) ? details.included_parcel_ids.map(String) : [];
  return [...new Set([...tripIds, ...bookingIds, ...encodedIds, ...planIds].filter(Boolean))];
}

function isSupplyTrip(booking?: Record<string, unknown> | null, routePlan?: Record<string, unknown> | null) {
  const details = (routePlan?.route_details || routePlan?.routeDetails || {}) as Record<string, unknown>;
  const purpose = [details.transport_purpose, details.purpose, booking?.transport_purpose].map((value) => String(value || "").toLowerCase()).join(" ");
  const manifest = [details.supply_manifest, details.supplyManifest, details.cargo_description, booking?.supply_manifest, booking?.cargo_description]
    .map((value) => String(value || "").toLowerCase()).join(" ");
  return purpose.includes("supply") || manifest.includes("supply");
}

async function loadScopedTrip(context: FtmRequestContext, id: string) {
  const { data: trip, error } = await context.serviceClient.from("trips").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`Unable to load trip: ${error.message}`);
  if (!trip) return { trip: null, booking: null, routePlan: null };

  const couriers = await getAirshipCouriers(context.serviceClient);
  const courierIds = new Set(couriers.map((courier) => courier.id));
  const [bookingResult, vehicleResult] = await Promise.all([
    trip.booking_id ? context.serviceClient.from("bookings").select("*").eq("id", trip.booking_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    trip.vehicle_id ? context.serviceClient.from("vehicles").select("id,courier_id").eq("id", trip.vehicle_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);
  if (bookingResult.error) throw new Error(`Unable to load linked booking: ${bookingResult.error.message}`);
  if (vehicleResult.error) throw new Error(`Unable to verify linked vehicle: ${vehicleResult.error.message}`);
  const booking = bookingResult.data;
  const routePlanId = String(trip.route_plan_id || booking?.route_plan_id || "");
  const routePlanResult = routePlanId
    ? await context.serviceClient.from("route_plans").select("*").eq("id", routePlanId).maybeSingle()
    : { data: null, error: null };
  if (routePlanResult.error) throw new Error(`Unable to verify linked route: ${routePlanResult.error.message}`);
  const routePlan = routePlanResult.data;
  const scoped = belongsToAirshipCourier(trip, courierIds)
    || Boolean(vehicleResult.data && belongsToAirshipCourier(vehicleResult.data, courierIds))
    || Boolean(booking && belongsToAirshipCourier(booking, courierIds))
    || Boolean(routePlan && belongsToAirshipCourier(routePlan, courierIds));
  if (!scoped) return { trip: null, booking: null, routePlan: null };
  return { trip, booking, routePlan };
}

export async function GET(_request: Request, { params }: Params) {
  const { id } = await params;
  const auth = await authenticateFtmRequest(_request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "fvm", "view") && !hasPermission(context.user.role, "vrds", "view")) {
    return NextResponse.json({ error: "Permission denied: fvm.view or vrds.view" }, { status: 403 });
  }
  try {
    const { trip, booking, routePlan } = await loadScopedTrip(context, id);
    if (!trip) return NextResponse.json({ error: "Trip not found" }, { status: 404 });
    const [{ data: supplyItems, error: supplyError }, parcelResult] = await Promise.all([
      context.serviceClient.from("trip_supply_items").select("*").eq("trip_id", id).order("created_at", { ascending: true }),
      (async () => {
        const parcelIds = getParcelIds(trip, booking || undefined, routePlan || undefined);
        if (!parcelIds.length) return { data: [], error: null };
        const parcelClient = createFtmOwnedParcelClient();
        if (!parcelClient) return { data: null, error: { message: "Parcel database is not configured." } };
        return parcelClient.from("parcels").select("*").in("id", parcelIds);
      })(),
    ]);
    const supplyTableMissing = Boolean(supplyError && /could not find the table|schema cache|relation .* does not exist/i.test(supplyError.message));
    if (supplyError && !supplyTableMissing) return NextResponse.json({ error: `Unable to load supply item records: ${supplyError.message}` }, { status: 503 });
    if (parcelResult.error) return NextResponse.json({ error: `Unable to load the linked parcel manifest: ${parcelResult.error.message}` }, { status: 503 });
    const itemIds = (supplyItems || []).map((item) => String(item.id));
    const { data: events, error: eventError } = itemIds.length
      ? await context.serviceClient.from("trip_supply_item_events").select("*").in("supply_item_id", itemIds).order("created_at", { ascending: true })
      : { data: [], error: null };
    if (eventError && !/could not find the table|schema cache|relation .* does not exist/i.test(eventError.message)) return NextResponse.json({ error: `Unable to load supply status history: ${eventError.message}` }, { status: 503 });
    const supplyStorageAvailable = !supplyTableMissing && !eventError;
    const supplyPurpose = isSupplyTrip(booking, routePlan);
    const cargoType = supplyPurpose ? "company_supply" : getParcelIds(trip, booking || undefined, routePlan || undefined).length ? "business_parcel" : "unclassified";
    return NextResponse.json({ cargo_type: cargoType, supply_storage_available: supplyStorageAvailable, parcels: parcelResult.data || [], supply_items: supplyItems || [], supply_events: events || [] });
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error) }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "fvm", "update") && !hasPermission(context.user.role, "vrds", "update")) {
    return NextResponse.json({ error: "Permission denied: fvm.update or vrds.update" }, { status: 403 });
  }
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 }); }
  const itemName = String(body.item_name ?? body.itemName ?? "").trim();
  const quantity = Number(body.quantity);
  const unit = String(body.unit || "unit").trim();
  const weightKg = body.weight_kg == null || body.weight_kg === "" ? null : Number(body.weight_kg);
  if (!itemName || itemName.length > 160 || !Number.isFinite(quantity) || quantity <= 0 || !unit || unit.length > 40 || (weightKg !== null && (!Number.isFinite(weightKg) || weightKg < 0))) {
    return NextResponse.json({ error: "Item name, positive quantity, unit, and a valid optional weight are required." }, { status: 400 });
  }
  try {
    const { trip, booking, routePlan } = await loadScopedTrip(context, id);
    if (!trip) return NextResponse.json({ error: "Trip not found" }, { status: 404 });
    if (!isSupplyTrip(booking, routePlan)) return NextResponse.json({ error: "Supply items can only be added to a company-supply trip." }, { status: 409 });
    const { data: item, error } = await context.serviceClient.from("trip_supply_items").insert({
      trip_id: id,
      item_name: itemName,
      description: String(body.description || "").trim() || null,
      quantity,
      unit,
      weight_kg: weightKg,
      receiving_department: String(body.receiving_department || "").trim() || null,
      delivery_location: String(body.delivery_location || "").trim() || null,
      status: "pending",
      notes: String(body.notes || "").trim() || null,
      created_by: context.user.id,
    }).select("*").single();
    if (error) return NextResponse.json({ error: `Unable to save supply item. Apply migration 20261129_create_trip_supply_items.sql if this table is missing. ${error.message}` }, { status: 503 });
    const { error: eventError } = await context.serviceClient.from("trip_supply_item_events").insert({
      supply_item_id: item.id,
      trip_id: id,
      status: "pending",
      remarks: "Item added to trip manifest",
      created_by: context.user.id,
    });
    if (eventError) return NextResponse.json({ error: `Item was saved, but its status history could not be recorded: ${eventError.message}` }, { status: 500 });
    return NextResponse.json(item, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error) }, { status: 500 });
  }
}

export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "fvm", "update") && !hasPermission(context.user.role, "vrds", "update")) {
    return NextResponse.json({ error: "Permission denied: fvm.update or vrds.update" }, { status: 403 });
  }
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 }); }
  const itemId = String(body.item_id || "");
  const status = String(body.status || "").trim().toLowerCase();
  if (!itemId || !CARGO_STATUSES.has(status)) return NextResponse.json({ error: "A valid item_id and cargo status are required." }, { status: 400 });
  try {
    const { trip } = await loadScopedTrip(context, id);
    if (!trip) return NextResponse.json({ error: "Trip not found" }, { status: 404 });
    const { data: item, error } = await context.serviceClient.from("trip_supply_items").update({ status, updated_at: new Date().toISOString() }).eq("id", itemId).eq("trip_id", id).select("*").maybeSingle();
    if (error) return NextResponse.json({ error: `Unable to update supply item: ${error.message}` }, { status: 500 });
    if (!item) return NextResponse.json({ error: "Supply item not found for this trip." }, { status: 404 });
    const { error: eventError } = await context.serviceClient.from("trip_supply_item_events").insert({
      supply_item_id: itemId,
      trip_id: id,
      status,
      remarks: String(body.remarks || "").trim() || null,
      created_by: context.user.id,
    });
    if (eventError) return NextResponse.json({ error: `Status changed, but its history could not be recorded: ${eventError.message}` }, { status: 500 });
    if (trip.booking_id && (status === "in_transit" || status === "delivered")) {
      const scMatch = String(item.notes || "").match(/SC_ITEM_ID=([^\s;|,]+)/);
      if (scMatch?.[1]) {
        await syncTransportRequestFromTrip(
          context,
          String(trip.booking_id),
          status === "delivered" ? "deliver" : "pickup",
          {
            scItemIds: [scMatch[1]],
            remarks: String(body.remarks || "").trim() || undefined,
          }
        );
      }
    }
    return NextResponse.json(item);
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error) }, { status: 500 });
  }
}
