import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import { belongsToAirshipCourier, getAirshipCouriers } from "../../../lib/server/ftmCourier";
import { normalizeVehicle } from "../../../lib/server/ftmVehicles";
import { createFtmOwnedParcelClient } from "../../../lib/server/ftmSupabase";
import { getActiveDesignatedVehicles } from "../../../lib/server/ftmDesignatedVehicles";
import {
  buildFvmFleetOverview,
  buildVehicleCargoSnapshot,
  isAssignedPendingCargoTrip,
  type FvmVehicleCargoSnapshot,
} from "../../../lib/fvmCargoMonitoring";
import { isTripActiveWorkflow } from "../../../lib/tripWorkflow";

export const dynamic = "force-dynamic";

type AnyRow = Record<string, unknown>;

function todayManilaDateKey(): string {
  return new Date(Date.now() + 8 * 60 * 60_000).toISOString().slice(0, 10);
}

function isMissingTableOrColumnError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const msg = String((error as { message?: string }).message || "");
  const code = String((error as { code?: string }).code || "");
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    code === "42703" ||
    /could not find the table|does not exist|schema cache/i.test(msg)
  );
}

function parseTripNotesMetadata(notesText: unknown): {
  vehicle_inspection: Record<string, unknown> | null;
  cargo_acknowledgment: Record<string, unknown> | null;
} {
  const text = String(notesText || "");
  let vehicle_inspection: Record<string, unknown> | null = null;
  let cargo_acknowledgment: Record<string, unknown> | null = null;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    const inspMatch = /^\[VEHICLE_INSPECTION\s+([^\]]+)\]\s*(.*)$/.exec(trimmed);
    if (inspMatch) {
      const rest = inspMatch[2] || "";
      const noteMatch = /\bnote=(.+)$/.exec(rest);
      vehicle_inspection = {
        inspected_at: inspMatch[1].trim(),
        brakes_ok: /\bbrakes=OK\b/i.test(rest),
        tires_ok: /\btires=OK\b/i.test(rest),
        lights_ok: /\blights=OK\b/i.test(rest),
        cargo_locks_ok: /\blocks=OK\b/i.test(rest),
        fuel_checked: /\bfuel=OK\b/i.test(rest),
        cargo_verified: /\bcargo=VERIFIED\b/i.test(rest),
        remarks: noteMatch ? noteMatch[1].trim() : null,
      };
    }
    const ackMatch = /^\[CARGO_ACK\s+([^\]]+)\]\s*(.*)$/.exec(trimmed);
    if (ackMatch) {
      const rest = ackMatch[2] || "";
      const recMatch = /\brecipient=(.+?)(?=\s+(?:condition|qty|note)=|$)/.exec(rest);
      const condMatch = /\bcondition=([^\s]+)/.exec(rest);
      const qtyMatch = /\bqty=([0-9.]+)/.exec(rest);
      const noteMatch = /\bnote=(.+)$/.exec(rest);
      cargo_acknowledgment = {
        acknowledged_at: ackMatch[1].trim(),
        recipient_name: recMatch ? recMatch[1].trim() : null,
        cargo_condition: condMatch ? condMatch[1].trim() : "good",
        delivered_quantity: qtyMatch ? Number(qtyMatch[1]) : null,
        remarks: noteMatch ? noteMatch[1].trim() : null,
      };
    }
  }
  return { vehicle_inspection, cargo_acknowledgment };
}

