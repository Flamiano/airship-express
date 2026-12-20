import { NextResponse } from "next/server";
import { hasPermission } from "../../lib/permissions";
import { authenticateFtmRequest } from "../../lib/server/ftmRequestAuth";
import { getAirshipCouriers } from "../../lib/server/ftmCourier";
import {
  listIncomingTransportationRequests,
  syncIncomingSupplyChainDeliveryRequests,
} from "../../lib/server/ftmIncomingTransport";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;

  if (!hasPermission(context.user.role, "vrds", "view")) {
    return NextResponse.json({ error: "Permission denied: vrds.view" }, { status: 403 });
  }

  const url = new URL(request.url);
  const status = url.searchParams.get("status") || undefined;
  const priority = url.searchParams.get("priority") || undefined;
  const source = url.searchParams.get("source") || undefined;
  const search = url.searchParams.get("search") || undefined;
  const includeResources = url.searchParams.get("includeResources") === "true";

  const canManage = ["admin", "fleet_manager"].includes(context.user.role);

  try {
    // Non-blocking read-only discovery of newly submitted Supply Chain delivery requests
    const intakeSync = await syncIncomingSupplyChainDeliveryRequests(context.serviceClient).catch(
      (err) => ({
        imported: 0,
        warnings: [err instanceof Error ? err.message : "Supply Chain delivery discovery skipped."],
      })
    );

    const requests = await listIncomingTransportationRequests(context.serviceClient, {
      status,
      priority,
      source,
      search,
    });

    const summary = {
      total: requests.length,
      pending_review: requests.filter((r) => ["pending_review", "clarification_requested"].includes(r.status)).length,
      approved_or_assigned: requests.filter((r) => ["approved", "scheduled", "assigned"].includes(r.status)).length,
      in_transit: requests.filter((r) =>
        ["partially_picked_up", "in_transit", "partially_delivered", "returning"].includes(r.status)
      ).length,
      completed: requests.filter((r) => r.status === "completed").length,
      rejected: requests.filter((r) => r.status === "rejected" || r.status === "cancelled" || r.status === "returned").length,
      sync_failed_items: requests.reduce(
        (sum, r) => sum + r.items.filter((i) => i.sc_sync_status === "sync_failed").length,
        0
      ),
    };

    if (!includeResources) {
      return NextResponse.json({ requests, summary, canManage, warnings: intakeSync.warnings });
    }

    const couriers = await getAirshipCouriers(context.serviceClient);
    const courierIds = couriers.map((c) => c.id);

    const [vehiclesRes, driversRes, routePlansRes] = await Promise.all([
      courierIds.length
        ? context.serviceClient
            .from("vehicles")
            .select("id, plate_number, vehicle_type, manufacturer, model, capacity_kg, status, availability, assignment_status, courier_id")
            .in("courier_id", courierIds)
            .order("plate_number", { ascending: true })
        : Promise.resolve({ data: [], error: null }),
      courierIds.length
        ? context.serviceClient
            .from("users")
            .select("id, full_name, email, phone, is_active, dispatch_status, courier_id")
            .eq("role", "driver")
            .in("courier_id", courierIds)
            .order("full_name", { ascending: true })
        : Promise.resolve({ data: [], error: null }),
      courierIds.length
        ? context.serviceClient
            .from("route_plans")
            .select("id, name, pickup_location, status, scheduled_at, expected_arrival, courier_id")
            .in("courier_id", courierIds)
            .in("status", ["draft", "approved", "active", "assigned"])
            .order("created_at", { ascending: false })
            .limit(50)
        : Promise.resolve({ data: [], error: null }),
    ]);

    return NextResponse.json({
      requests,
      summary,
      canManage,
      warnings: intakeSync.warnings,
      resources: {
        vehicles: vehiclesRes.error ? [] : vehiclesRes.data || [],
        drivers: driversRes.error ? [] : driversRes.data || [],
        routePlans: routePlansRes.error ? [] : routePlansRes.data || [],
      },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to load incoming supply delivery requests." }, { status: 500 });
  }
}
