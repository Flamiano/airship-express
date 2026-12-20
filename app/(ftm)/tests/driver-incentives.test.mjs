import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
const motoMod = loadTypeScriptModule(path.resolve(directory, "../lib/motorcycleOperations.ts"));
const {
  DEFAULT_VEHICLE_INCENTIVE_POLICY,
  classifyVehicleCategory,
  validateVehicleIncentivePolicy,
  calculateVehicleDriverIncentive,
  planMultiVehicleWorkload,
} = loadTypeScriptModule(path.resolve(directory, "../lib/driverIncentives.ts"), {
  "./motorcycleOperations": motoMod,
});

test("classifyVehicleCategory maps all registered fleet vehicle types", () => {
  assert.equal(classifyVehicleCategory("Motorcycle"), "motorcycle");
  assert.equal(classifyVehicleCategory("Scooter 125cc"), "motorcycle");
  assert.equal(classifyVehicleCategory("Sedan"), "car");
  assert.equal(classifyVehicleCategory("MPV"), "car");
  assert.equal(classifyVehicleCategory("Delivery Van"), "van");
  assert.equal(classifyVehicleCategory("Mitsubishi L300"), "van");
  assert.equal(classifyVehicleCategory("Pickup Truck"), "pickup_truck");
  assert.equal(classifyVehicleCategory("Light Truck"), "pickup_truck");
  assert.equal(classifyVehicleCategory("Medium Truck"), "medium_truck");
  assert.equal(classifyVehicleCategory("6-Wheeler Elf"), "medium_truck");
  assert.equal(classifyVehicleCategory("Heavy Truck"), "heavy_truck");
  assert.equal(classifyVehicleCategory("Wing Van"), "heavy_truck");
});

test("different vehicle categories compute distinct base rates, thresholds, tiers, and distance bonuses", () => {
  const trips = [
    { id: "t1", status: "Completed", distance_km: 50, eta_at: "2026-12-19T06:00:00Z", completed_at: "2026-12-19T05:50:00Z" },
  ];
  const proofs = [{ trip_id: "t1", delivery_photo_url: "https://example.com/pod.jpg", delivered_at: "2026-12-19T05:50:00Z" }];
  const parcels = Array.from({ length: 25 }, (_, i) => ({ id: `p-${i}`, trip_id: "t1", status: "delivered" }));

  const mc = calculateVehicleDriverIncentive({ vehicleType: "Motorcycle", trips, parcels, proofsOfDelivery: proofs, policy: DEFAULT_VEHICLE_INCENTIVE_POLICY });
  const van = calculateVehicleDriverIncentive({ vehicleType: "L300 Van", trips, parcels, proofsOfDelivery: proofs, policy: DEFAULT_VEHICLE_INCENTIVE_POLICY });
  const heavy = calculateVehicleDriverIncentive({ vehicleType: "Heavy Truck", trips, parcels, proofsOfDelivery: proofs, policy: DEFAULT_VEHICLE_INCENTIVE_POLICY });

  assert.equal(mc.baseCompensation, 650);
  assert.equal(van.baseCompensation, 850);
  assert.equal(heavy.baseCompensation, 1250);

  assert.equal(mc.routeDistanceBonusAmount, 0);
  assert.equal(van.routeDistanceBonusAmount, 75); // 50 * 1.5
  assert.equal(heavy.routeDistanceBonusAmount, 175); // 50 * 3.5

  assert.notEqual(mc.totalEstimatedPayout, van.totalEstimatedPayout);
  assert.notEqual(van.totalEstimatedPayout, heavy.totalEstimatedPayout);
  assert.ok(heavy.totalEstimatedPayout > van.totalEstimatedPayout);
});

test("duplicate parcel credits are blocked both within a batch and across prior credited IDs", () => {
  const trips = [{ id: "t1", status: "Completed", distance_km: 15 }];
  const proofs = [{ trip_id: "t1", delivery_photo_url: "https://example.com/pod.jpg", delivered_at: "2026-12-19T05:00:00Z" }];
  const parcels = [
    { id: "p-1", trip_id: "t1", status: "delivered" },
    { id: "p-1", trip_id: "t1", status: "delivered" }, // duplicate in array
    { id: "p-2", trip_id: "t1", status: "delivered" }, // already credited earlier
    { id: "p-3", trip_id: "t1", status: "delivered" }, // valid new credit
    { id: "p-4", trip_id: "t1", status: "cancelled" },
    { id: "p-5", trip_id: "t1", status: "returned" },
  ];

  const res = calculateVehicleDriverIncentive({
    vehicleType: "Delivery Van",
    trips,
    parcels,
    proofsOfDelivery: proofs,
    policy: DEFAULT_VEHICLE_INCENTIVE_POLICY,
    alreadyCreditedParcelIds: new Set(["p-2"]),
  });

  assert.equal(res.verifiedCompletedParcels, 2); // only p-1 and p-3
  assert.deepEqual(res.creditedParcelIds, ["p-1", "p-3"]);
  assert.equal(res.duplicateCreditsPrevented, 2);
  assert.equal(res.excludedParcels.duplicate, 2);
  assert.equal(res.excludedParcels.cancelled, 1);
  assert.equal(res.excludedParcels.returned, 1);
});