function collectTripParcelIds(
  trip: AnyRow,
  booking: AnyRow | undefined,
  routePlan: AnyRow | undefined,
  stops: AnyRow[]
): string[] {
  const cargoDescription = String(booking?.cargo_description || "");
  const encodedIds =
    cargoDescription
      .match(/parcel_ids=([^;\s]+)/i)?.[1]
      ?.split(",")
      .map((id) => id.trim())
      .filter(Boolean) || [];
  const bookingIds = Array.isArray(booking?.parcel_ids) ? booking.parcel_ids.map(String) : [];
  const tripIds = Array.isArray(trip.parcel_ids) ? trip.parcel_ids.map(String) : [];
  const details = (routePlan?.route_details || routePlan?.routeDetails || {}) as AnyRow;
  const planIds = Array.isArray(details.included_parcel_ids) ? details.included_parcel_ids.map(String) : [];
  const stopIds = stops.flatMap((stop) => (Array.isArray(stop.parcel_ids) ? stop.parcel_ids.map(String) : []));
  return [...new Set([...tripIds, ...bookingIds, ...encodedIds, ...planIds, ...stopIds].map((v) => v.trim()).filter(Boolean))];
}

function extractBarangayLabels(row: AnyRow): string[] {
  const out = new Set<string>();
  const add = (value: unknown) => {
    const clean = String(value || "").trim();
    if (clean) out.add(clean);
  };
  for (const field of ["assigned_areas", "designated_barangays", "assigned_barangays", "barangays", "coverage_areas"]) {
    const raw = row[field];
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (typeof item === "string") add(item);
        else if (item && typeof item === "object") {
          const obj = item as AnyRow;
          add(obj.barangay || obj.area || obj.name || obj.label);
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

  const warnings: string[] = [];
  const url = new URL(request.url);
  const filterVehicleId = url.searchParams.get("vehicle_id")?.trim() || null;

  let airshipCouriers;
  try {
    airshipCouriers = await getAirshipCouriers(context.serviceClient);
  } catch (error) {
    return NextResponse.json(
      {
        error: "Unable to resolve Airship Express courier scope.",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }

  const courierIds = new Set<string>(airshipCouriers.map((c) => String(c.id)));
  if (!courierIds.size) {
    return NextResponse.json({
      synced_at: new Date().toISOString(),
      summary: {
        total: 0,
        available: 0,
        assigned: 0,
        active: 0,
        underMaintenance: 0,
        unavailable: 0,
        withActiveCargo: 0,
        totalAssignedItems: 0,
        totalInVehicleItems: 0,
        totalDeliveredItems: 0,
        totalFailedItems: 0,
        totalReturnedItems: 0,
        totalFragileItems: 0,
        motorcycleCount: 0,
        bulkVehicleCount: 0,
        permanentDesignatedCount: 0,
        maintenanceAttentionCount: 0,
        documentAttentionCount: 0,
      },
      vehicles: [],
      warnings,
    });
  }

  // Load paginated scoped vehicles
  let vehQuery = context.serviceClient.from("vehicles").select("*").order("created_at", { ascending: false });
  if (filterVehicleId) vehQuery = vehQuery.eq("id", filterVehicleId);
  const rawVehicles: AnyRow[] = [];
  for (let from = 0; ; from += 1000) {
    const res = await vehQuery.range(from, from + 999);
    if (res.error) {
      return NextResponse.json(
        { error: "Unable to load fleet vehicles.", details: res.error.message },
        { status: 500 }
      );
    }
    const batch = (res.data || []) as AnyRow[];
    rawVehicles.push(...batch);
    if (batch.length < 1000) break;
  }

  const courierById = new Map(airshipCouriers.map((c) => [c.id, c.name]));
  const scopedVehicles = rawVehicles
    .map((v) =>
      normalizeVehicle({
        ...v,
        courier: courierById.get(String(v.courier_id || "")) || v.courier || v.courier_name || v.courierName || null,
      })
    )
    .filter((v) => belongsToAirshipCourier(v, courierIds));

  const vehicleIds = scopedVehicles.map((v) => String(v.id || v.vehicle_id || "")).filter(Boolean);
  if (!vehicleIds.length) {
    const empty = buildFvmFleetOverview({
      vehicles: [],
      trips: [],
      maintenance: [],
      designatedByVehicleId: new Map(),
      barangaysByDriverId: new Map(),
      driverPhoneById: new Map(),
      driverNameById: new Map(),
      canonicalDriverByVehicleId: new Map(),
      cargoByVehicleId: new Map(),
      relationshipsReady: true,
    });
    return NextResponse.json({ synced_at: new Date().toISOString(), ...empty, warnings });
  }

  const dateKey = todayManilaDateKey();

  const [tripsRes, maintRes, bookingAssignRes, designatedRes, areaAssignRes] = await Promise.all([
    (async () => {
      const rows: AnyRow[] = [];
      for (let from = 0; ; from += 1000) {
        const res = await context.serviceClient
          .from("trips")
          .select("*")
          .in("vehicle_id", vehicleIds)
          .order("created_at", { ascending: false })
          .range(from, from + 999);
        if (res.error) return { data: [] as AnyRow[], error: res.error };
        const batch = (res.data || []) as AnyRow[];
        rows.push(...batch);
        if (batch.length < 1000 || rows.length >= 2000) break;
      }
      return { data: rows, error: null };
    })(),
    context.serviceClient
      .from("maintenance_history")
      .select("*")
      .in("vehicle_id", vehicleIds),
    context.serviceClient
      .from("booking_assignments")
      .select("vehicle_id, driver_id, status, assigned_at")
      .in("vehicle_id", vehicleIds)
      .order("assigned_at", { ascending: false }),
    getActiveDesignatedVehicles(context.serviceClient).catch(() => ({
      links: [],
      byDriverId: new Map(),
      byVehicleId: new Map(),
    })),
    context.serviceClient
      .from("ftm_motorcycle_area_assignments")
      .select("*")
      .eq("assignment_date", dateKey)
      .order("updated_at", { ascending: false }),
  ]);

  if (tripsRes.error) {
    warnings.push(`Trip records could not be loaded: ${tripsRes.error.message}`);
  }
  if (maintRes.error && !isMissingTableOrColumnError(maintRes.error)) {
    warnings.push(`Maintenance records could not be loaded: ${maintRes.error.message}`);
  }
  if (areaAssignRes.error && !isMissingTableOrColumnError(areaAssignRes.error)) {
    warnings.push(`Motorcycle area assignments could not be loaded: ${areaAssignRes.error.message}`);
  }

  const trips = tripsRes.data || [];
  const maintenance = maintRes.error ? [] : ((maintRes.data || []) as AnyRow[]);
  const bookingAssignments = bookingAssignRes.error ? [] : ((bookingAssignRes.data || []) as AnyRow[]);
  const areaAssignments = areaAssignRes.error ? [] : ((areaAssignRes.data || []) as AnyRow[]);

  const activeAssignmentStatuses = new Set(["assigned", "accepted", "in_progress"]);
  const canonicalDriverByVehicleId = new Map<string, string>();
  for (const row of bookingAssignments) {
    const vid = String(row.vehicle_id || "").trim();
    const did = String(row.driver_id || "").trim();
    if (!vid || !did || canonicalDriverByVehicleId.has(vid)) continue;
    if (activeAssignmentStatuses.has(String(row.status || "").toLowerCase())) {
      canonicalDriverByVehicleId.set(vid, did);
    }
  }

  const barangaysByDriverId = new Map<string, string[]>();
  for (const row of areaAssignments) {
    const did = String(row.driver_id || "").trim();
    if (!did) continue;
    const labels = extractBarangayLabels(row);
    if (labels.length) {
      const existing = barangaysByDriverId.get(did) || [];
      barangaysByDriverId.set(did, [...new Set([...existing, ...labels])].slice(0, 2));
    }
  }

  // Pick each vehicle's cargo trip: prefer truly active trips, else fall back to assigned pending trips
  // so auto-assigned motorcycle deliveries appear immediately before pickup confirmation.
  const activeTripByVehicleId = new Map<string, AnyRow>();
  const pendingCargoTripByVehicleId = new Map<string, AnyRow>();
  for (const trip of trips) {
    const vid = String(trip.vehicle_id || "").trim();
    if (!vid) continue;
    const statusNorm = String(trip.status || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (["pending", "draft", "planned", "unassigned", "queued", "created"].includes(statusNorm)) {
      if (!pendingCargoTripByVehicleId.has(vid) && isAssignedPendingCargoTrip(trip)) {
        pendingCargoTripByVehicleId.set(vid, trip);
      }
      continue;
    }
    if (!activeTripByVehicleId.has(vid) && isTripActiveWorkflow(trip)) {
      activeTripByVehicleId.set(vid, trip);
    }
  }
  const cargoTripByVehicleId = new Map<string, AnyRow>();
  for (const vid of vehicleIds) {
    const chosen = activeTripByVehicleId.get(vid) || pendingCargoTripByVehicleId.get(vid);
    if (chosen) cargoTripByVehicleId.set(vid, chosen);
  }

  const activeTrips = [...cargoTripByVehicleId.values()];
  const activeTripIds = activeTrips.map((t) => String(t.id || "")).filter(Boolean);
  const activeBookingIds = [...new Set(activeTrips.map((t) => String(t.booking_id || "")).filter(Boolean))];
  const activeRoutePlanIds = [...new Set(activeTrips.map((t) => String(t.route_plan_id || "")).filter(Boolean))];

  const [
    bookingsRes,
    routePlansRes,
    routePlansByTripRes,
    stopsRes,
    eventsRes,
    podRes,
    supplyItemsRes,
    supplyEventsRes,
  ] = await Promise.all([
    activeBookingIds.length
      ? context.serviceClient.from("bookings").select("*").in("id", activeBookingIds)
      : Promise.resolve({ data: [], error: null }),
    activeRoutePlanIds.length
      ? context.serviceClient.from("route_plans").select("*").in("id", activeRoutePlanIds)
      : Promise.resolve({ data: [], error: null }),
    activeTripIds.length
      ? context.serviceClient.from("route_plans").select("*").in("trip_id", activeTripIds)
      : Promise.resolve({ data: [], error: null }),
    activeTripIds.length
      ? context.serviceClient.from("trip_stops").select("*").in("trip_id", activeTripIds).order("sequence", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    activeTripIds.length
      ? context.serviceClient.from("trip_events").select("*").in("trip_id", activeTripIds).order("created_at", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    activeTripIds.length
      ? context.serviceClient.from("proof_of_delivery").select("*").in("trip_id", activeTripIds)
      : Promise.resolve({ data: [], error: null }),
    activeTripIds.length
      ? context.serviceClient.from("trip_supply_items").select("*").in("trip_id", activeTripIds).order("created_at", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    activeTripIds.length
      ? context.serviceClient.from("trip_supply_item_events").select("*").in("trip_id", activeTripIds).order("created_at", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
  ]);

  const supplyStorageAvailable =
    !(supplyItemsRes.error && isMissingTableOrColumnError(supplyItemsRes.error)) &&
    !(supplyEventsRes.error && isMissingTableOrColumnError(supplyEventsRes.error));

  const bookingById = new Map(((bookingsRes.data || []) as AnyRow[]).map((b) => [String(b.id), b]));
  const routePlanById = new Map<string, AnyRow>();
  const routePlanByTripId = new Map<string, AnyRow>();
  for (const plan of ((routePlansRes.data || []) as AnyRow[])) {
    routePlanById.set(String(plan.id), plan);
    if (plan.trip_id) routePlanByTripId.set(String(plan.trip_id), plan);
  }
  if (!routePlansByTripRes.error) {
    for (const plan of ((routePlansByTripRes.data || []) as AnyRow[])) {
      routePlanById.set(String(plan.id), plan);
      if (plan.trip_id) routePlanByTripId.set(String(plan.trip_id), plan);
    }
  }

  const extraPlanIds = [...new Set(
    ((bookingsRes.data || []) as AnyRow[])
      .map((b) => String(b.route_plan_id || ""))
      .filter((id) => id && !routePlanById.has(id))
  )];
  if (extraPlanIds.length) {
    const extraRes = await context.serviceClient.from("route_plans").select("*").in("id", extraPlanIds);
    for (const plan of ((extraRes.data || []) as AnyRow[])) {
      routePlanById.set(String(plan.id), plan);
    }
  }

  const stopsByTripId = new Map<string, AnyRow[]>();
  for (const stop of ((stopsRes.data || []) as AnyRow[])) {
    const key = String(stop.trip_id || "");
    if (!key) continue;
    stopsByTripId.set(key, [...(stopsByTripId.get(key) || []), stop]);
  }

  const eventsByTripId = new Map<string, AnyRow[]>();
  for (const ev of ((eventsRes.data || []) as AnyRow[])) {
    const key = String(ev.trip_id || "");
    if (!key) continue;
    eventsByTripId.set(key, [...(eventsByTripId.get(key) || []), ev]);
  }

  const podByTripId = new Map<string, AnyRow>();
  for (const pod of ((podRes.data || []) as AnyRow[])) {
    const key = String(pod.trip_id || "");
    if (key && !podByTripId.has(key)) podByTripId.set(key, pod);
  }

  const supplyItemsByTripId = new Map<string, AnyRow[]>();
  if (!supplyItemsRes.error) {
    for (const item of ((supplyItemsRes.data || []) as AnyRow[])) {
      const key = String(item.trip_id || "");
      if (!key) continue;
      supplyItemsByTripId.set(key, [...(supplyItemsByTripId.get(key) || []), item]);
    }
  }

  const supplyEventsByTripId = new Map<string, AnyRow[]>();
  if (!supplyEventsRes.error) {
    for (const ev of ((supplyEventsRes.data || []) as AnyRow[])) {
      const key = String(ev.trip_id || "");
      if (!key) continue;
      supplyEventsByTripId.set(key, [...(supplyEventsByTripId.get(key) || []), ev]);
    }
  }

  // Gather parcel IDs across active trips and fetch actual parcel rows from Supabase
  const parcelIdsByTripId = new Map<string, string[]>();
  for (const trip of activeTrips) {
    const tid = String(trip.id);
    const booking = bookingById.get(String(trip.booking_id || ""));
    const routePlan =
      routePlanById.get(String(trip.route_plan_id || booking?.route_plan_id || "")) ||
      routePlanByTripId.get(tid);
    const stops = stopsByTripId.get(tid) || [];
    parcelIdsByTripId.set(tid, collectTripParcelIds(trip, booking, routePlan, stops));
  }

  const allParcelIds = [...new Set([...parcelIdsByTripId.values()].flat())];
  const parcelById = new Map<string, AnyRow>();
  const parcelsByTripId = new Map<string, AnyRow[]>();

  if (allParcelIds.length || activeTripIds.length) {
    const parcelClient = createFtmOwnedParcelClient();
    if (parcelClient) {
      const [byIdRes, byTripRes] = await Promise.all([
        allParcelIds.length
          ? parcelClient.from("parcels").select("*").in("id", allParcelIds)
          : Promise.resolve({ data: [], error: null }),
        activeTripIds.length
          ? parcelClient.from("parcels").select("*").in("trip_id", activeTripIds)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (byIdRes.error && !isMissingTableOrColumnError(byIdRes.error)) {
        warnings.push(`Parcel manifest records unavailable: ${byIdRes.error.message}`);
      }
      if (byTripRes.error && !isMissingTableOrColumnError(byTripRes.error)) {
        warnings.push(`Trip-linked parcel records unavailable: ${byTripRes.error.message}`);
      }
      for (const p of ((byIdRes.data || []) as AnyRow[])) {
        if (p.id != null) parcelById.set(String(p.id), p);
      }
      for (const p of ((byTripRes.data || []) as AnyRow[])) {
        if (p.id != null) parcelById.set(String(p.id), p);
        const tid = String(p.trip_id || "");
        if (tid) {
          parcelsByTripId.set(tid, [...(parcelsByTripId.get(tid) || []), p]);
        }
      }
    } else {
      warnings.push("Parcel database client is not configured.");
    }
  }

  // Load driver profiles (names & phone numbers)
  const driverIds = [...new Set([
    ...activeTrips.map((t) => String(t.driver_id || "")),
    ...canonicalDriverByVehicleId.values(),
    ...[...designatedRes.byVehicleId.values()].map((d) => d.driverId),
    ...scopedVehicles.map((v) => String(v.driver_id || "")),
  ].filter(Boolean))];

  const driverNameById = new Map<string, string>();
  const driverPhoneById = new Map<string, string>();
  if (driverIds.length) {
    const { data: driverRows } = await context.serviceClient
      .from("users")
      .select("id, full_name, phone")
      .in("id", driverIds);
    for (const d of ((driverRows || []) as AnyRow[])) {
      const id = String(d.id || "");
      if (!id) continue;
      if (d.full_name) driverNameById.set(id, String(d.full_name));
      if (d.phone) driverPhoneById.set(id, String(d.phone));
    }
  }

  // Build cargo snapshot per vehicle
  const cargoByVehicleId = new Map<string, FvmVehicleCargoSnapshot>();
  for (const vehicle of scopedVehicles) {
    const vid = String(vehicle.id || vehicle.vehicle_id || "");
    if (!vid) continue;
    const capRaw = Number(vehicle.capacity_kg ?? vehicle.capacityKg ?? vehicle.capacity);
    const capacityKg = Number.isFinite(capRaw) && capRaw > 0 ? capRaw : null;
    const activeTrip = cargoTripByVehicleId.get(vid) || null;
    if (!activeTrip) continue;

    const tid = String(activeTrip.id);
    const booking = bookingById.get(String(activeTrip.booking_id || "")) || null;
    const routePlan =
      routePlanById.get(String(activeTrip.route_plan_id || booking?.route_plan_id || "")) ||
      routePlanByTripId.get(tid) ||
      null;
    const stops = stopsByTripId.get(tid) || [];
    const events = eventsByTripId.get(tid) || [];
    const pod = podByTripId.get(tid) || null;
    const supplyItems = supplyItemsByTripId.get(tid) || [];
    const supplyEvents = supplyEventsByTripId.get(tid) || [];
    const { vehicle_inspection, cargo_acknowledgment } = parseTripNotesMetadata(activeTrip.notes);

    const linkedParcelMap = new Map<string, AnyRow>();
    for (const pid of parcelIdsByTripId.get(tid) || []) {
      const found = parcelById.get(pid);
      if (found) linkedParcelMap.set(String(found.id), found);
    }
    for (const found of parcelsByTripId.get(tid) || []) {
      linkedParcelMap.set(String(found.id), found);
    }

    cargoByVehicleId.set(
      vid,
      buildVehicleCargoSnapshot({
        capacityKg,
        trip: activeTrip,
        booking,
        routePlan,
        stops,
        events,
        proofOfDelivery: pod,
        parcels: [...linkedParcelMap.values()],
        supplyItems,
        supplyEvents,
        supplyStorageAvailable,
        vehicleInspection: vehicle_inspection,
        cargoAcknowledgment: cargo_acknowledgment,
      })
    );
  }

  const designatedByVehicleId = new Map<string, { driverId: string; driverName: string; source: string }>();
  for (const [vid, link] of designatedRes.byVehicleId.entries()) {
    designatedByVehicleId.set(vid, {
      driverId: link.driverId,
      driverName: link.driverName,
      source: link.source,
    });
  }

  const overview = buildFvmFleetOverview({
    vehicles: scopedVehicles,
    trips,
    maintenance,
    designatedByVehicleId,
    barangaysByDriverId,
    driverPhoneById,
    driverNameById,
    canonicalDriverByVehicleId,
    cargoByVehicleId,
    relationshipsReady: !tripsRes.error && !maintRes.error,
  });

  return NextResponse.json({
    synced_at: new Date().toISOString(),
    ...overview,
    warnings,
  });
}
