import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import { belongsToAirshipCourier, getAirshipCouriers } from "../../../lib/server/ftmCourier";
import { normalizeVehicle } from "../../../lib/server/ftmVehicles";
import { createFtmOwnedParcelClient } from "../../../lib/server/ftmSupabase";
import { getActiveDesignatedVehicles } from "../../../lib/server/ftmDesignatedVehicles";
import { listBranches } from "../../../lib/server/ftmBranchLocations";
import { listIncomingTransportationRequests } from "../../../lib/server/ftmIncomingTransport";
import { buildVrdsHistory } from "../../../lib/vrdsHistory";

export const dynamic = "force-dynamic";

type AnyRow = Record<string, unknown>;

function todayManilaDateKey(): string {
  return new Date(Date.now() + 8 * 60 * 60_000).toISOString().slice(0, 10);
}

function isMissingTableOrCol(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: string; message?: string };
  return (
    e.code === "42P01" ||
    e.code === "PGRST205" ||
    e.code === "42703" ||
    /could not find the table|does not exist|schema cache/i.test(String(e.message || ""))
  );
}

function extractBarangays(row: AnyRow): string[] {
  const out = new Set<string>();
  const add = (value: unknown) => {
    const clean = String(value || "").trim();
    if (clean) out.add(clean);
  };
  for (const field of ["assigned_areas", "designated_barangays", "assigned_barangays", "barangays", "coverage_areas"]) {
    const arr = row[field];
    if (Array.isArray(arr)) {
      for (const item of arr) {
        if (typeof item === "string") add(item);
        else if (item && typeof item === "object") {
          const obj = item as AnyRow;
          add(obj.label || obj.barangay || obj.area || obj.name);
        }
      }
    }
  }
  add(row.primary_barangay);
  add(row.secondary_barangay);
  return [...out];
}

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "vrds", "view")) {
    return NextResponse.json({ error: "Permission denied: vrds.view" }, { status: 403 });
  }

  const warnings: string[] = [];

  let couriers;
  try {
    couriers = await getAirshipCouriers(context.serviceClient);
  } catch (error) {
    return NextResponse.json(
      {
        error: "Unable to resolve Airship Express scope.",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
  const courierIds = new Set<string>(couriers.map((c) => String(c.id)));
  const courierById = new Map(couriers.map((c) => [String(c.id), c.name]));

  const dateKey = todayManilaDateKey();
  const parcelClient = createFtmOwnedParcelClient();

  const [
    vehiclesRes,
    tripsRes,
    driversRes,
    areaRes,
    designatedRes,
    branchesRes,
    requestsRes,
    parcelsRes,
  ] = await Promise.all([
    context.serviceClient.from("vehicles").select("*").limit(1000),
    context.serviceClient.from("trips").select("*").order("created_at", { ascending: false }).limit(2000),
    context.serviceClient.from("users").select("id, full_name, phone, role, courier_id").eq("role", "driver").limit(1000),
    context.serviceClient.from("ftm_motorcycle_area_assignments").select("*").eq("assignment_date", dateKey),
    getActiveDesignatedVehicles(context.serviceClient).catch(() => ({
      links: [],
      byDriverId: new Map(),
      byVehicleId: new Map(),
    })),
    listBranches(context.serviceClient, { status: "all", includeLocations: false }).catch(() => ({
      branches: [],
      migrationPending: true,
    })),
    listIncomingTransportationRequests(context.serviceClient).catch((err) => {
      warnings.push(`Supply transportation requests unavailable: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }),
    parcelClient
      ? parcelClient.from("parcels").select("*").order("created_at", { ascending: false }).limit(2000)
      : Promise.resolve({ data: [], error: { message: "Parcel database not configured" } }),
  ]);

  if (vehiclesRes.error) warnings.push(`Vehicles unavailable: ${vehiclesRes.error.message}`);
  if (tripsRes.error) warnings.push(`Trips unavailable: ${tripsRes.error.message}`);
  if (driversRes.error && !isMissingTableOrCol(driversRes.error)) warnings.push(`Drivers unavailable: ${driversRes.error.message}`);
  if (areaRes.error && !isMissingTableOrCol(areaRes.error)) warnings.push(`Barangay assignments unavailable: ${areaRes.error.message}`);
  if (parcelsRes.error && !isMissingTableOrCol(parcelsRes.error)) warnings.push(`Parcels unavailable: ${parcelsRes.error.message}`);

  const vehiclesById = new Map<string, AnyRow>();
  for (const raw of ((vehiclesRes.data || []) as AnyRow[])) {
    const normalized = normalizeVehicle({
      ...raw,
      courier: courierById.get(String(raw.courier_id || "")) || raw.courier || raw.courier_name || raw.courierName || null,
    });
    if (!courierIds.size || belongsToAirshipCourier(normalized, courierIds)) {
      const vid = String(normalized.id || normalized.vehicle_id || "").trim();
      if (vid) vehiclesById.set(vid, normalized);
    }
  }

  const trips = ((tripsRes.data || []) as AnyRow[]).filter((t) => {
    const vid = String(t.vehicle_id || "").trim();
    if (vid && vehiclesById.size && !vehiclesById.has(vid)) {
      // Allow trips linked directly to an Airship courier
      return courierIds.size > 0 && courierIds.has(String(t.courier_id || ""));
    }
    return true;
  });

  const tripIds = [...new Set(trips.map((t) => String(t.id || "")).filter(Boolean))];
  const bookingIds = [...new Set(trips.map((t) => String(t.booking_id || "")).filter(Boolean))];
  const routePlanIds = [...new Set(trips.map((t) => String(t.route_plan_id || "")).filter(Boolean))];

  const [
    stopsRes,
    eventsRes,
    proofRes,
    bookingsRes,
    routePlansRes,
    routePlansByTripRes,
    supplyItemsRes,
    supplyEventsRes,
  ] = await Promise.all([
    tripIds.length
      ? context.serviceClient.from("trip_stops").select("*").in("trip_id", tripIds.slice(0, 500))
      : Promise.resolve({ data: [], error: null }),
    tripIds.length
      ? context.serviceClient.from("trip_events").select("*").in("trip_id", tripIds.slice(0, 500)).order("created_at", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    tripIds.length
      ? context.serviceClient.from("proof_of_delivery").select("*").in("trip_id", tripIds.slice(0, 500))
      : Promise.resolve({ data: [], error: null }),
    bookingIds.length
      ? context.serviceClient.from("bookings").select("*").in("id", bookingIds.slice(0, 500))
      : Promise.resolve({ data: [], error: null }),
    routePlanIds.length
      ? context.serviceClient.from("route_plans").select("*").in("id", routePlanIds.slice(0, 500))
      : Promise.resolve({ data: [], error: null }),
    tripIds.length
      ? context.serviceClient.from("route_plans").select("*").in("trip_id", tripIds.slice(0, 500))
      : Promise.resolve({ data: [], error: null }),
    tripIds.length
      ? context.serviceClient.from("trip_supply_items").select("*").in("trip_id", tripIds.slice(0, 500))
      : Promise.resolve({ data: [], error: null }),
    tripIds.length
      ? context.serviceClient.from("trip_supply_item_events").select("*").in("trip_id", tripIds.slice(0, 500)).order("created_at", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
  ]);

  const groupByTrip = (rows: AnyRow[] | null | undefined) => {
    const map = new Map<string, AnyRow[]>();
    for (const row of rows || []) {
      const tid = String(row.trip_id || "").trim();
      if (!tid) continue;
      map.set(tid, [...(map.get(tid) || []), row]);
    }
    return map;
  };

  const proofByTripId = new Map<string, AnyRow>();
  if (!proofRes.error) {
    for (const row of ((proofRes.data || []) as AnyRow[])) {
      const tid = String(row.trip_id || "").trim();
      if (tid && !proofByTripId.has(tid)) proofByTripId.set(tid, row);
    }
  }

  const bookingsById = new Map<string, AnyRow>();
  if (!bookingsRes.error) {
    for (const row of ((bookingsRes.data || []) as AnyRow[])) {
      if (row.id != null) bookingsById.set(String(row.id), row);
    }
  }

  const routePlansById = new Map<string, AnyRow>();
  const routePlansByTripId = new Map<string, AnyRow>();
  for (const row of [
    ...(!routePlansRes.error ? ((routePlansRes.data || []) as AnyRow[]) : []),
    ...(!routePlansByTripRes.error ? ((routePlansByTripRes.data || []) as AnyRow[]) : []),
  ]) {
    if (row.id != null) routePlansById.set(String(row.id), row);
    if (row.trip_id) routePlansByTripId.set(String(row.trip_id), row);
  }

  const driversById = new Map<string, { fullName: string; phone: string | null }>();
  if (!driversRes.error) {
    for (const d of ((driversRes.data || []) as AnyRow[])) {
      if (d.id) {
        driversById.set(String(d.id), {
          fullName: String(d.full_name || "Driver"),
          phone: d.phone ? String(d.phone) : null,
        });
      }
    }
  }

  const barangaysByDriverId = new Map<string, string[]>();
  if (!areaRes.error) {
    for (const row of ((areaRes.data || []) as AnyRow[])) {
      const did = String(row.driver_id || "").trim();
      if (!did) continue;
      const labels = extractBarangays(row);
      if (labels.length) {
        barangaysByDriverId.set(
          did,
          [...new Set([...(barangaysByDriverId.get(did) || []), ...labels])].slice(0, 2)
        );
      }
    }
  }

  const designatedByVehicleId = new Map<string, { driverId: string; driverName: string }>();
  for (const [vid, link] of designatedRes.byVehicleId.entries()) {
    designatedByVehicleId.set(vid, { driverId: link.driverId, driverName: link.driverName });
  }

  const payload = buildVrdsHistory({
    trips,
    tripStopsByTripId: stopsRes.error ? new Map() : groupByTrip(stopsRes.data as AnyRow[]),
    tripEventsByTripId: eventsRes.error ? new Map() : groupByTrip(eventsRes.data as AnyRow[]),
    proofByTripId,
    bookingsById,
    routePlansById,
    routePlansByTripId,
    vehiclesById,
    driversById,
    designatedByVehicleId,
    barangaysByDriverId,
    branches: branchesRes.branches.map((b) => ({
      id: b.id,
      branch_code: b.branch_code,
      branch_name: b.branch_name,
      city_municipality: b.city_municipality,
    })),
    parcels: parcelsRes.error ? [] : ((parcelsRes.data || []) as AnyRow[]),
    tripSupplyItems: supplyItemsRes.error ? [] : ((supplyItemsRes.data || []) as AnyRow[]),
    supplyEventsByTripId: supplyEventsRes.error ? new Map() : groupByTrip(supplyEventsRes.data as AnyRow[]),
    incomingRequests: Array.isArray(requestsRes) ? requestsRes : [],
  });

  return NextResponse.json({
    synced_at: new Date().toISOString(),
    ...payload,
    warnings,
  });
}