test("validateVehicleIncentivePolicy enforces motorcycle <= 2 areas and rejects overlapping tiers", () => {
  const badMc = structuredClone(DEFAULT_VEHICLE_INCENTIVE_POLICY);
  badMc.categories.motorcycle.maxAreasPerDriverPerDay = 4;
  assert.equal(validateVehicleIncentivePolicy(badMc).valid, false);

  const badVan = structuredClone(DEFAULT_VEHICLE_INCENTIVE_POLICY);
  badVan.categories.van.incentiveTiers = [
    { id: "v1", label: "A", minParcels: 10, maxParcels: 30, ratePerParcel: 15, tierBonus: 0 },
    { id: "v2", label: "B", minParcels: 25, maxParcels: 50, ratePerParcel: 20, tierBonus: 100 },
  ];
  assert.equal(validateVehicleIncentivePolicy(badVan).valid, false);
});

test("planMultiVehicleWorkload keeps heavy parcels out of motorcycles and routes them to larger vehicles", () => {
  const parcels = [
    { id: "mc-1", destination_address: "Bel-Air, Makati", city: "Makati", dest_lat: 14.558, dest_lng: 121.028, weight_kg: 3 },
    { id: "mc-2", destination_address: "Salcedo, Makati", city: "Makati", dest_lat: 14.560, dest_lng: 121.024, weight_kg: 4 },
    { id: "big-1", destination_address: "BGC, Taguig", city: "Taguig", dest_lat: 14.550, dest_lng: 121.049, weight_kg: 42 },
  ];
  const plan = planMultiVehicleWorkload({
    parcels,
    motorcycleDrivers: [{ id: "d1", fullName: "Rider 1", vehicleId: "M1", vehiclePlate: "MC-01", capacityKg: 25 }],
    policy: DEFAULT_VEHICLE_INCENTIVE_POLICY,
  });
  assert.equal(plan.motorcycleAssignments.length, 1);
  assert.equal(plan.motorcycleAssignments[0].totalAssignedParcels, 2);
  assert.deepEqual(plan.largerVehicleParcelIds, ["big-1"]);
  assert.equal(plan.largerVehicleTotalWeightKg, 42);
});

test("multi-day scaling, success rate, milestones, performance status, and deductions/adjustments compute accurately", () => {
  const trips = [
    { id: "t1", status: "Completed", distance_km: 30, eta_at: "2026-12-19T06:00:00Z", completed_at: "2026-12-19T05:40:00Z" },
  ];
  const proofs = [{ trip_id: "t1", delivery_photo_url: "https://example.com/pod.jpg", delivered_at: "2026-12-19T05:40:00Z" }];
  const parcels = [
    ...Array.from({ length: 42 }, (_, i) => ({ id: `ok-${i}`, trip_id: "t1", status: "delivered" })),
    { id: "fail-1", trip_id: "t1", status: "failed" },
  ];

  const res = calculateVehicleDriverIncentive({
    vehicleType: "Motorcycle",
    trips,
    parcels,
    proofsOfDelivery: proofs,
    policy: DEFAULT_VEHICLE_INCENTIVE_POLICY,
    periodDays: 2,
    deductionsAmount: 100,
    adjustmentsAmount: 50,
    adjustmentReason: "Toll reimbursement + late key fee",
  });

  assert.equal(res.periodDays, 2);
  assert.equal(res.periodParcelTarget, 40);
  assert.equal(res.baseCompensation, 1300); // 650 * 2
  assert.equal(res.verifiedCompletedParcels, 42);
  assert.equal(res.failedOrReturnedCount, 1);
  assert.equal(res.successRatePct, 97.7); // 42 / 43
  assert.equal(res.performanceStatus, "Top Performer");
  assert.ok(res.milestonesAchieved.some((m) => m.kind === "target"));
  assert.ok(res.milestonesAchieved.some((m) => m.kind === "on_time"));
  assert.equal(res.deductionsAmount, 100);
  assert.equal(res.adjustmentsAmount, 50);
  assert.equal(res.adjustmentReason, "Toll reimbursement + late key fee");
  assert.equal(
    res.totalEstimatedPayout,
    Number((res.baseCompensation + res.totalAdditionalIncentives + 50 - 100).toFixed(2))
  );
});

