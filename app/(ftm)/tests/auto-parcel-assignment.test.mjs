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
const motorcycleOps = loadTypeScriptModule(
  path.join(directory, "..", "lib", "motorcycleOperations.ts")
);
const driverIncentives = loadTypeScriptModule(
  path.join(directory, "..", "lib", "driverIncentives.ts"),
  { "./motorcycleOperations": motorcycleOps }
);
const transportationWorkflows = loadTypeScriptModule(
  path.join(directory, "..", "lib", "transportationWorkflows.ts"),
  { "./driverIncentives": driverIncentives, "./motorcycleOperations": motorcycleOps }
);
const autoAssign = loadTypeScriptModule(
  path.join(directory, "..", "lib", "autoParcelAssignment.ts"),
  { "./motorcycleOperations": motorcycleOps, "./transportationWorkflows": transportationWorkflows }
);

const {
  DEFAULT_AUTO_PARCEL_ASSIGNMENT_SETTINGS,
  METRO_MANILA_BARANGAY_PRESETS,
  normalizeDriverDesignatedZones,
  matchParcelToDesignatedZones,
  planAutomaticParcelAssignments,
} = autoAssign;

const BINONDO = METRO_MANILA_BARANGAY_PRESETS.find((z) => z.areaKey === "manila:binondo");
const ERMITA = METRO_MANILA_BARANGAY_PRESETS.find((z) => z.areaKey === "manila:ermita");
const ALABANG = METRO_MANILA_BARANGAY_PRESETS.find((z) => z.areaKey === "muntinlupa:alabang");
const BEL_AIR = METRO_MANILA_BARANGAY_PRESETS.find((z) => z.areaKey === "makati:bel-air");

function makeDriver(overrides = {}) {
  return {
    driverId: "drv-1",
    driverName: "Rider One",
    courierId: "courier-1",
    isActive: true,
    hasActiveTrip: false,
    activeTripId: null,
    designatedVehicle: {
      id: "veh-1",
      plateNumber: "MC-101",
      vehicleType: "Motorcycle",
      vehicleCategory: "motorcycle",
      capacityKg: 25,
      fuelEfficiencyKmPerL: 35,
      isAvailable: true,
    },
    designatedZones: [BINONDO],
    todayCompletedParcels: 0,
    todayAssignedParcels: 0,
    todayEstimatedMinutes: 0,
    ...overrides,
  };
}

function makeParcel(overrides = {}) {
  return {
    id: "FRT-1",
    trackingNumber: "TRK-1",
    destinationAddress: "123 Ongpin St, Binondo, Manila",
    city: "Manila",
    lat: 14.5998,
    lng: 120.9749,
    weightKg: 2,
    dimensions: "20x20x15",
    priority: "Normal",
    status: "picked_up",
    createdAt: "2026-12-19T08:00:00Z",
    bookingId: null,
    routePlanId: null,
    tripId: null,
    driverId: null,
    ...overrides,
  };
}

test("normalizeDriverDesignatedZones enforces max 2 nearby barangays and rejects distant zones", () => {
  const ok = normalizeDriverDesignatedZones([BINONDO, ERMITA], 2, 5.5);
  assert.equal(ok.valid, true);
  assert.equal(ok.zones.length, 2);

  const tooMany = normalizeDriverDesignatedZones([BINONDO, ERMITA, BEL_AIR], 2, 5.5);
  assert.equal(tooMany.valid, false);
  assert.match(tooMany.error, /up to 2 nearby/i);

  const tooFar = normalizeDriverDesignatedZones([BINONDO, ALABANG], 2, 5.5);
  assert.equal(tooFar.valid, false);
  assert.match(tooFar.error, /km apart/i);
});

test("matchParcelToDesignatedZones matches exact areaKey, barangay name, and proximity within radius", () => {
  const exact = matchParcelToDesignatedZones(
    { destinationAddress: "Quintin Paredes, Binondo, Manila", city: "Manila", lat: 14.5995, lng: 120.9745 },
    [BINONDO],
    3.5
  );
  assert.equal(exact.matched, true);
  assert.equal(exact.matchType, "exact_barangay");

  const byName = matchParcelToDesignatedZones(
    { destinationAddress: "Unit 5, Near Binondo Church", city: "Metro Manila", lat: null, lng: null },
    [BINONDO],
    3.5
  );
  assert.equal(byName.matched, true);
  assert.ok(["exact_barangay", "barangay_name"].includes(byName.matchType));

  const byProximity = matchParcelToDesignatedZones(
    { destinationAddress: "Unnamed Street, Manila", city: "Manila", lat: 14.602, lng: 120.977 },
    [BINONDO],
    3.5
  );
  assert.equal(byProximity.matched, true);
  assert.equal(byProximity.matchType, "zone_proximity");

  const miss = matchParcelToDesignatedZones(
    { destinationAddress: "Alabang Town Center, Muntinlupa", city: "Muntinlupa", lat: 14.4212, lng: 121.0416 },
    [BINONDO],
    3.5
  );
  assert.equal(miss.matched, false);
});

