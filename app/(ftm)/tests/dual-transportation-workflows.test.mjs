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
const autoAssignMod = loadTypeScriptModule(path.join(ftmRoot, "lib", "autoParcelAssignment.ts"), {
  "./motorcycleOperations": motoMod,
  "./transportationWorkflows": workflowMod,
});
const perfMod = loadTypeScriptModule(path.join(ftmRoot, "lib", "driverOperationalPerformance.ts"), {
  "./driverIncentives": driverIncentivesMod,
  "./transportationWorkflows": workflowMod,
});

test("determineWorkflowForVehicle and determineWorkflowForCargo separate motorcycle last-mile from bulk truck", () => {
  assert.equal(workflowMod.determineWorkflowForVehicle("Motorcycle"), "motorcycle_last_mile");
  assert.equal(workflowMod.determineWorkflowForVehicle("Scooter 125cc"), "motorcycle_last_mile");
  assert.equal(workflowMod.determineWorkflowForVehicle("Delivery Van"), "truck_bulk_transport");
  assert.equal(workflowMod.determineWorkflowForVehicle("Light Truck"), "truck_bulk_transport");
  assert.equal(workflowMod.determineWorkflowForVehicle("Heavy Truck"), "truck_bulk_transport");

  assert.equal(workflowMod.determineWorkflowForCargo({ weightKg: 5 }), "motorcycle_last_mile");
  assert.equal(workflowMod.determineWorkflowForCargo({ weightKg: 35 }), "truck_bulk_transport");
  assert.equal(workflowMod.determineWorkflowForCargo({ isSupply: true, weightKg: 3 }), "truck_bulk_transport");
  assert.equal(workflowMod.determineWorkflowForCargo({ maxDimensionCm: 60, weightKg: 4 }), "truck_bulk_transport");
  assert.equal(workflowMod.determineWorkflowForCargo({ preferredVehicleType: "L300 Van", weightKg: 5 }), "truck_bulk_transport");
});

test("motorcycle workload tiers match J&T ranges with default target 80 and suggested limit 100", () => {
  assert.equal(workflowMod.DEFAULT_MOTORCYCLE_DAILY_TARGET, 80);
  assert.equal(workflowMod.DEFAULT_MOTORCYCLE_SUGGESTED_LIMIT, 100);
  assert.equal(workflowMod.DEFAULT_MOTORCYCLE_VERY_HIGH_MAX, 150);

  assert.equal(workflowMod.classifyMotorcycleWorkloadTier(25).key, "low");
  assert.equal(workflowMod.classifyMotorcycleWorkloadTier(50).key, "moderate");
  assert.equal(workflowMod.classifyMotorcycleWorkloadTier(80).key, "normal");
  assert.equal(workflowMod.classifyMotorcycleWorkloadTier(95).key, "high");
  assert.equal(workflowMod.classifyMotorcycleWorkloadTier(120).key, "very_high");

  assert.equal(workflowMod.validateMotorcycleDailyTargets({ dailyParcelTarget: 80, suggestedDailyParcelLimit: 100, maxVeryHighDailyParcels: 150 }).valid, true);
  assert.equal(workflowMod.validateMotorcycleDailyTargets({ dailyParcelTarget: 110, suggestedDailyParcelLimit: 100, maxVeryHighDailyParcels: 150 }).valid, false);
  assert.equal(workflowMod.validateMotorcycleDailyTargets({ dailyParcelTarget: 80, suggestedDailyParcelLimit: 100, maxVeryHighDailyParcels: 200 }).valid, false);
});