test("standalone driver incentives pages are removed and consolidated into Driver Performance, Parcel Ops, and Supply Ops", () => {
  const ftmRoot = path.resolve(directory, "..");
  assert.equal(existsSync(path.resolve(ftmRoot, "(pages)/vrds/driver-incentives/page.tsx")), false);
  assert.equal(existsSync(path.resolve(ftmRoot, "(pages)/vrds/driver-incentives/DriverIncentivesWorkspace.tsx")), false);
  assert.equal(existsSync(path.resolve(ftmRoot, "(pages)/vrds/motorcycle-ops/page.tsx")), false);

  const navConfig = readFileSync(path.resolve(ftmRoot, "components/global/ftmNavConfig.ts"), "utf8");
  assert.doesNotMatch(navConfig, /\/vrds\/driver-incentives/);
  assert.match(navConfig, /\/driver\/performance/);

  const parcelsPage = readFileSync(path.resolve(ftmRoot, "(pages)/vrds/parcels/page.tsx"), "utf8");
  assert.match(parcelsPage, /VehicleAreaRulesPanel/);
  assert.match(parcelsPage, /context="parcel"/);
  assert.doesNotMatch(parcelsPage, /href="\/vrds\/driver-incentives"/);

  const supplyPage = readFileSync(path.resolve(ftmRoot, "(pages)/supply-operations/SupplyOperationsWorkspace.tsx"), "utf8");
  assert.match(supplyPage, /VehicleAreaRulesPanel/);
  assert.match(supplyPage, /context="supply"/);

  const assignmentPanel = readFileSync(path.resolve(ftmRoot, "(pages)/vrds/missions/DispatchAssignmentPanel.tsx"), "utf8");
  assert.match(assignmentPanel, /designated_vehicle_id/);
  assert.match(assignmentPanel, /\/api\/drivers\/designated-vehicle/);
  assert.doesNotMatch(assignmentPanel, /href="\/vrds\/driver-incentives"/);

  const routePlanning = readFileSync(path.resolve(ftmRoot, "(pages)/vrds/route-planning/RoutePlanningWorkspace.tsx"), "utf8");
  assert.doesNotMatch(routePlanning, /href="\/vrds\/driver-incentives"/);

  const bookingsLib = readFileSync(path.resolve(ftmRoot, "lib/server/ftmBookings.ts"), "utf8");
  assert.match(bookingsLib, /getActiveDesignatedVehicles/);
  assert.match(bookingsLib, /Motorcycle coverage limit/);
  assert.match(bookingsLib, /is designated to/);
});

test("setDriverDesignatedVehicle rejects conflicting ownership across active drivers with 409", async () => {
  const ftmRoot = path.resolve(directory, "..");
  const driverIncMod = loadTypeScriptModule(path.resolve(ftmRoot, "lib/driverIncentives.ts"), {
    "./motorcycleOperations": motoMod,
  });
  const designatedMod = loadTypeScriptModule(path.resolve(ftmRoot, "lib/server/ftmDesignatedVehicles.ts"), {
    "server-only": {},
    "../driverIncentives": driverIncMod,
  });

  const users = [
    { id: "d1", full_name: "Rider One", email: "r1@airship.test", role: "driver", is_active: true, courier_id: "c1" },
    { id: "d2", full_name: "Rider Two", email: "r2@airship.test", role: "driver", is_active: true, courier_id: "c1" },
  ];
  const vehicles = [
    { id: "MC-01", plate_number: "MOTO-101", vehicle_type: "Motorcycle", capacity_kg: 25, status: "Available", availability: "available", driver: "Rider One", courier_id: "c1" },
  ];
  const assignments = [
    { id: "a1", driver_id: "d1", vehicle_id: "MC-01", assigned_by: "adm", assigned_at: "2026-12-19T00:00:00Z", released_at: null, status: "active", remarks: null },
  ];

  const mockDb = {
    from(table) {
      const filters = {};
      const rows = table === "users" ? users : table === "vehicles" ? vehicles : assignments;
      const chain = {
        select() { return chain; },
        eq(col, val) { filters[col] = val; return chain; },
        is(col, val) { filters[col] = val; return chain; },
        order() { return chain; },
        maybeSingle() {
          const hit = rows.find((r) => Object.entries(filters).every(([k, v]) => r[k] === v)) || null;
          return Promise.resolve({ data: hit, error: null });
        },
        then(resolve) {
          const hit = rows.filter((r) => Object.entries(filters).every(([k, v]) => (v === null ? r[k] == null : r[k] === v)));
          return Promise.resolve({ data: hit, error: null }).then(resolve);
        },
      };
      return chain;
    },
  };

  await assert.rejects(
    () =>
      designatedMod.setDriverDesignatedVehicle(mockDb, {
        driverId: "d2",
        vehicleId: "MC-01",
        actorId: "admin-1",
      }),
    (err) => err && err.status === 409 && /already designated to Rider One/.test(err.message)
  );
});

test("VehicleAreaRulesPanel uses a two-tab switcher (Vehicle Rules / Barangay Rules) and preserves core assignment APIs", () => {
  const ftmRoot = path.resolve(directory, "..");
  const panel = readFileSync(path.resolve(ftmRoot, "components/vrds/VehicleAreaRulesPanel.tsx"), "utf8");
  assert.match(panel, /Vehicle Rules/);
  assert.match(panel, /Barangay Rules/);
  assert.match(panel, /activeTab === "vehicle_rules" &&/);
  assert.match(panel, /activeTab === "barangay_rules" &&/);
  assert.match(panel, /\/api\/drivers\/designated-vehicle/);
  assert.match(panel, /\/api\/vrds\/auto-parcel-assignment/);
  assert.match(panel, /role="tablist"/);
  assert.match(panel, /role="tabpanel"/);
});
