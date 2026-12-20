import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { runInThisContext } from "node:vm";
import { fileURLToPath } from "node:url";
import * as ts from "typescript";

function loadTypeScriptModule(modulePath, dependencies = {}) {
  const source = readFileSync(modulePath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const targetModule = { exports: {} };
  const loadModule = runInThisContext(
    `(function (exports, require, module) { ${outputText}\n})`,
    { filename: modulePath }
  );
  loadModule(
    targetModule.exports,
    (name) => {
      if (Object.hasOwn(dependencies, name)) return dependencies[name];
      throw new Error(`Unexpected dependency: ${name}`);
    },
    targetModule
  );
  return targetModule.exports;
}

const directory = path.dirname(fileURLToPath(import.meta.url));
const ftmRoot = path.resolve(directory, "..");
const motoMod = loadTypeScriptModule(path.join(ftmRoot, "lib", "motorcycleOperations.ts"));
const driverIncentivesMod = loadTypeScriptModule(path.join(ftmRoot, "lib", "driverIncentives.ts"), {
  "./motorcycleOperations": motoMod,
});
const workflowMod = loadTypeScriptModule(path.join(ftmRoot, "lib", "transportationWorkflows.ts"), {
  "./driverIncentives": driverIncentivesMod,
  "./motorcycleOperations": motoMod,
});
const perfMod = loadTypeScriptModule(path.join(ftmRoot, "lib", "driverOperationalPerformance.ts"), {
  "./driverIncentives": driverIncentivesMod,
  "./transportationWorkflows": workflowMod,
});

const {
  classifyParcelOperationalBucket,
  computePeriodMetrics,
  evaluateFleetOperationalPerformance,
} = perfMod;

test("classifyParcelOperationalBucket counts completed only when verified via POD", () => {
  const verifiedTrips = new Set(["T-VERIFIED"]);
  const verifiedParcels = new Set(["P-DIRECT-POD"]);

  assert.equal(
    classifyParcelOperationalBucket({ id: "P1", trip_id: "T-VERIFIED", status: "delivered" }, verifiedTrips, verifiedParcels).bucket,
    "verified_completed"
  );
  assert.equal(
    classifyParcelOperationalBucket({ id: "P-DIRECT-POD", status: "delivered" }, verifiedTrips, verifiedParcels).bucket,
    "verified_completed"
  );
  assert.equal(
    classifyParcelOperationalBucket({ id: "P2", trip_id: "T-NO-POD", status: "delivered" }, verifiedTrips, verifiedParcels).bucket,
    "unverified_completed"
  );
  assert.equal(
    classifyParcelOperationalBucket({ id: "P3", status: "picked_up" }, verifiedTrips, verifiedParcels).bucket,
    "pending"
  );
  assert.equal(
    classifyParcelOperationalBucket({ id: "P4", status: "in_transit" }, verifiedTrips, verifiedParcels).bucket,
    "in_transit"
  );
  assert.equal(
    classifyParcelOperationalBucket({ id: "P5", status: "returned_to_origin" }, verifiedTrips, verifiedParcels).bucket,
    "returned"
  );
  assert.equal(
    classifyParcelOperationalBucket({ id: "P6", status: "failed" }, verifiedTrips, verifiedParcels).bucket,
    "failed"
  );
  assert.equal(
    classifyParcelOperationalBucket({ id: "P7", status: "cancelled" }, verifiedTrips, verifiedParcels).bucket,
    "cancelled"
  );
});

test("computePeriodMetrics deduplicates parcels, separates buckets, and calculates rates accurately", () => {
  const parcels = [
    { id: "p-1", trip_id: "t-1", status: "delivered", weight_kg: 2 },
    { id: "p-1", trip_id: "t-1", status: "delivered", weight_kg: 2 }, // duplicate
    { id: "p-2", trip_id: "t-1", status: "delivered", weight_kg: 3 },
    { id: "p-3", trip_id: "t-2", status: "delivered", weight_kg: 1 }, // missing POD
    { id: "p-4", trip_id: "t-3", status: "in_transit", weight_kg: 4 },
    { id: "p-5", trip_id: "t-3", status: "picked_up", weight_kg: 1 },
    { id: "p-6", trip_id: "t-4", status: "returned", weight_kg: 2 },
    { id: "p-7", trip_id: "t-5", status: "failed", weight_kg: 1 },
    { id: "p-8", trip_id: "t-6", status: "cancelled", weight_kg: 1 },
  ];
  const trips = [
    { id: "t-1", status: "Completed", eta_at: "2026-12-19T10:00:00Z", completed_at: "2026-12-19T09:50:00Z" }, // on time
    { id: "t-2", status: "Completed", eta_at: "2026-12-19T10:00:00Z", completed_at: "2026-12-19T11:00:00Z" }, // late
    { id: "t-3", status: "In Transit" },
  ];
  const verifiedTrips = new Set(["t-1"]);

  const metrics = computePeriodMetrics(parcels, trips, verifiedTrips, new Set(), new Map());
  assert.equal(metrics.duplicateParcelsExcluded, 1);
  assert.equal(metrics.totalAssignedParcels, 8);
  assert.equal(metrics.verifiedCompletedDeliveries, 2);
  assert.equal(metrics.unverifiedCompletedCount, 1);
  assert.equal(metrics.inTransitDeliveries, 1);
  assert.equal(metrics.pendingDeliveries, 1);
  assert.equal(metrics.returnedParcels, 1);
  assert.equal(metrics.failedDeliveries, 1);
  assert.equal(metrics.cancelledDeliveries, 1);
  assert.equal(metrics.completedTrips, 2);
  assert.equal(metrics.activeTrips, 1);
  // resolved = 2 verified + 1 unverified + 1 ret + 1 fail + 1 canc = 6; success = 2/6 = 33.3%
  assert.equal(metrics.deliverySuccessRatePct, 33.3);
  assert.equal(metrics.onTimeDeliveryRatePct, 50);
});

test("evaluateFleetOperationalPerformance computes daily/weekly/monthly breakdowns, workload, and fair category ranks", () => {
  const drivers = [
    {
      driverId: "d-mc-1",
      driverName: "MC Rider A",
      email: "a@test",
      phone: null,
      avatarUrl: null,
      employeeId: "EMP-1",
      jobPosition: "Rider",
      dispatchStatus: "available",
      vehicleId: "v-1",
      vehiclePlate: "MC-01",
      vehicleType: "Motorcycle",
      capacityKg: 25,
      isDesignatedVehicle: true,
      designatedAreas: [{ areaKey: "manila:binondo", barangay: "Binondo", city: "Manila", label: "Binondo, Manila" }],
    },
    {
      driverId: "d-van-1",
      driverName: "Van Driver B",
      email: "b@test",
      phone: null,
      avatarUrl: null,
      employeeId: "EMP-2",
      jobPosition: "Driver",
      dispatchStatus: "available",
      vehicleId: "v-2",
      vehiclePlate: "VAN-01",
      vehicleType: "L300 Van",
      capacityKg: 1000,
      isDesignatedVehicle: true,
      designatedAreas: [],
    },
  ];

  const parcelsByDriver = new Map([
    [
      "d-mc-1",
      [
        { id: "m-today", trip_id: "tm-1", status: "delivered", weight_kg: 3, updated_at: "2026-12-19T05:00:00Z" },
        { id: "m-week", trip_id: "tm-1", status: "delivered", weight_kg: 2, updated_at: "2026-12-15T05:00:00Z" },
        { id: "m-month", trip_id: "tm-1", status: "delivered", weight_kg: 4, updated_at: "2026-12-01T05:00:00Z" },
        { id: "m-active", trip_id: "tm-2", status: "in_transit", weight_kg: 5, updated_at: "2026-12-19T06:00:00Z" },
      ],
    ],
    [
      "d-van-1",
      [
        { id: "v-today", trip_id: "tv-1", status: "delivered", weight_kg: 120, updated_at: "2026-12-19T05:00:00Z" },
      ],
    ],
  ]);

  const tripsByDriver = new Map([
    [
      "d-mc-1",
      [
        { id: "tm-1", status: "Completed", distance_km: 12, eta_at: "2026-12-19T06:00:00Z", completed_at: "2026-12-19T05:30:00Z" },
        { id: "tm-2", status: "In Transit", distance_km: 5, created_at: "2026-12-19T06:00:00Z" },
      ],
    ],
    [
      "d-van-1",
      [
        { id: "tv-1", status: "Completed", distance_km: 40, eta_at: "2026-12-19T06:00:00Z", completed_at: "2026-12-19T05:50:00Z" },
      ],
    ],
  ]);

  const proofs = [
    { trip_id: "tm-1", delivery_photo_url: "https://example.com/pod1.jpg", delivered_at: "2026-12-19T05:30:00Z" },
    { trip_id: "tv-1", delivery_photo_url: "https://example.com/pod2.jpg", delivered_at: "2026-12-19T05:50:00Z" },
  ];

  const snapshot = evaluateFleetOperationalPerformance({
    anchorDate: "2026-12-19",
    startDate: "2026-11-20",
    endDate: "2026-12-19",
    drivers,
    parcelsByDriver,
    tripsByDriver,
    proofsOfDelivery: proofs,
    deadlineByRoutePlanId: new Map(),
    registeredVehiclesByCategory: { motorcycle: 1, car: 0, van: 1, pickup_truck: 0, medium_truck: 0, heavy_truck: 0 },
  });

  const mc = snapshot.drivers.find((d) => d.driverId === "d-mc-1");
  const van = snapshot.drivers.find((d) => d.driverId === "d-van-1");
  assert.ok(mc && van);

  // Each driver is #1 in their own vehicle category (fair comparison)
  assert.equal(mc.categoryRank, 1);
  assert.equal(mc.categoryPeerCount, 1);
  assert.equal(van.categoryRank, 1);
  assert.equal(van.categoryPeerCount, 1);

  assert.equal(mc.periodBreakdown.daily.verifiedCompletedDeliveries, 1);
  assert.equal(mc.periodBreakdown.weekly.verifiedCompletedDeliveries, 2);
  assert.equal(mc.periodBreakdown.monthly.verifiedCompletedDeliveries, 3);
  assert.equal(mc.workload.activeParcels, 1);
  assert.equal(mc.workload.activeWeightKg, 5);
  assert.equal(mc.workload.completedParcels, 3);
  assert.equal(mc.workload.completedWeightKg, 9);
  assert.equal(snapshot.kpis.verifiedCompletedDeliveries, 4);
  assert.equal(snapshot.trends.daily.length > 0, true);
  assert.equal(snapshot.trends.weekly.length, 4);
  assert.equal(snapshot.trends.monthly.length, 6);
});

test("Driver Performance page and API contain zero financial or payroll references", () => {
  const pageSrc = readFileSync(path.join(ftmRoot, "(pages)", "driver", "performance", "page.tsx"), "utf8");
  const apiSrc = readFileSync(path.join(ftmRoot, "api", "vrds", "driver-performance", "route.ts"), "utf8");
  const libSrc = readFileSync(path.join(ftmRoot, "lib", "driverOperationalPerformance.ts"), "utf8");

  const forbidden = /\b(basePay|base_compensation|salary|bonus|payout|payroll|commission|deductions_amount|adjustments_amount|totalEstimatedPayout|PHP|Wallet)\b|₱|\/api\/vrds\/driver-incentives/i;
  assert.doesNotMatch(pageSrc, forbidden);
  assert.doesNotMatch(apiSrc, forbidden);
  assert.doesNotMatch(libSrc, /\b(basePay|base_compensation|salary|bonus|payout|payroll|commission|deductions_amount|adjustments_amount|totalEstimatedPayout|PHP|Wallet)\b|₱|\/api\/vrds\/driver-incentives/i);
});
