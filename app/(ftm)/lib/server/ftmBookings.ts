import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { classifyVehicleCategory } from "../driverIncentives";
import { matchParcelToDesignatedZones, normalizeAutoAssignmentSettings } from "../autoParcelAssignment";
import { extractBarangayArea } from "../motorcycleOperations";
import { getActiveDesignatedVehicles } from "./ftmDesignatedVehicles";
import { isMissingTableError, loadVehicleIncentivePolicy, todayManilaDateKey } from "./ftmDriverIncentives";

type RecordValue = Record<string, unknown>;

function parseScTransportEnvelopeSummary(raw: unknown): {
  summary: string;
  sc_request_number: string | null;
  fleet_delivery_id: string | null;
} | null {
  if (typeof raw !== "string" || !raw.trim().startsWith("{") || !raw.includes("__ftm_sc_transport_v1")) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as {
      __ftm_sc_transport_v1?: boolean;
      data?: {
        sc_request_number?: string | null;
        fleet_delivery_id?: string | null;
        request_reference?: string;
        purpose_of_transportation?: string;
        delivery_instructions?: string;
      };
    };
    if (!parsed?.__ftm_sc_transport_v1 || !parsed.data) return null;
    const scNum = parsed.data.sc_request_number || null;
    const fleetId = parsed.data.fleet_delivery_id || parsed.data.request_reference || null;
    const ref = scNum || fleetId || "Supply Chain Transport";
    const note = parsed.data.delivery_instructions || parsed.data.purpose_of_transportation || "";
    return {
      summary: note ? `${ref}: ${note}` : ref,
      sc_request_number: scNum,
      fleet_delivery_id: fleetId,
    };
  } catch {
    return null;
  }
}

export function normalizeBooking(record: RecordValue = {}) {
  const envelopeSummary = parseScTransportEnvelopeSummary(record.special_instructions);
  return {
    ...record,
    special_instructions: envelopeSummary ? envelopeSummary.summary : record.special_instructions,
    ...(envelopeSummary
      ? {
          sc_request_number: envelopeSummary.sc_request_number,
          fleet_delivery_id: envelopeSummary.fleet_delivery_id,
        }
      : {}),
    pickupLocation: record.pickup_location,
    dropoffLocation: record.dropoff_location,
    bookingDate: record.booking_date || record.bookingDate,
    routePlanId: record.route_plan_id ?? record.routePlanId ?? null,
    routePlan: record.routePlan ?? record.route_plan ?? null,
    assignmentStatus: record.assignment_status ?? record.assignmentStatus ?? null,
    missionStatus: record.mission_status ?? record.missionStatus ?? null,
    mission_is_active: record.mission_is_active ?? record.missionIsActive ?? null,
    missionIsActive: record.mission_is_active ?? record.missionIsActive ?? null,
    mission_has_active_returns: record.mission_has_active_returns ?? record.missionHasActiveReturns ?? null,
    missionHasActiveReturns: record.mission_has_active_returns ?? record.missionHasActiveReturns ?? null,
    mission_outcome_summary: record.mission_outcome_summary ?? record.missionOutcomeSummary ?? null,
    missionOutcomeSummary: record.mission_outcome_summary ?? record.missionOutcomeSummary ?? null,
    courierId: record.courier_id ?? record.courierId ?? null,
    courier: record.courier || null,
    driverId: record.driver_id ?? record.driverId ?? null,
    driverName: record.driver_name ?? record.driverName ?? null,
    vehicleId: record.vehicle_id ?? record.vehicleId ?? null,
    vehiclePlate: record.vehicle_plate ?? record.vehiclePlate ?? null,
    pickup_latitude: record.pickup_latitude ?? record.pickupLatitude ?? null,
    pickup_longitude: record.pickup_longitude ?? record.pickupLongitude ?? null,
    dropoff_latitude: record.dropoff_latitude ?? record.dropoffLatitude ?? null,
    dropoff_longitude: record.dropoff_longitude ?? record.dropoffLongitude ?? null,
    delivery_destinations: Array.isArray(record.delivery_destinations) ? record.delivery_destinations : record.deliveryDestinations || [],
    deliveryDestinations: Array.isArray(record.delivery_destinations) ? record.delivery_destinations : record.deliveryDestinations || [],
    cargo_weight: record.cargo_weight ?? record.total_weight_kg ?? record.totalWeightKg ?? null,
    parcel_ids: Array.isArray(record.parcel_ids) ? record.parcel_ids : record.parcelIds || [],
  };
}