test("motorcycle auto-assign prioritizes riders below daily target 80 before high/very-high tiers", () => {
  const binondo = autoAssignMod.METRO_MANILA_BARANGAY_PRESETS.find((z) => z.areaKey === "manila:binondo");
  const drivers = [
    {
      driverId: "d-high",
      driverName: "High Load Rider",
      courierId: "c1",
      isActive: true,
      hasActiveTrip: false,
      activeTripId: null,
      designatedVehicle: { id: "v1", plateNumber: "MC-1", vehicleType: "Motorcycle", vehicleCategory: "motorcycle", capacityKg: 25, fuelEfficiencyKmPerL: 35, isAvailable: true },
      designatedZones: [binondo],
      todayCompletedParcels: 85,
      todayAssignedParcels: 0,
      todayEstimatedMinutes: 0,
    },
    {
      driverId: "d-normal",
      driverName: "Below Target Rider",
      courierId: "c1",
      isActive: true,
      hasActiveTrip: false,
      activeTripId: null,
      designatedVehicle: { id: "v2", plateNumber: "MC-2", vehicleType: "Motorcycle", vehicleCategory: "motorcycle", capacityKg: 25, fuelEfficiencyKmPerL: 35, isAvailable: true },
      designatedZones: [binondo],
      todayCompletedParcels: 30,
      todayAssignedParcels: 0,
      todayEstimatedMinutes: 0,
    },
  ];
  const parcels = [
    { id: "FRT-1", trackingNumber: "T1", destinationAddress: "Binondo, Manila", city: "Manila", lat: 14.5995, lng: 120.9745, weightKg: 2, priority: "Normal", status: "picked_up", createdAt: "2026-12-19T08:00:00Z" },
  ];
  const res = autoAssignMod.planAutomaticParcelAssignments(
    parcels,
    drivers,
    { ...autoAssignMod.DEFAULT_AUTO_PARCEL_ASSIGNMENT_SETTINGS, enabled: true },
    motoMod.DEFAULT_MOTORCYCLE_CONFIG
  );
  assert.equal(res.plans.length, 1);
  assert.equal(res.plans[0].driverId, "d-normal");
  assert.equal(res.plans[0].workflowMode, "motorcycle_last_mile");
  assert.equal(res.plans[0].dailyParcelTarget, 80);
});

test("planBulkTruckAssignments right-sizes capacity, skips busy trucks, and prevents overloading", () => {
  const drivers = [
    {
      driverId: "t-van",
      driverName: "Van Driver",
      courierId: "c1",
      isActive: true,
      hasActiveTrip: false,
      activeTripId: null,
      designatedVehicle: { id: "v-van", plateNumber: "VAN-1", vehicleType: "L300 Van", vehicleCategory: "van", capacityKg: 800, fuelEfficiencyKmPerL: 10, isAvailable: true },
      todayCompletedTrips: 0,
      todayAssignedTrips: 0,
    },
    {
      driverId: "t-heavy",
      driverName: "Heavy Truck Driver",
      courierId: "c1",
      isActive: true,
      hasActiveTrip: false,
      activeTripId: null,
      designatedVehicle: { id: "v-heavy", plateNumber: "TRK-1", vehicleType: "Heavy Truck", vehicleCategory: "heavy_truck", capacityKg: 5000, fuelEfficiencyKmPerL: 5, isAvailable: true },
      todayCompletedTrips: 0,
      todayAssignedTrips: 0,
    },
  ];
  const requests = [
    { id: "r-light", reference: "REQ-1", sourceType: "transport_request", pickupLocation: "Warehouse A", pickupLat: 14.59, pickupLng: 120.97, deliveryLocation: "Branch B", deliveryLat: 14.56, deliveryLng: 121.02, totalWeightKg: 500, totalQuantity: 20, priority: "High" },
    { id: "r-heavy", reference: "REQ-2", sourceType: "transport_request", pickupLocation: "Warehouse A", pickupLat: 14.59, pickupLng: 120.97, deliveryLocation: "Hub C", deliveryLat: 14.65, deliveryLng: 121.05, totalWeightKg: 3000, totalQuantity: 100, priority: "Urgent" },
    { id: "r-too-big", reference: "REQ-3", sourceType: "transport_request", pickupLocation: "Warehouse A", pickupLat: 14.59, pickupLng: 120.97, deliveryLocation: "Hub D", deliveryLat: 14.65, deliveryLng: 121.05, totalWeightKg: 9000, totalQuantity: 500, priority: "Normal" },
  ];

  const res = workflowMod.planBulkTruckAssignments(requests, drivers);
  const byDriver = Object.fromEntries(res.plans.map((p) => [p.driverId, p.requests.map((r) => r.id)]));
  assert.deepEqual(byDriver["t-van"], ["r-light"]);
  assert.deepEqual(byDriver["t-heavy"], ["r-heavy"]);
  assert.equal(res.unassigned.length, 1);
  assert.equal(res.unassigned[0].reasonCode, "exceeds_fleet_capacity");
});

