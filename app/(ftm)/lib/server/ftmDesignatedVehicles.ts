import "server-only";
import { classifyVehicleCategory, type VehicleCategoryKey } from "../driverIncentives";

export type DesignatedVehicleLink = {
  assignmentId: string | null;
  driverId: string;
  driverName: string;
  vehicleId: string;
  plateNumber: string;
  vehicleType: string;
  vehicleCategory: VehicleCategoryKey;
  capacityKg: number | null;
  status: string;
  availability: string;
  assignedAt: string | null;
  remarks: string | null;
  source: "driver_assignments" | "vehicles_driver_column";
};

function isReleasedStatus(statusRaw: unknown): boolean {
  const s = String(statusRaw || "").trim().toLowerCase();
  return s === "released" || s === "inactive" || s === "cancelled" || s === "canceled";
}

function isMissingTableOrCol(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: string; message?: string };
  return (
    e.code === "42P01" ||
    e.code === "PGRST205" ||
    e.code === "42703" ||
    /does not exist|schema cache/i.test(String(e.message || ""))
  );
}

/**
 * Resolves persistent driver <-> designated vehicle ownership using the live
 * `public.driver_assignments` table (active rows where `released_at IS NULL`)
 * and falling back to `public.vehicles.driver` when no row exists yet.
 */
export async function getActiveDesignatedVehicles(
  supabase: { from: (table: string) => any }
): Promise<{
  links: DesignatedVehicleLink[];
  byDriverId: Map<string, DesignatedVehicleLink>;
  byVehicleId: Map<string, DesignatedVehicleLink>;
}> {
  const [assignmentsRes, vehiclesRes, driversRes] = await Promise.all([
    supabase
      .from("driver_assignments")
      .select("id, driver_id, vehicle_id, assigned_by, assigned_at, released_at, status, remarks")
      .is("released_at", null)
      .order("assigned_at", { ascending: false }),
    supabase
      .from("vehicles")
      .select("id, plate_number, vehicle_type, capacity_kg, status, availability, driver, courier_id"),
    supabase
      .from("users")
      .select("id, full_name, email, role, is_active, courier_id")
      .eq("role", "driver"),
  ]);

  const assignmentRows: Array<Record<string, unknown>> =
    assignmentsRes.error && isMissingTableOrCol(assignmentsRes.error)
      ? []
      : ((assignmentsRes.data || []) as Array<Record<string, unknown>>);
  const vehicles = (vehiclesRes.data || []) as Array<Record<string, unknown>>;
  const drivers = (driversRes.data || []) as Array<Record<string, unknown>>;

  const vehicleById = new Map<string, Record<string, unknown>>();
  for (const v of vehicles) vehicleById.set(String(v.id), v);

  const driverById = new Map<string, Record<string, unknown>>();
  const driverByName = new Map<string, Record<string, unknown>>();
  for (const d of drivers) {
    driverById.set(String(d.id), d);
    const fullName = String(d.full_name || "").trim().toLowerCase();
    if (fullName && !driverByName.has(fullName)) driverByName.set(fullName, d);
  }

  const byDriverId = new Map<string, DesignatedVehicleLink>();
  const byVehicleId = new Map<string, DesignatedVehicleLink>();

  // 1. Authoritative active rows in public.driver_assignments (newest first)
  for (const row of assignmentRows) {
    if (row.released_at) continue;
    if (isReleasedStatus(row.status)) continue;
    const driverId = String(row.driver_id || "").trim();
    const vehicleId = String(row.vehicle_id || "").trim();
    if (!driverId || !vehicleId) continue;
    if (byDriverId.has(driverId) || byVehicleId.has(vehicleId)) continue;

    const driver = driverById.get(driverId);
    const vehicle = vehicleById.get(vehicleId);
    if (!driver || !vehicle) continue;
    if (driver.is_active === false) continue;

    const vehicleType = String(vehicle.vehicle_type || "Delivery Van");
    const capRaw = Number(vehicle.capacity_kg);
    const link: DesignatedVehicleLink = {
      assignmentId: row.id ? String(row.id) : null,
      driverId,
      driverName: String(driver.full_name || driver.email || driverId),
      vehicleId,
      plateNumber: String(vehicle.plate_number || vehicleId),
      vehicleType,
      vehicleCategory: classifyVehicleCategory(vehicleType),
      capacityKg: Number.isFinite(capRaw) && capRaw > 0 ? capRaw : null,
      status: String(vehicle.status || "Available"),
      availability: String(vehicle.availability || "available"),
      assignedAt: row.assigned_at ? String(row.assigned_at) : null,
      remarks: row.remarks ? String(row.remarks) : null,
      source: "driver_assignments",
    };
    byDriverId.set(driverId, link);
    byVehicleId.set(vehicleId, link);
  }

  // 2. Fallback to vehicles.driver column for legacy records without a driver_assignments row
  for (const vehicle of vehicles) {
    const vehicleId = String(vehicle.id || "").trim();
    if (!vehicleId || byVehicleId.has(vehicleId)) continue;
    const rawDriver = String(vehicle.driver || "").trim();
    if (!rawDriver) continue;
    const driver = driverById.get(rawDriver) || driverByName.get(rawDriver.toLowerCase());
    if (!driver || driver.is_active === false) continue;
    const driverId = String(driver.id);
    if (byDriverId.has(driverId)) continue;

    const vehicleType = String(vehicle.vehicle_type || "Delivery Van");
    const capRaw = Number(vehicle.capacity_kg);
    const link: DesignatedVehicleLink = {
      assignmentId: null,
      driverId,
      driverName: String(driver.full_name || driver.email || driverId),
      vehicleId,
      plateNumber: String(vehicle.plate_number || vehicleId),
      vehicleType,
      vehicleCategory: classifyVehicleCategory(vehicleType),
      capacityKg: Number.isFinite(capRaw) && capRaw > 0 ? capRaw : null,
      status: String(vehicle.status || "Available"),
      availability: String(vehicle.availability || "available"),
      assignedAt: null,
      remarks: null,
      source: "vehicles_driver_column",
    };
    byDriverId.set(driverId, link);
    byVehicleId.set(vehicleId, link);
  }

  return {
    links: Array.from(byDriverId.values()),
    byDriverId,
    byVehicleId,
  };
}