export function buildBookingPayload(record: RecordValue = {}) {
  return {
    id: record.id || record.booking_id || null,
    customer_id: record.customer_id || record.customerId || null,
    route_plan_id: record.route_plan_id ?? record.routePlanId ?? null,
    courier_id: record.courier_id ?? record.courierId ?? null,
    courier: record.courier || null,
    pickup_location: record.pickup_location || record.pickupLocation || null,
    pickup_latitude: record.pickup_latitude ?? record.pickupLatitude ?? null,
    pickup_longitude: record.pickup_longitude ?? record.pickupLongitude ?? null,
    dropoff_location: record.dropoff_location || record.dropoffLocation || null,
    dropoff_latitude: record.dropoff_latitude ?? record.dropoffLatitude ?? null,
    dropoff_longitude: record.dropoff_longitude ?? record.dropoffLongitude ?? null,
    delivery_destinations: Array.isArray(record.delivery_destinations) ? record.delivery_destinations : record.deliveryDestinations || null,
    booking_type: record.booking_type || record.bookingType || "Business Parcel",
    customer_name: record.customer_name || record.customerName || null,
    sender_name: record.sender_name || record.senderName || null,
    sender_phone: record.sender_phone || record.senderPhone || null,
    pickup_date: record.pickup_date || record.pickupDate || null,
    pickup_time: record.pickup_time || record.pickupTime || null,
    pickup_at: record.pickup_at || record.pickupAt || null,
    delivery_schedule: record.delivery_schedule || record.deliverySchedule || null,
    cargo_type: record.cargo_type || record.cargoType || null,
    cargo_description: record.cargo_description || record.cargoDescription || null,
    cargo_weight: record.cargo_weight ?? record.cargoWeight ?? 0,
    quantity: record.quantity ?? 1,
    priority: record.priority || "normal",
    special_instructions: record.special_instructions || record.specialInstructions || null,
    idempotency_key: record.idempotency_key || record.idempotencyKey || null,
    status: record.status || "Pending",
    notes: record.notes || record.special_instructions || record.specialInstructions || null,
  };
}

const ACTIVE_TRIP_STATUSES = new Set([
  "assigned", "accepted", "pickup assigned", "pickup confirmed", "driver assigned", "vehicle assigned", "scheduled", "dispatching", "dispatched",
  "in transit", "in_transit", "delivering", "en route", "active", "moving",
]);

function normalizeStatus(value: unknown) {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function isUnavailable(value: unknown) {
  return ["maintenance", "undermaintenance", "underrepair", "outofservice", "unavailable", "inactive", "breakdown", "unsafe", "urgentinspectionrequired"].includes(normalizeStatus(value));
}

function isActiveTrip(value: unknown) {
  return [...ACTIVE_TRIP_STATUSES].some((status) => normalizeStatus(status) === normalizeStatus(value));
}

async function resolveCourier(supabase: SupabaseClient, booking: RecordValue, requestedCourier?: unknown): Promise<RecordValue | null> {
  const value = requestedCourier || booking.courier_id || booking.courier;
  const routePlanId = booking.route_plan_id;
  if (value) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value));
    const column = isUuid ? "id" : "name";
    const { data } = await supabase.from("couriers").select("id, name, code").eq(column, value).maybeSingle();
    if (data) return data;
    if (!isUuid) {
      const byCode = await supabase.from("couriers").select("id, name, code").eq("code", value).maybeSingle();
      if (byCode.data) return byCode.data;
    }
    return isUuid ? null : { name: String(value) };
  }

  if (routePlanId) {
    const { data } = await supabase.from("route_plans").select("courier_id, courier").eq("id", routePlanId).maybeSingle();
    if (data) return resolveCourier(supabase, data, data.courier_id || data.courier);
  }
  return null;
}

