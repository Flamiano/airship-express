import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import { belongsToAirshipCourier, getAirshipCouriers } from "../../../lib/server/ftmCourier";
import { normalizeVehicle } from "../../../lib/server/ftmVehicles";
import { createFtmOwnedParcelClient } from "../../../lib/server/ftmSupabase";
import { getActiveDesignatedVehicles } from "../../../lib/server/ftmDesignatedVehicles";
import { buildFvmAnalytics, type FvmAnalyticsGranularity } from "../../../lib/fvmAnalytics";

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
  if (!hasPermission(context.user.role, "fvm", "view")) {
    return NextResponse.json({ error: "Permission denied: fvm.view" }, { status: 403 });
  }

  const url = new URL(request.url);
  const rawGran = url.searchParams.get("granularity") || "daily";
  const granularity: FvmAnalyticsGranularity =
    rawGran === "weekly" || rawGran === "monthly" ? rawGran : "daily";
  const vehicleFilter = url.searchParams.get("vehicle_id")?.trim() || "all";
  const warnings: string[] = [];

  let couriers;
  try {
    couriers = await getAirshipCouriers(context.serviceClient);
  } catch (error) {
    return NextResponse.json(
      { error: "Unable to resolve Airship Express scope.", details: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
  const courierIds = new Set<string>(couriers.map((c) => String(c.id)));
  const emptyPayload = () =>
    buildFvmAnalytics({
      vehicles: [],
      trips: [],
      parcels: [],
      supplyItems: [],
      maintenance: [],
      designatedByVehicleId: new Map(),
      barangaysByDriverId: new Map(),
      driverNameById: new Map(),
      granularity,
      vehicleFilter,
    });

  if (!courierIds.size) {
    return NextResponse.json({ synced_at: new Date().toISOString(), ...emptyPayload(), warnings });
  }

  const { data: rawVehicles, error: vehErr } = await context.serviceClient
    .from("vehicles")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(1000);
  if (vehErr) {
    return NextResponse.json({ error: "Unable to load fleet vehicles.", details: vehErr.message }, { status: 500 });
  }

  const courierById = new Map(couriers.map((c) => [c.id, c.name]));
  const vehicles = ((rawVehicles || []) as AnyRow[])
    .map((v) =>
      normalizeVehicle({
        ...v,
        courier: courierById.get(String(v.courier_id || "")) || v.courier || v.courier_name || v.courierName || null,
      })
    )
    .filter((v) => belongsToAirshipCourier(v, courierIds));

  const vehicleIds = vehicles.map((v) => String(v.id || v.vehicle_id || "")).filter(Boolean);
  if (!vehicleIds.length) {
    return NextResponse.json({ synced_at: new Date().toISOString(), ...emptyPayload(), warnings });
  }

  const dateKey = todayManilaDateKey();
  const [tripsRes, maintRes, designatedRes, areaRes] = await Promise.all([
    context.serviceClient
      .from("trips")
      .select("*")
      .in("vehicle_id", vehicleIds)
      .order("created_at", { ascending: false })
      .limit(2000),
    context.serviceClient
      .from("maintenance_history")
      .select("*")
      .in("vehicle_id", vehicleIds)
      .limit(2000),
    getActiveDesignatedVehicles(context.serviceClient).catch(() => ({
      links: [],
      byDriverId: new Map(),
      byVehicleId: new Map(),
    })),
    context.serviceClient
      .from("ftm_motorcycle_area_assignments")
      .select("*")
      .eq("assignment_date", dateKey),
  ]);

  if (tripsRes.error) warnings.push(`Trips unavailable: ${tripsRes.error.message}`);
  if (maintRes.error && !isMissingTableOrCol(maintRes.error)) {
    warnings.push(`Maintenance unavailable: ${maintRes.error.message}`);
  }
  if (areaRes.error && !isMissingTableOrCol(areaRes.error)) {
    warnings.push(`Barangay area assignments unavailable: ${areaRes.error.message}`);
  }

  const trips = tripsRes.error ? [] : ((tripsRes.data || []) as AnyRow[]);
  const tripIds = trips.map((t) => String(t.id || "")).filter(Boolean);
  const maintenance = maintRes.error ? [] : ((maintRes.data || []) as AnyRow[]);

  // Fetch parcels, supplies, and driver names strictly from Supabase
  const parcelClient = createFtmOwnedParcelClient();
  const [parcelsRes, suppliesRes] = await Promise.all([
    parcelClient
      ? parcelClient
          .from("parcels")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(2000)
      : Promise.resolve({ data: [], error: { message: "Parcel database not configured" } }),
    tripIds.length
      ? context.serviceClient
          .from("trip_supply_items")
          .select("*")
          .in("trip_id", tripIds.slice(0, 500))
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (parcelsRes.error && !isMissingTableOrCol(parcelsRes.error)) {
    warnings.push(`Parcels unavailable: ${parcelsRes.error.message}`);
  }
  if (suppliesRes.error && !isMissingTableOrCol(suppliesRes.error)) {
    warnings.push(`Supply items unavailable: ${suppliesRes.error.message}`);
  }

  const parcels = parcelsRes.error ? [] : ((parcelsRes.data || []) as AnyRow[]);
  const supplyItems = suppliesRes.error ? [] : ((suppliesRes.data || []) as AnyRow[]);

  const driverIds = [...new Set([
    ...trips.map((t) => String(t.driver_id || "")),
    ...[...designatedRes.byVehicleId.values()].map((d) => d.driverId),
  ].filter(Boolean))];
  const driverNameById = new Map<string, string>();
  if (driverIds.length) {
    const { data: drivers } = await context.serviceClient.from("users").select("id, full_name").in("id", driverIds);
    for (const d of ((drivers || []) as AnyRow[])) {
      if (d.id && d.full_name) driverNameById.set(String(d.id), String(d.full_name));
    }
  }

  const barangaysByDriverId = new Map<string, string[]>();
  if (!areaRes.error) {
    for (const row of ((areaRes.data || []) as AnyRow[])) {
      const did = String(row.driver_id || "").trim();
      if (!did) continue;
      const labels = extractBarangays(row);
      if (labels.length) {
        barangaysByDriverId.set(did, [...new Set([...(barangaysByDriverId.get(did) || []), ...labels])].slice(0, 2));
      }
    }
  }

  const designatedByVehicleId = new Map<string, { driverId: string; driverName: string }>();
  for (const [vid, link] of designatedRes.byVehicleId.entries()) {
    designatedByVehicleId.set(vid, { driverId: link.driverId, driverName: link.driverName });
  }

  const payload = buildFvmAnalytics({
    vehicles,
    trips,
    parcels,
    supplyItems,
    maintenance,
    designatedByVehicleId,
    barangaysByDriverId,
    driverNameById,
    granularity,
    vehicleFilter,
  });

  return NextResponse.json({
    synced_at: new Date().toISOString(),
    ...payload,
    warnings,
  });
}