test("planAutomaticParcelAssignments matches strictly to designated zones and leaves unmatched parcels unassigned", () => {
  const drivers = [
    makeDriver({ driverId: "drv-binondo", driverName: "Binondo Rider", designatedZones: [BINONDO] }),
  ];
  const parcels = [
    makeParcel({ id: "FRT-B1", trackingNumber: "TRK-B1" }),
    makeParcel({
      id: "FRT-ALABANG",
      trackingNumber: "TRK-ALABANG",
      destinationAddress: "Alabang, Muntinlupa",
      city: "Muntinlupa",
      lat: 14.4212,
      lng: 121.0416,
    }),
  ];

  const result = planAutomaticParcelAssignments(
    parcels,
    drivers,
    { ...DEFAULT_AUTO_PARCEL_ASSIGNMENT_SETTINGS, enabled: true },
    motorcycleOps.DEFAULT_MOTORCYCLE_CONFIG
  );

  assert.equal(result.plans.length, 1);
  assert.equal(result.plans[0].driverId, "drv-binondo");
  assert.deepEqual(result.plans[0].parcels.map((p) => p.id), ["FRT-B1"]);
  assert.equal(result.unassigned.length, 1);
  assert.equal(result.unassigned[0].parcelId, "FRT-ALABANG");
  assert.equal(result.unassigned[0].reasonCode, "no_matching_driver_zone");
});

test("planAutomaticParcelAssignments prioritizes Urgent > High > Normal > Low", () => {
  const drivers = [
    makeDriver({
      driverId: "drv-1",
      designatedVehicle: {
        id: "veh-1",
        plateNumber: "MC-1",
        vehicleType: "Motorcycle",
        vehicleCategory: "motorcycle",
        capacityKg: 10,
        fuelEfficiencyKmPerL: 35,
        isAvailable: true,
      },
      designatedZones: [BINONDO],
    }),
  ];
  const parcels = [
    makeParcel({ id: "FRT-LOW", trackingNumber: "TRK-LOW", priority: "Low", weightKg: 6 }),
    makeParcel({ id: "FRT-HIGH", trackingNumber: "TRK-HIGH", priority: "High", weightKg: 4 }),
    makeParcel({ id: "FRT-URGENT", trackingNumber: "TRK-URGENT", priority: "Urgent", weightKg: 5 }),
  ];

  const result = planAutomaticParcelAssignments(
    parcels,
    drivers,
    { ...DEFAULT_AUTO_PARCEL_ASSIGNMENT_SETTINGS, enabled: true, respectPriorityOrder: true },
    motorcycleOps.DEFAULT_MOTORCYCLE_CONFIG
  );

  assert.equal(result.plans.length, 1);
  assert.deepEqual(
    result.plans[0].parcels.map((p) => p.id),
    ["FRT-URGENT", "FRT-HIGH"]
  );
  assert.equal(result.unassigned.length, 1);
  assert.equal(result.unassigned[0].parcelId, "FRT-LOW");
  assert.equal(result.unassigned[0].reasonCode, "capacity_or_hours_exhausted");
});

test("planAutomaticParcelAssignments distributes parcels fairly across eligible drivers in the same area", () => {
  const drivers = [
    makeDriver({ driverId: "drv-a", driverName: "Rider A", designatedZones: [BINONDO], todayAssignedParcels: 0 }),
    makeDriver({ driverId: "drv-b", driverName: "Rider B", designatedZones: [BINONDO], todayAssignedParcels: 0 }),
  ];
  const parcels = [
    makeParcel({ id: "FRT-1", trackingNumber: "T1" }),
    makeParcel({ id: "FRT-2", trackingNumber: "T2" }),
    makeParcel({ id: "FRT-3", trackingNumber: "T3" }),
    makeParcel({ id: "FRT-4", trackingNumber: "T4" }),
  ];

  const result = planAutomaticParcelAssignments(
    parcels,
    drivers,
    { ...DEFAULT_AUTO_PARCEL_ASSIGNMENT_SETTINGS, enabled: true },
    motorcycleOps.DEFAULT_MOTORCYCLE_CONFIG
  );

  assert.equal(result.plans.length, 2);
  const counts = result.plans.map((p) => p.parcels.length).sort();
  assert.deepEqual(counts, [2, 2]);
  assert.equal(result.unassigned.length, 0);
});

test("planAutomaticParcelAssignments rejects overweight/oversized parcels, busy riders, and duplicate assignments", () => {
  const drivers = [
    makeDriver({
      driverId: "drv-busy",
      driverName: "Busy Rider",
      designatedZones: [ERMITA],
      hasActiveTrip: true,
      activeTripId: "TRIP-99",
    }),
    makeDriver({
      driverId: "drv-free",
      driverName: "Free Rider",
      designatedZones: [BINONDO],
    }),
  ];
  const parcels = [
    makeParcel({ id: "FRT-HEAVY", trackingNumber: "T-HEAVY", weightKg: 40 }),
    makeParcel({
      id: "FRT-ERMITA",
      trackingNumber: "T-ERMITA",
      destinationAddress: "100 Padre Faura St, Ermita, Manila",
      lat: 14.5818,
      lng: 120.9834,
    }),
    makeParcel({ id: "FRT-DUP", trackingNumber: "T-DUP", bookingId: "BK-1" }),
  ];

  const result = planAutomaticParcelAssignments(
    parcels,
    drivers,
    { ...DEFAULT_AUTO_PARCEL_ASSIGNMENT_SETTINGS, enabled: true },
    motorcycleOps.DEFAULT_MOTORCYCLE_CONFIG
  );

  assert.equal(result.skippedAlreadyAssignedCount, 1);
  assert.equal(result.plans.length, 0);
  const reasonById = Object.fromEntries(result.unassigned.map((u) => [u.parcelId, u.reasonCode]));
  assert.equal(reasonById["FRT-HEAVY"], "oversized_or_overweight");
  assert.equal(reasonById["FRT-ERMITA"], "drivers_busy_active_trip");
});