test("Driver Performance dual-workflow metrics populate motorcycle targets and truck cargo metrics with zero financial data", () => {
  const drivers = [
    {
      driverId: "d-mc",
      driverName: "MC Rider",
      email: null, phone: null, avatarUrl: null, employeeId: "E1", jobPosition: "Rider", dispatchStatus: "available",
      vehicleId: "v1", vehiclePlate: "MC-1", vehicleType: "Motorcycle", capacityKg: 25, isDesignatedVehicle: true,
      designatedAreas: [{ areaKey: "manila:binondo", barangay: "Binondo", city: "Manila", label: "Binondo, Manila" }],
    },
    {
      driverId: "d-tk",
      driverName: "Truck Driver",
      email: null, phone: null, avatarUrl: null, employeeId: "E2", jobPosition: "Driver", dispatchStatus: "available",
      vehicleId: "v2", vehiclePlate: "TRK-1", vehicleType: "Heavy Truck", capacityKg: 5000, isDesignatedVehicle: true,
      designatedAreas: [],
    },
  ];
  const snap = perfMod.evaluateFleetOperationalPerformance({
    anchorDate: "2026-12-19",
    startDate: "2026-12-19",
    endDate: "2026-12-19",
    drivers,
    parcelsByDriver: new Map([
      ["d-mc", [{ id: "p1", trip_id: "tm1", status: "delivered", weight_kg: 2, updated_at: "2026-12-19T05:00:00Z" }]],
      ["d-tk", [{ id: "p2", trip_id: "tt1", status: "delivered", weight_kg: 1200, updated_at: "2026-12-19T05:00:00Z" }]],
    ]),
    tripsByDriver: new Map([
      ["d-mc", [{ id: "tm1", status: "Completed", distance_km: 5, completed_at: "2026-12-19T05:00:00Z" }]],
      ["d-tk", [{ id: "tt1", status: "Completed", distance_km: 45, load_kg: 1200, completed_at: "2026-12-19T05:00:00Z" }]],
    ]),
    proofsOfDelivery: [
      { trip_id: "tm1", delivery_photo_url: "https://example.com/1.jpg", delivered_at: "2026-12-19T05:00:00Z" },
      { trip_id: "tt1", delivery_photo_url: "https://example.com/2.jpg", delivered_at: "2026-12-19T05:00:00Z" },
    ],
    deadlineByRoutePlanId: new Map(),
    registeredVehiclesByCategory: { motorcycle: 1, car: 0, van: 0, pickup_truck: 0, medium_truck: 0, heavy_truck: 1 },
    motorcycleDailyTarget: 80,
    supplyQuantitiesByTripId: new Map([["tt1", 150]]),
  });

  const mc = snap.drivers.find((d) => d.driverId === "d-mc");
  const tk = snap.drivers.find((d) => d.driverId === "d-tk");
  assert.equal(mc.workflowMode, "motorcycle_last_mile");
  assert.equal(mc.motorcycleMetrics.dailyDeliveryTarget, 80);
  assert.equal(mc.motorcycleMetrics.todayVerifiedDeliveries, 1);
  assert.equal(tk.workflowMode, "truck_bulk_transport");
  assert.equal(tk.truckMetrics.completedTrips, 1);
  assert.equal(tk.truckMetrics.transportedCargoKg, 1200);
  assert.equal(tk.truckMetrics.deliveredSupplyQuantity, 150);

  // Confirm Driver App DashboardScreen removed all financial/payout lines
  const mobileDash = readFileSync("c:/Users/Adrian D. Aseo/Desktop/driver-app/mobile/src/screens/DashboardScreen.js", "utf8");
  assert.doesNotMatch(mobileDash, /Base Daily Pay|Total Est\. Daily Payout|Verified Parcel Incentive|₱/);
});
