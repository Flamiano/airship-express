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
const motoPath = path.resolve(directory, "../lib/motorcycleOperations.ts");
const {
  DEFAULT_MOTORCYCLE_CONFIG,
  extractBarangayArea,
  checkMotorcycleParcelSafety,
  clusterParcelsByBarangay,
  splitClusterParcelsIntoBatches,
  planMotorcycleAreaAssignments,
  validateManualAreaAssignment,
  validateMotorcycleConfig,
  calculateMotorcycleDriverIncentive,
} = loadTypeScriptModule(motoPath);

test("extractBarangayArea parses explicit barangay tokens and NCR districts", () => {
  const explicit = extractBarangayArea("123 Main St, Brgy. Kapitolyo, Pasig City, Metro Manila");
  assert.equal(explicit.barangay, "Brgy. Kapitolyo");
  assert.equal(explicit.city, "Pasig");

  const district = extractBarangayArea("Ayala Triangle, Bel-Air, Makati", "Makati");
  assert.equal(district.barangay, "Bel-Air");
  assert.equal(district.city, "Makati");

  const fallback = extractBarangayArea("12 Unknown Road, Marikina", "Marikina");
  assert.equal(fallback.city, "Marikina");
});

test("checkMotorcycleParcelSafety excludes heavy and oversized parcels", () => {
  const safe = checkMotorcycleParcelSafety({ id: "p1", weight_kg: 4.5, dimensions_cm: "30x25x20" }, DEFAULT_MOTORCYCLE_CONFIG);
  assert.equal(safe.eligible, true);

  const overweight = checkMotorcycleParcelSafety({ id: "p2", weight_kg: 32 }, DEFAULT_MOTORCYCLE_CONFIG);
  assert.equal(overweight.eligible, false);
  assert.match(overweight.reasons[0], /exceeds motorcycle limit/);

  const oversized = checkMotorcycleParcelSafety({ id: "p3", weight_kg: 3, dimensions_cm: "60x40x30" }, DEFAULT_MOTORCYCLE_CONFIG);
  assert.equal(oversized.eligible, false);
  assert.match(oversized.reasons[0], /Dimension 60 cm/);
});

test("multi-batch splitting allows unlimited replenishment batches without arbitrary low parcel cap", () => {
  const parcels = Array.from({ length: 12 }, (_, i) => ({
    id: `p-${i + 1}`,
    destination_address: "Brgy. Kapitolyo, Pasig",
    city: "Pasig",
    dest_lat: 14.572 + i * 0.0005,
    dest_lng: 121.059 + i * 0.0005,
    weight_kg: 5,
  }));
  const batches = splitClusterParcelsIntoBatches(parcels, 25, DEFAULT_MOTORCYCLE_CONFIG, 30);
  // 12 * 5kg = 60kg -> 3 batches (25kg, 25kg, 10kg), ZERO parcels dropped
  assert.equal(batches.length, 3);
  assert.equal(batches.reduce((s, b) => s + b.parcelCount, 0), 12);
  assert.equal(batches[0].requiresHubReplenishment, false);
  assert.equal(batches[1].requiresHubReplenishment, true);
  assert.equal(batches[2].requiresHubReplenishment, true);
});

test("planMotorcycleAreaAssignments pairs at most 2 nearby barangays per rider and never pairs distant cities", () => {
  const parcels = [
    { id: "m1", destination_address: "Bel-Air, Makati", city: "Makati", dest_lat: 14.558, dest_lng: 121.028, weight_kg: 2 },
    { id: "m2", destination_address: "Salcedo Village, Makati", city: "Makati", dest_lat: 14.560, dest_lng: 121.024, weight_kg: 2 },
    { id: "n1", destination_address: "Novaliches, Quezon City", city: "Quezon City", dest_lat: 14.728, dest_lng: 121.042, weight_kg: 2 },
    { id: "s1", destination_address: "Alabang, Muntinlupa", city: "Muntinlupa", dest_lat: 14.421, dest_lng: 121.041, weight_kg: 2 },
  ];
  const { clusters, oversizedParcels } = clusterParcelsByBarangay(parcels, DEFAULT_MOTORCYCLE_CONFIG);
  assert.equal(oversizedParcels.length, 0);
  assert.equal(clusters.length, 4);

  const drivers = [
    { id: "d1", fullName: "Rider 1", vehicleId: "M1", vehiclePlate: "MC-001", capacityKg: 25 },
    { id: "d2", fullName: "Rider 2", vehicleId: "M2", vehiclePlate: "MC-002", capacityKg: 25 },
    { id: "d3", fullName: "Rider 3", vehicleId: "M3", vehiclePlate: "MC-003", capacityKg: 25 },
  ];
  const { assignments } = planMotorcycleAreaAssignments({ clusters, drivers, config: DEFAULT_MOTORCYCLE_CONFIG });
  assert.equal(assignments.length, 3);
  for (const a of assignments) {
    assert.ok(a.assignedAreas.length <= 2, "Never assign more than 2 areas per driver");
  }
  const pairedMakati = assignments.find((a) => a.assignedAreas.length === 2);
  assert.ok(pairedMakati, "Nearby Bel-Air and Salcedo should pair together");
  assert.deepEqual(
    pairedMakati.assignedAreas.map((x) => x.city),
    ["Makati", "Makati"]
  );
});