/**
 * Assigns, updates, or clears a driver's persistent designated vehicle in
 * `public.driver_assignments`, keeping `public.vehicles.driver` in sync and
 * preventing conflicting ownership across two active drivers.
 */
export async function setDriverDesignatedVehicle(
  supabase: { from: (table: string) => any },
  params: {
    driverId: string;
    vehicleId: string | null;
    actorId: string;
    remarks?: string | null;
  }
): Promise<DesignatedVehicleLink | null> {
  const driverId = String(params.driverId || "").trim();
  const nextVehicleId = params.vehicleId ? String(params.vehicleId).trim() : null;
  if (!driverId) {
    throw Object.assign(new Error("driverId is required."), { status: 400 });
  }

  const { data: driver, error: driverErr } = await supabase
    .from("users")
    .select("id, full_name, email, role, is_active, courier_id")
    .eq("id", driverId)
    .eq("role", "driver")
    .maybeSingle();
  if (driverErr) throw new Error(driverErr.message);
  if (!driver) throw Object.assign(new Error("Driver not found."), { status: 404 });
  if (driver.is_active === false) {
    throw Object.assign(new Error("Inactive drivers cannot hold a designated vehicle."), { status: 400 });
  }

  const currentMap = await getActiveDesignatedVehicles(supabase);
  const existingForDriver = currentMap.byDriverId.get(driverId) || null;
  const nowIso = new Date().toISOString();

  if (nextVehicleId) {
    const { data: vehicle, error: vehErr } = await supabase
      .from("vehicles")
      .select("id, plate_number, vehicle_type, capacity_kg, status, availability, driver, courier_id")
      .eq("id", nextVehicleId)
      .maybeSingle();
    if (vehErr) throw new Error(vehErr.message);
    if (!vehicle) throw Object.assign(new Error("Vehicle not found."), { status: 404 });

    if (
      driver.courier_id &&
      vehicle.courier_id &&
      String(driver.courier_id) !== String(vehicle.courier_id)
    ) {
      throw Object.assign(
        new Error("Driver and designated vehicle must belong to the same courier."),
        { status: 409 }
      );
    }

    const vehStatusToken = `${vehicle.status || ""} ${vehicle.availability || ""}`.toLowerCase();
    if (/decommission|retired|inactive|disabled/.test(vehStatusToken)) {
      throw Object.assign(
        new Error("Inactive or decommissioned vehicles cannot be designated to a driver."),
        { status: 409 }
      );
    }

    const existingOwner = currentMap.byVehicleId.get(nextVehicleId);
    if (existingOwner && existingOwner.driverId !== driverId) {
      const plate = String(vehicle.plate_number || nextVehicleId);
      throw Object.assign(
        new Error(
          `Vehicle ${plate} is already designated to ${existingOwner.driverName}. Release or reassign it first.`
        ),
        { status: 409 }
      );
    }

    // Release previous active assignment(s) for this driver if switching vehicles
    if (existingForDriver && existingForDriver.vehicleId !== nextVehicleId) {
      await supabase
        .from("driver_assignments")
        .update({ released_at: nowIso, status: "released" })
        .eq("driver_id", driverId)
        .is("released_at", null);
      await supabase
        .from("vehicles")
        .update({ driver: null, updated_at: nowIso })
        .eq("id", existingForDriver.vehicleId);
    } else if (existingForDriver && existingForDriver.vehicleId === nextVehicleId) {
      // Update remarks if row exists; otherwise insert authoritative row
      if (existingForDriver.assignmentId) {
        await supabase
          .from("driver_assignments")
          .update({
            remarks: params.remarks ? String(params.remarks).trim().slice(0, 500) : existingForDriver.remarks,
            assigned_by: params.actorId,
            status: "active",
          })
          .eq("id", existingForDriver.assignmentId);
      } else {
        await supabase.from("driver_assignments").insert({
          driver_id: driverId,
          vehicle_id: nextVehicleId,
          assigned_by: params.actorId,
          assigned_at: nowIso,
          status: "active",
          remarks: params.remarks ? String(params.remarks).trim().slice(0, 500) : null,
        });
      }
      await supabase
        .from("vehicles")
        .update({ driver: String(driver.full_name || driver.email || driverId), updated_at: nowIso })
        .eq("id", nextVehicleId);
      const refreshed = await getActiveDesignatedVehicles(supabase);
      return refreshed.byDriverId.get(driverId) || null;
    }

    const { error: insertErr } = await supabase.from("driver_assignments").insert({
      driver_id: driverId,
      vehicle_id: nextVehicleId,
      assigned_by: params.actorId,
      assigned_at: nowIso,
      status: "active",
      remarks: params.remarks ? String(params.remarks).trim().slice(0, 500) : null,
    });
    if (insertErr) throw new Error(insertErr.message || "Unable to save designated vehicle.");

    await supabase
      .from("vehicles")
      .update({ driver: String(driver.full_name || driver.email || driverId), updated_at: nowIso })
      .eq("id", nextVehicleId);

    const refreshed = await getActiveDesignatedVehicles(supabase);
    return refreshed.byDriverId.get(driverId) || null;
  }

  // Clearing designated vehicle
  await supabase
    .from("driver_assignments")
    .update({ released_at: nowIso, status: "released" })
    .eq("driver_id", driverId)
    .is("released_at", null);

  if (existingForDriver) {
    await supabase
      .from("vehicles")
      .update({ driver: null, updated_at: nowIso })
      .eq("id", existingForDriver.vehicleId);
  }
  return null;
}