async function hasActiveTrip(supabase: SupabaseClient, column: "driver_id" | "vehicle_id", id: string, excludingTripId?: string) {
  let query = supabase.from("trips").select("id, status, progress").eq(column, id);
  if (excludingTripId) query = query.neq("id", excludingTripId);
  const { data, error } = await query;
  if (error) throw new Error(`Unable to check ${column === "driver_id" ? "driver" : "vehicle"} assignments: ${error.message}`);
  return (data || []).some((trip) => {
    const norm = normalizeStatus(trip.status);
    if (norm === "delayed") return Number(trip.progress || 0) < 100;
    return isActiveTrip(trip.status);
  });
}

export async function validateBookingAssignment(
  supabase: SupabaseClient,
  booking: RecordValue,
  driverId: string | undefined,
  vehicleId: string | undefined,
  requestedCourier?: unknown,
  tripId?: string,
) {
  if (!driverId || !vehicleId) throw new Error("A driver and vehicle are required for assignment.");
  const courier = await resolveCourier(supabase, booking, requestedCourier);
  if (!courier) throw new Error("The shipment courier could not be identified. Assign a registered courier before dispatch.");
  if (!courier.id) throw new Error("The selected driver and vehicle must belong to the shipment courier.");

  const driverResult = await supabase
    .from("users")
    .select("id, full_name, role, is_active, courier_id")
    .eq("id", driverId)
    .eq("role", "driver")
    .maybeSingle();
  if (driverResult.error) throw new Error(`Unable to load driver: ${driverResult.error.message}`);
  if (!driverResult.data) throw new Error("Driver not found.");

  const vehicleColumns = "id, plate_number, vehicle_type, status, availability, assignment_status, courier_id, capacity_kg";
  let vehicleResult = await supabase.from("vehicles").select(vehicleColumns).eq("id", vehicleId).maybeSingle();
  if (vehicleResult.error && /assignment_status|column .* does not exist|schema cache/i.test(vehicleResult.error.message)) {
    vehicleResult = await supabase.from("vehicles").select("id, plate_number, vehicle_type, status, availability, courier_id, capacity_kg").eq("id", vehicleId).maybeSingle();
  }
  if (vehicleResult.error) throw new Error(`Unable to load vehicle: ${vehicleResult.error.message}`);
  if (!vehicleResult.data) throw new Error("Vehicle not found.");

  const driver = driverResult.data;
  const vehicle = vehicleResult.data;
  if (driver.is_active === false) throw new Error("Driver is not available for assignment.");
  if (!driver.courier_id) throw new Error("Driver is not associated with a courier. Assign the driver to a registered courier first.");
  if (!vehicle.courier_id) throw new Error("Vehicle is not associated with a courier.");
  if (String(driver.courier_id) !== String(vehicle.courier_id)) throw new Error("Driver and vehicle must belong to the same courier.");
  if (courier.id && (String(driver.courier_id) !== String(courier.id) || String(vehicle.courier_id) !== String(courier.id))) {
    throw new Error("The selected driver and vehicle must belong to the shipment courier.");
  }

  // Enforce persistent driver <-> designated vehicle ownership
  const designated = await getActiveDesignatedVehicles(supabase).catch(() => ({
    links: [],
    byDriverId: new Map(),
    byVehicleId: new Map(),
  }));
  const vehicleOwner = designated.byVehicleId.get(String(vehicleId));
  if (vehicleOwner && vehicleOwner.driverId !== String(driverId)) {
    const plate = String(vehicle.plate_number || vehicleId);
    throw new Error(
      `Vehicle ${plate} is designated to ${vehicleOwner.driverName}. Select that driver or ask an Administrator to update the designated vehicle.`
    );
  }

  const vehicleStatuses = [vehicle.status, vehicle.availability, vehicle.assignment_status].filter((value) => value != null);
  if (vehicleStatuses.some(isUnavailable)) throw new Error("Vehicle is not available for assignment.");
  if (await hasActiveTrip(supabase, "driver_id", driverId, tripId)) throw new Error("Driver is already assigned to an active trip.");
  if (await hasActiveTrip(supabase, "vehicle_id", vehicleId, tripId)) throw new Error("Vehicle is already assigned to an active trip.");
  const capacityKg = Number(vehicle.capacity_kg);
  const cargoWeight = Number(booking.cargo_weight ?? booking.total_weight_kg ?? booking.load_kg ?? 0);
  if (Number.isFinite(capacityKg) && capacityKg > 0 && Number.isFinite(cargoWeight) && cargoWeight > capacityKg) {
    throw new Error(`Cargo weight (${cargoWeight} kg) exceeds vehicle capacity (${capacityKg} kg).`);
  }

  // Automatic per-vehicle-category coverage & motorcycle barangay rules
  const vehicleCategory = classifyVehicleCategory(vehicle.vehicle_type);
  const { policy } = await loadVehicleIncentivePolicy(supabase);
  const coverageRule = policy.categories[vehicleCategory];
  const routeBarangays: string[] = [];

  if (vehicleCategory === "motorcycle") {
    const maxAreas = coverageRule.maxAreasPerDriverPerDay ?? 2;
    const rawPoints: Array<Record<string, unknown>> = [];
    if (Array.isArray(booking.delivery_destinations)) {
      rawPoints.push(...(booking.delivery_destinations as Array<Record<string, unknown>>));
    }
    if (booking.route_plan_id) {
      const { data: rp } = await supabase
        .from("route_plans")
        .select("delivery_destinations")
        .eq("id", String(booking.route_plan_id))
        .maybeSingle();
      if (rp && Array.isArray(rp.delivery_destinations)) {
        rawPoints.push(...(rp.delivery_destinations as Array<Record<string, unknown>>));
      }
    }
    const seenAreaKeys = new Set<string>();
    const addArea = (addr: unknown, lat?: unknown, lng?: unknown) => {
      const text = String(addr || "").trim();
      if (!text) return;
      const parsed = extractBarangayArea(
        text,
        null,
        typeof lat === "number" ? lat : Number(lat) || null,
        typeof lng === "number" ? lng : Number(lng) || null
      );
      if (!parsed.areaKey || seenAreaKeys.has(parsed.areaKey)) return;
      seenAreaKeys.add(parsed.areaKey);
      routeBarangays.push(parsed.label || parsed.barangay);
    };
    for (const pt of rawPoints) {
      addArea(pt.address ?? pt.name ?? pt.destination_address, pt.lat ?? pt.latitude, pt.lng ?? pt.longitude);
    }
    if (routeBarangays.length === 0 && booking.dropoff_location) {
      addArea(booking.dropoff_location, booking.dropoff_latitude, booking.dropoff_longitude);
    }

    if (routeBarangays.length > maxAreas) {
      throw new Error(
        `Motorcycle coverage limit: this route spans ${routeBarangays.length} barangays (${routeBarangays.slice(0, 4).join(", ")}), exceeding the limit of ${maxAreas} nearby barangays/day. Assign a Car/Van/Truck or split into concentrated batches.`
      );
    }

    // Check today's already-assigned motorcycle areas (allow multiple batches inside the SAME 1-2 barangays)
    try {
      const { data: todayAssign, error: todayErr } = await supabase
        .from("ftm_motorcycle_area_assignments")
        .select("assigned_areas")
        .eq("assignment_date", todayManilaDateKey())
        .eq("driver_id", driverId)
        .maybeSingle();
      if (!todayErr && todayAssign && Array.isArray(todayAssign.assigned_areas)) {
        const combinedLabels = new Map<string, string>();
        for (const a of todayAssign.assigned_areas as Array<Record<string, unknown>>) {
          const k = String(a.areaKey || "").trim();
          if (k) combinedLabels.set(k, String(a.label || a.barangay || k));
        }
        for (const pt of rawPoints) {
          const text = String(pt.address ?? pt.name ?? pt.destination_address ?? "").trim();
          if (!text) continue;
          const parsed = extractBarangayArea(
            text,
            null,
            typeof pt.lat === "number" ? pt.lat : Number(pt.lat ?? pt.latitude) || null,
            typeof pt.lng === "number" ? pt.lng : Number(pt.lng ?? pt.longitude) || null
          );
          if (parsed.areaKey) combinedLabels.set(parsed.areaKey, parsed.label || parsed.barangay);
        }
        if (combinedLabels.size > maxAreas) {
          const existingNames = (todayAssign.assigned_areas as Array<Record<string, unknown>>)
            .map((a) => String(a.label || a.barangay || a.areaKey))
            .join(", ");
          throw new Error(
            `Motorcycle driver already covers ${existingNames} today. Assigning this route would exceed the ${maxAreas}-barangay daily limit.`
          );
        }
      } else if (todayErr && !isMissingTableError(todayErr)) {
        console.warn("[ftmBookings] Non-blocking motorcycle area check warning:", todayErr.message);
      }
    } catch (areaErr) {
      if (areaErr instanceof Error && /exceed the .* daily limit/i.test(areaErr.message)) {
        throw areaErr;
      }
    }

    // Enforce predefined motorcycle driver designated barangays unless explicitly overridden by authorized dispatcher
    const noteText = `${booking.special_instructions || ""} ${booking.notes || ""}`;
    const hasZoneOverride = /ZONE_OVERRIDE:/i.test(noteText);
    if (!hasZoneOverride) {
      try {
        const { data: driverSettingRow } = await supabase
          .from("ftm_system_settings")
          .select("config")
          .eq("category", "driver")
          .maybeSingle();
        const rawConfig = (driverSettingRow?.config && typeof driverSettingRow.config === "object"
          ? (driverSettingRow.config as Record<string, unknown>)
          : {});
        const autoSettings = normalizeAutoAssignmentSettings(rawConfig.auto_parcel_assignment);
        const predefinedZones = autoSettings.driverDesignatedZones[String(driverId)] || [];
        if (predefinedZones.length > 0) {
          const checkPoints: Array<{ address: string; lat: number | null; lng: number | null }> = [];
          for (const pt of rawPoints) {
            const addr = String(pt.address ?? pt.name ?? pt.destination_address ?? "").trim();
            if (!addr) continue;
            checkPoints.push({
              address: addr,
              lat: Number.isFinite(Number(pt.lat ?? pt.latitude)) ? Number(pt.lat ?? pt.latitude) : null,
              lng: Number.isFinite(Number(pt.lng ?? pt.longitude)) ? Number(pt.lng ?? pt.longitude) : null,
            });
          }
          if (checkPoints.length === 0 && booking.dropoff_location) {
            checkPoints.push({
              address: String(booking.dropoff_location),
              lat: Number.isFinite(Number(booking.dropoff_latitude)) ? Number(booking.dropoff_latitude) : null,
              lng: Number.isFinite(Number(booking.dropoff_longitude)) ? Number(booking.dropoff_longitude) : null,
            });
          }
          const outside = checkPoints.filter(
            (pt) =>
              !matchParcelToDesignatedZones(
                { destinationAddress: pt.address, city: null, lat: pt.lat, lng: pt.lng },
                predefinedZones,
                autoSettings.maxDistanceKmFromZoneCentroid
              ).matched
          );
          if (outside.length > 0) {
            const zoneNames = predefinedZones.map((z) => z.label).join(", ");
            const outsideLabel = extractBarangayArea(outside[0]!.address, null, outside[0]!.lat, outside[0]!.lng).label;
            throw new Error(
              `Motorcycle driver's designated barangay(s) are ${zoneNames}. Destination "${outsideLabel}" is outside their designated zone.`
            );
          }
        }
      } catch (zoneErr) {
        if (zoneErr instanceof Error && /outside their designated zone/i.test(zoneErr.message)) {
          throw zoneErr;
        }
      }
    }

    const effectiveBatchLimit =
      Number.isFinite(capacityKg) && capacityKg > 0
        ? Math.min(capacityKg, coverageRule.maxBatchWeightKg)
        : coverageRule.maxBatchWeightKg;
    if (Number.isFinite(cargoWeight) && cargoWeight > 0 && cargoWeight > effectiveBatchLimit) {
      throw new Error(
        `Cargo weight (${cargoWeight} kg) exceeds motorcycle batch limit (${effectiveBatchLimit} kg). Use a Car, Van/L300, or Truck.`
      );
    }
  }

  return { courier, driver, vehicle, vehicleCategory, coverageRule, routeBarangays };
}