test("validateManualAreaAssignment rejects 3 areas and distant pairs", () => {
  const { clusters } = clusterParcelsByBarangay(
    [
      { id: "a", destination_address: "Bel-Air, Makati", city: "Makati", dest_lat: 14.558, dest_lng: 121.028, weight_kg: 2 },
      { id: "b", destination_address: "Salcedo, Makati", city: "Makati", dest_lat: 14.560, dest_lng: 121.024, weight_kg: 2 },
      { id: "c", destination_address: "Alabang, Muntinlupa", city: "Muntinlupa", dest_lat: 14.421, dest_lng: 121.041, weight_kg: 2 },
    ],
    DEFAULT_MOTORCYCLE_CONFIG
  );

  const tooMany = validateManualAreaAssignment({
    selectedClusters: clusters,
    driverCapacityKg: 25,
    config: DEFAULT_MOTORCYCLE_CONFIG,
  });
  assert.equal(tooMany.valid, false);
  assert.match(tooMany.error, /at most 2/i);

  const belAir = clusters.find((x) => x.barangay === "Bel-Air");
  const alabang = clusters.find((x) => x.barangay === "Alabang");
  const tooFar = validateManualAreaAssignment({
    selectedClusters: [belAir, alabang],
    driverCapacityKg: 25,
    config: DEFAULT_MOTORCYCLE_CONFIG,
  });
  assert.equal(tooFar.valid, false);
  assert.match(tooFar.error, /km apart/i);
});

test("calculateMotorcycleDriverIncentive counts only verified POD deliveries and excludes cancelled/failed/returned/unverified", () => {
  const trips = [
    { id: "t-ok", status: "Completed", distance_km: 12, eta_at: "2026-12-19T05:00:00Z", completed_at: "2026-12-19T04:50:00Z" },
    { id: "t-nopod", status: "Completed", distance_km: 5 },
    { id: "t-cancel", status: "Cancelled", distance_km: 0 },
  ];
  const proofs = [
    { trip_id: "t-ok", delivery_photo_url: "https://example.com/pod.jpg", delivered_at: "2026-12-19T04:50:00Z" },
  ];
  const parcels = [
    // 22 verified completed -> High Performer tier (21-40 @ ₱16 + ₱150 bonus)
    ...Array.from({ length: 22 }, (_, i) => ({ id: `ok-${i}`, trip_id: "t-ok", status: "delivered" })),
    { id: "nopod-1", trip_id: "t-nopod", status: "delivered" },
    { id: "canc-1", trip_id: "t-cancel", status: "cancelled" },
    { id: "ret-1", trip_id: "t-ok", status: "returned" },
    { id: "fail-1", trip_id: "t-ok", status: "failed" },
    { id: "rem-1", trip_id: "t-active", status: "in_transit" },
  ];

  const result = calculateMotorcycleDriverIncentive({
    trips,
    parcels,
    proofsOfDelivery: proofs,
    config: DEFAULT_MOTORCYCLE_CONFIG,
  });

  assert.equal(result.verifiedCompletedParcels, 22);
  assert.equal(result.remainingParcels, 1);
  assert.deepEqual(result.excludedParcels, {
    cancelled: 1,
    failed: 1,
    returned: 1,
    unverified: 1,
    total: 4,
  });
  assert.equal(result.activeTier.label, "High Performer");
  assert.equal(result.perParcelIncentiveAmount, 22 * 16); // 352
  assert.equal(result.tierBonusAmount, 150);
  // 100% on-time >= 90% -> +10% of (352 + 150) = 50.20
  assert.equal(result.onTimeBonusAmount, 50.2);
  assert.equal(result.totalAdditionalIncentives, 552.2);
  assert.equal(result.totalEstimatedPayout, 650 + 552.2);
  assert.equal(result.nextTier.label, "Elite Rider");
  assert.equal(result.nextTier.parcelsNeeded, 19);
});

test("validateMotorcycleConfig rejects overlapping tiers and >2 areas/day", () => {
  const badAreas = validateMotorcycleConfig({ ...DEFAULT_MOTORCYCLE_CONFIG, maxAreasPerDriverPerDay: 3 });
  assert.equal(badAreas.valid, false);

  const overlapping = validateMotorcycleConfig({
    ...DEFAULT_MOTORCYCLE_CONFIG,
    incentiveTiers: [
      { id: "a", label: "A", minParcels: 1, maxParcels: 20, ratePerParcel: 10, tierBonus: 0 },
      { id: "b", label: "B", minParcels: 15, maxParcels: 30, ratePerParcel: 15, tierBonus: 50 },
    ],
  });
  assert.equal(overlapping.valid, false);
  assert.match(overlapping.error, /overlap/i);
});
