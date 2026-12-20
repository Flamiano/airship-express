import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import {
  VEHICLE_CATEGORY_ORDER,
  classifyVehicleCategory,
  extractLegacyMotorcycleConfig,
  validateVehicleIncentivePolicy,
  type DriverPerformanceStatus,
  type VehicleCategoryKey,
} from "../../../lib/driverIncentives";
import {
  clusterParcelsByBarangay,
  planMotorcycleAreaAssignments,
  validateManualAreaAssignment,
  type MotorcycleDriverInput,
  type MotorcycleParcelInput,
} from "../../../lib/motorcycleOperations";
import {
  applyDriverPayoutAdjustment,
  buildFleetIncentiveSnapshot,
  fetchAreaCentroidRoadMatrix,
  isMissingTableError,
  loadVehicleIncentivePolicy,
  recordDriverPayoutSnapshot,
  releaseDriverPayout,
  reviewDriverPayout,
  saveVehicleIncentivePolicy,
  todayManilaDateKey,
} from "../../../lib/server/ftmDriverIncentives";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;

  const isDriver = context.user.role === "driver";
  if (
    !isDriver &&
    !hasPermission(context.user.role, "vrds", "view") &&
    !hasPermission(context.user.role, "driverPerformance", "view")
  ) {
    return NextResponse.json({ error: "Permission denied: vrds.view or driverPerformance.view" }, { status: 403 });
  }

  const url = new URL(request.url);
  const rawDate = url.searchParams.get("date");
  const dateKey = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : todayManilaDateKey();
  const rawStart = url.searchParams.get("startDate");
  const rawEnd = url.searchParams.get("endDate");
  const startDate = rawStart && /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : undefined;
  const endDate = rawEnd && /^\d{4}-\d{2}-\d{2}$/.test(rawEnd) ? rawEnd : undefined;
  const rawCategory = url.searchParams.get("category") || "all";
  const categoryFilter: VehicleCategoryKey | "all" =
    rawCategory !== "all" && VEHICLE_CATEGORY_ORDER.includes(rawCategory as VehicleCategoryKey)
      ? (rawCategory as VehicleCategoryKey)
      : "all";
  const rawDeliveryCat = url.searchParams.get("deliveryCategory") || "all";
  const deliveryCategory: "all" | "business_parcel" | "company_supply" =
    rawDeliveryCat === "business_parcel" || rawDeliveryCat === "company_supply" ? rawDeliveryCat : "all";
  const rawPerfStatus = url.searchParams.get("performanceStatus") || "all";
  const validPerfStatuses: DriverPerformanceStatus[] = ["Top Performer", "On Track", "Needs Review", "At Risk"];
  const performanceStatusFilter: DriverPerformanceStatus | "all" =
    rawPerfStatus !== "all" && validPerfStatuses.includes(rawPerfStatus as DriverPerformanceStatus)
      ? (rawPerfStatus as DriverPerformanceStatus)
      : "all";

  try {
    const snapshot = await buildFleetIncentiveSnapshot(context.serviceClient, {
      dateKey,
      startDate,
      endDate,
      scopedDriverId: isDriver ? context.user.id : null,
      categoryFilter,
      deliveryCategory,
      performanceStatusFilter,
    });
    return NextResponse.json(snapshot);
  } catch (error) {
    return NextResponse.json(
      {
        error: "Unable to load vehicle-inclusive driver incentives.",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }

  const action = String(body.action || "record_payout");
  const dateKey =
    typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
      ? body.date
      : todayManilaDateKey();

  // Admin-only approval/rejection/release/adjustment actions
  if (
    action === "approve_payout" ||
    action === "reject_payout" ||
    action === "release_payout" ||
    action === "apply_adjustment"
  ) {
    if (context.user.role !== "admin") {
      return NextResponse.json(
        { error: "Administrator access is required to review, release, or adjust payout records." },
        { status: 403 }
      );
    }
    const payoutId = String(body.payoutId || "").trim();
    if (!payoutId) {
      return NextResponse.json({ error: "payoutId is required." }, { status: 400 });
    }
    try {
      if (action === "release_payout") {
        const updated = await releaseDriverPayout(context.serviceClient, {
          payoutId,
          remarks: typeof body.remarks === "string" ? body.remarks : null,
          actorId: context.user.id,
        });
        return NextResponse.json({ payout: updated });
      }
      if (action === "apply_adjustment") {
        const updated = await applyDriverPayoutAdjustment(context.serviceClient, {
          payoutId,
          deductionsAmount: Number(body.deductionsAmount ?? 0),
          adjustmentsAmount: Number(body.adjustmentsAmount ?? 0),
          reason: String(body.reason || ""),
          actorId: context.user.id,
        });
        return NextResponse.json({ payout: updated });
      }
      const updated = await reviewDriverPayout(context.serviceClient, {
        payoutId,
        decision: action === "approve_payout" ? "approved" : "rejected",
        remarks: typeof body.remarks === "string" ? body.remarks : null,
        actorId: context.user.id,
      });
      return NextResponse.json({ payout: updated });
    } catch (error) {
      const err = error as Error & { status?: number };
      return NextResponse.json({ error: err.message }, { status: err.status || 500 });
    }
  }

  if (!hasPermission(context.user.role, "vrds", "create") && context.user.role !== "admin") {
    return NextResponse.json({ error: "Permission denied: vrds.create" }, { status: 403 });
  }

  if (action === "record_payout") {
    const driverId = String(body.driverId || "").trim();
    if (!driverId) return NextResponse.json({ error: "driverId is required." }, { status: 400 });
    try {
      const res = await recordDriverPayoutSnapshot(context.serviceClient, {
        dateKey,
        driverId,
        actorId: context.user.id,
        triggerSource: "dispatcher_snapshot",
        forceRecalculateApproved: Boolean(body.forceRecalculateApproved && context.user.role === "admin"),
      });
      if (res.migrationPending) {
        return NextResponse.json(
          {
            error: "Run migration 20261219_vehicle_inclusive_driver_incentives.sql in Supabase Studio before saving payout records.",
            migrationPending: true,
          },
          { status: 503 }
        );
      }
      return NextResponse.json(res);
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : "Failed to snapshot payout." },
        { status: 500 }
      );
    }
  }

  if (action === "record_all_payouts") {
    const snapshot = await buildFleetIncentiveSnapshot(context.serviceClient, { dateKey });
    if (snapshot.migrationPending.payoutsAndCredits) {
      return NextResponse.json(
        {
          error: "Run migration 20261219_vehicle_inclusive_driver_incentives.sql in Supabase Studio before saving payout records.",
          migrationPending: true,
        },
        { status: 503 }
      );
    }
    const results = await Promise.all(
      snapshot.driverSummaries.map((d) =>
        recordDriverPayoutSnapshot(context.serviceClient, {
          dateKey,
          driverId: d.driverId,
          actorId: context.user.id,
          triggerSource: "batch_snapshot",
        })
      )
    );
    return NextResponse.json({
      recordedCount: results.filter((r) => r.payout && !r.skipped).length,
      skippedCount: results.filter((r) => r.skipped).length,
    });
  }

  if (action === "assign_motorcycle_areas" || action === "auto_assign_motorcycle_day") {
    const { policy } = await loadVehicleIncentivePolicy(context.serviceClient);
    const mcConfig = extractLegacyMotorcycleConfig(policy);
    const [parcelsRes, vehiclesRes] = await Promise.all([
      context.serviceClient
        .from("parcels")
        .select("id, tracking_number, recipient_name, destination, destination_address, address, dropoff_address, city, region, dest_lat, dest_lng, weight_kg, status, priority, driver_id, vehicle_id, trip_id")
        .limit(500),
      context.serviceClient
        .from("vehicles")
        .select("id, plate_number, vehicle_type, capacity_kg, status, availability, driver"),
    ]);
    const pendingParcels = ((parcelsRes.data || []) as Array<Record<string, unknown>>).filter(
      (p) => !p.trip_id && !/deliver|complete|cancel|return|fail|reject|missing/.test(String(p.status || "").toLowerCase())
    ) as MotorcycleParcelInput[];
    const { clusters } = clusterParcelsByBarangay(pendingParcels, mcConfig);
    const roadMatrix = clusters.length >= 2 ? await fetchAreaCentroidRoadMatrix(clusters) : null;
    const vehicles = (vehiclesRes.data || []) as Array<Record<string, unknown>>;

    if (action === "auto_assign_motorcycle_day") {
      const { data: driverRows } = await context.serviceClient
        .from("users")
        .select("id, full_name, email")
        .eq("role", "driver")
        .eq("is_active", true);
      const mcVehicles = vehicles.filter((v) => classifyVehicleCategory(v.vehicle_type) === "motorcycle");
      const mcDrivers: MotorcycleDriverInput[] = (driverRows || []).map((d: any, idx: number) => {
        const matched = mcVehicles.find((v) => String(v.driver || "").toLowerCase() === String(d.full_name || "").toLowerCase())
          ?? mcVehicles[idx % Math.max(1, mcVehicles.length)] ?? null;
        return {
          id: String(d.id),
          fullName: String(d.full_name || d.email || "Driver"),
          vehicleId: matched ? String(matched.id) : null,
          vehiclePlate: matched ? String(matched.plate_number || matched.id) : null,
          capacityKg: matched && Number(matched.capacity_kg) > 0 ? Number(matched.capacity_kg) : mcConfig.maxBatchWeightKg,
        };
      });
      const { assignments, unassignedClusters } = planMotorcycleAreaAssignments({
        clusters,
        drivers: mcDrivers,
        config: mcConfig,
        areaRoadDistanceKmMatrix: roadMatrix,
      });
      if (!assignments.length) {
        return NextResponse.json({ saved: [], assignments: [], message: "No eligible motorcycle clusters available." });
      }
      const rows = assignments.map((a) => ({
        assignment_date: dateKey,
        driver_id: a.driverId,
        vehicle_id: a.vehicleId,
        assigned_areas: a.assignedAreas,
        planned_batches: a.plannedBatches,
        total_assigned_parcels: a.totalAssignedParcels,
        total_assigned_weight_kg: a.totalAssignedWeightKg,
        estimated_work_minutes: a.estimatedWorkMinutes,
        status: "active",
        assigned_by: context.user.id,
        notes: a.roadDistanceBetweenAreasKm != null
          ? `Auto-paired nearby barangays (${a.roadDistanceBetweenAreasKm} km apart)`
          : "Auto-assigned concentrated barangay cluster",
        updated_at: new Date().toISOString(),
      }));
      const { data: saved, error } = await context.serviceClient
        .from("ftm_motorcycle_area_assignments")
        .upsert(rows, { onConflict: "assignment_date,driver_id" })
        .select("*");
      if (error) {
        return NextResponse.json(
          { error: isMissingTableError(error) ? "Run migration 20261219_vehicle_inclusive_driver_incentives.sql first." : error.message },
          { status: isMissingTableError(error) ? 503 : 500 }
        );
      }
      return NextResponse.json({ saved: saved || [], assignments, unassignedClusters: unassignedClusters.length });
    }

    const driverId = String(body.driverId || "").trim();
    const vehicleId = body.vehicleId ? String(body.vehicleId).trim() : null;
    const areaKeys = Array.isArray(body.areaKeys)
      ? Array.from(new Set(body.areaKeys.map((k) => String(k).trim()).filter(Boolean)))
      : [];
    const selectedIndices = areaKeys.map((k) => clusters.findIndex((c) => c.areaKey === k)).filter((i) => i >= 0);
    const selectedClusters = selectedIndices.map((i) => clusters[i]);
    const vehicle = vehicleId ? vehicles.find((v) => String(v.id) === vehicleId) : null;
    if (vehicle && classifyVehicleCategory(vehicle.vehicle_type) !== "motorcycle") {
      return NextResponse.json({ error: "Selected vehicle must be a Motorcycle for barangay-concentrated assignment." }, { status: 400 });
    }
    const roadDistKm =
      selectedIndices.length === 2 && roadMatrix && typeof roadMatrix[selectedIndices[0]]?.[selectedIndices[1]] === "number"
        ? roadMatrix[selectedIndices[0]][selectedIndices[1]]
        : null;
    const validation = validateManualAreaAssignment({
      selectedClusters,
      driverCapacityKg: vehicle ? Number(vehicle.capacity_kg) || mcConfig.maxBatchWeightKg : mcConfig.maxBatchWeightKg,
      config: mcConfig,
      roadDistanceKmBetweenAreas: roadDistKm,
    });
    if (!validation.valid) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }
    const { data: saved, error } = await context.serviceClient
      .from("ftm_motorcycle_area_assignments")
      .upsert(
        {
          assignment_date: dateKey,
          driver_id: driverId,
          vehicle_id: vehicleId,
          assigned_areas: selectedClusters.map((c) => ({
            areaKey: c.areaKey,
            barangay: c.barangay,
            city: c.city,
            label: c.label,
            lat: c.lat,
            lng: c.lng,
            parcelCount: c.parcelCount,
            totalWeightKg: c.totalWeightKg,
          })),
          planned_batches: validation.plannedBatches,
          total_assigned_parcels: validation.totalAssignedParcels,
          total_assigned_weight_kg: validation.totalAssignedWeightKg,
          estimated_work_minutes: validation.estimatedWorkMinutes,
          status: "active",
          assigned_by: context.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "assignment_date,driver_id" }
      )
      .select("*")
      .single();
    if (error) {
      return NextResponse.json(
        { error: isMissingTableError(error) ? "Run migration 20261219_vehicle_inclusive_driver_incentives.sql first." : error.message },
        { status: isMissingTableError(error) ? 503 : 500 }
      );
    }
    return NextResponse.json({ assignment: saved });
  }

  return NextResponse.json({ error: `Unsupported action: ${action}` }, { status: 400 });
}

export async function PATCH(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;

  if (context.user.role !== "admin") {
    return NextResponse.json(
      { error: "Administrator access is required to modify vehicle incentive policies." },
      { status: 403 }
    );
  }

  let body: { policy?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }

  const parsed = validateVehicleIncentivePolicy(body.policy);
  if (!parsed.valid) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const saved = await saveVehicleIncentivePolicy(context.serviceClient, parsed.policy, context.user.id);
    return NextResponse.json(saved);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to save incentive policy." },
      { status: 500 }
    );
  }
}
