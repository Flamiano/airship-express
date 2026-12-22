import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const cjsRequire = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ftmRoot = path.resolve(__dirname, '..');

function transpileLoad(relPath, customMocks = {}) {
  const fullPath = path.resolve(ftmRoot, relPath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  const fn = vm.runInThisContext(`(function (exports, require, module) { ${outputText}\n})`, {
    filename: fullPath,
  });
  const localRequire = (specifier) => {
    if (Object.prototype.hasOwnProperty.call(customMocks, specifier)) {
      return customMocks[specifier];
    }
    if (specifier.startsWith('.')) {
      const resolved = path.resolve(path.dirname(fullPath), specifier);
      if (fs.existsSync(`${resolved}.ts`)) {
        return transpileLoad(path.relative(ftmRoot, `${resolved}.ts`), customMocks);
      }
      if (fs.existsSync(resolved)) {
        return transpileLoad(path.relative(ftmRoot, resolved), customMocks);
      }
    }
    return cjsRequire(specifier);
  };
  fn(mod.exports, localRequire, mod);
  return mod.exports;
}

const geo = transpileLoad('lib/metroManilaGeo.ts');
const branchLocations = transpileLoad('lib/branchLocations.ts');
const autoAssign = transpileLoad('lib/autoParcelAssignment.ts');
const fvmAnalytics = transpileLoad('lib/fvmAnalytics.ts');

test('normalizeMetroManilaCity accepts all 17 NCR LGUs + variants and rejects non-NCR cities', () => {
  assert.equal(geo.METRO_MANILA_CITIES.length, 17);
  for (const city of geo.METRO_MANILA_CITIES) {
    assert.equal(geo.normalizeMetroManilaCity(city), city, `Expected ${city} to normalize to itself`);
  }

  assert.equal(geo.normalizeMetroManilaCity('Pasay City'), 'Pasay');
  assert.equal(geo.normalizeMetroManilaCity('QC'), 'Quezon City');
  assert.equal(geo.normalizeMetroManilaCity('Las Pinas'), 'Las Piñas');
  assert.equal(geo.normalizeMetroManilaCity('Parañaque'), 'Parañaque');
  assert.equal(geo.normalizeMetroManilaCity('City of Manila'), 'Manila');
  assert.equal(geo.normalizeMetroManilaCity('San Juan, Metro Manila'), 'San Juan');
  assert.equal(geo.normalizeMetroManilaCity('Metro Manila', { allowRegionLabel: true }), 'Metro Manila');
  assert.equal(geo.normalizeMetroManilaCity('NCR', { allowRegionLabel: true }), 'Metro Manila');
  assert.equal(geo.normalizeMetroManilaCity('Metro Manila'), null);

  for (const outside of [
    'Cebu City',
    'Davao',
    'Meycauayan',
    'Bacoor',
    'Calamba',
    'Antipolo',
    'San Juan del Monte',
    'Dasmariñas',
    'San Juan, La Union',
  ]) {
    assert.equal(geo.normalizeMetroManilaCity(outside), null, `Expected ${outside} to be rejected`);
  }
});

test('hasNonMetroManilaLocationText and isMetroManilaLocation handle NCR look-alikes safely', () => {
  // Valid NCR places resembling provincial names
  assert.equal(geo.hasNonMetroManilaLocationText('Dasmariñas Village, Makati, Metro Manila'), false);
  assert.equal(geo.hasNonMetroManilaLocationText('123 Rizal Ave, Santa Cruz, Manila'), false);
  assert.equal(geo.isMetroManilaLocation({ address: 'Dasmariñas Village, Makati, Metro Manila' }).ok, true);
  assert.equal(geo.isMetroManilaLocation({ address: '123 Rizal Ave, Santa Cruz, Manila' }).ok, true);

  // Explicit non-NCR addresses and coords
  for (const addr of [
    'IT Park, Cebu City, Cebu',
    'JP Laurel Ave, Davao City',
    'Block 3 Lot 2, Meycauayan, Bulacan',
    'Molino Blvd, Bacoor, Cavite',
    'Real St, Calamba, Laguna',
    'Sumulong Hwy, Antipolo, Rizal',
    'Salitran, Dasmariñas, Cavite',
  ]) {
    assert.equal(geo.hasNonMetroManilaLocationText(addr), true, `Expected non-NCR text detected: ${addr}`);
    assert.equal(geo.isMetroManilaLocation({ address: addr }).ok, false, `Expected rejected: ${addr}`);
  }

  assert.equal(geo.isMetroManilaLocation({ lat: 10.3157, lng: 123.8854, address: 'Binondo, Manila' }).ok, false);
});

test('isWithinMetroManila covers all seed branches and barangay presets and rejects outside cities', () => {
  for (const branch of branchLocations.DEFAULT_SEED_BRANCHES) {
    assert.equal(
      geo.isWithinMetroManila(branch.latitude, branch.longitude),
      true,
      `Seed branch ${branch.branch_code} (${branch.latitude}, ${branch.longitude}) must be inside NCR`
    );
  }

  for (const preset of autoAssign.METRO_MANILA_BARANGAY_PRESETS) {
    assert.equal(
      geo.isWithinMetroManila(preset.lat, preset.lng),
      true,
      `Barangay preset ${preset.label} (${preset.lat}, ${preset.lng}) must be inside NCR`
    );
  }

  const outsideCoords = [
    ['Cebu City', 10.3157, 123.8854],
    ['Davao City', 7.1907, 125.4553],
    ['Malolos, Bulacan', 14.8433, 120.8114],
    ['Antipolo, Rizal', 14.5863, 121.1753],
    ['Bacoor, Cavite', 14.413, 120.9737],
  ];
  for (const [label, lat, lng] of outsideCoords) {
    assert.equal(geo.isWithinMetroManila(lat, lng), false, `${label} must be outside NCR`);
  }
});

test('normalizeBranchInput and normalizeBranchLocationInput enforce Metro Manila cities and coordinates', () => {
  const validBranch = branchLocations.normalizeBranchInput({
    branch_code: 'MKT-01',
    branch_name: 'Makati Hub',
    branch_address: 'Ayala Ave, Makati',
    city_municipality: 'Makati City',
    latitude: 14.5547,
    longitude: 121.0244,
  });
  assert.equal(validBranch.ok, true);
  assert.equal(validBranch.value.city_municipality, 'Makati');

  const outsideCity = branchLocations.normalizeBranchInput({
    branch_code: 'CEB-01',
    branch_name: 'Cebu Hub',
    branch_address: 'Osmena Blvd, Cebu City',
    city_municipality: 'Cebu City',
  });
  assert.equal(outsideCity.ok, false);
  assert.match(outsideCity.error, /Metro Manila/i);

  const outsideBranchCoords = branchLocations.normalizeBranchInput({
    branch_code: 'MNL-BAD',
    branch_name: 'Bad Coords',
    branch_address: 'Binondo, Manila',
    city_municipality: 'Manila',
    latitude: 10.3157,
    longitude: 123.8854,
  });
  assert.equal(outsideBranchCoords.ok, false);
  assert.match(outsideBranchCoords.error, /Metro Manila/i);

  const outsideLocCoords = branchLocations.normalizeBranchLocationInput({
    location_name: 'Warehouse Cebu',
    latitude: 10.3157,
    longitude: 123.8854,
  });
  assert.equal(outsideLocCoords.ok, false);
  assert.match(outsideLocCoords.error, /Metro Manila/i);
});

test('autoParcelAssignment rejects non-NCR designated zones and leaves non-NCR parcels unassigned', () => {
  const badCityZone = autoAssign.normalizeDriverDesignatedZones([
    { areaKey: 'cebu:lahug', barangay: 'Lahug', city: 'Cebu City', label: 'Lahug, Cebu City', lat: null, lng: null },
  ]);
  assert.equal(badCityZone.valid, false);
  assert.match(badCityZone.error, /Metro Manila/i);

  const badCoordZone = autoAssign.normalizeDriverDesignatedZones([
    { areaKey: 'manila:binondo', barangay: 'Binondo', city: 'Manila', label: 'Binondo, Manila', lat: 10.3157, lng: 123.8854 },
  ]);
  assert.equal(badCoordZone.valid, false);
  assert.match(badCoordZone.error, /Metro Manila/i);

  const validZone = autoAssign.normalizeDriverDesignatedZones([
    { areaKey: 'manila:ermita', barangay: 'Ermita', city: 'Manila', label: 'Ermita, Manila', lat: 14.5818, lng: 120.9834 },
  ]);
  assert.equal(validZone.valid, true);

  const result = autoAssign.planAutomaticParcelAssignments(
    [
      {
        id: 'P-CEBU',
        trackingNumber: 'TRK-CEBU',
        destinationAddress: 'IT Park, Lahug, Cebu City',
        city: 'Cebu City',
        lat: 10.3157,
        lng: 123.8854,
        weightKg: 1,
        priority: 'Normal',
        status: 'ready_for_delivery',
      },
      {
        id: 'P-MNL',
        trackingNumber: 'TRK-MNL',
        destinationAddress: '1000 Pedro Gil St, Ermita, Manila',
        city: 'Manila',
        lat: 14.5818,
        lng: 120.9834,
        weightKg: 1,
        priority: 'Normal',
        status: 'ready_for_delivery',
      },
    ],
    [
      {
        driverId: 'D-1',
        driverName: 'Rider One',
        isActive: true,
        designatedVehicle: {
          vehicleId: 'V-1',
          plateNumber: 'MC-101',
          vehicleType: 'Motorcycle',
          vehicleCategory: 'motorcycle',
          capacityKg: 30,
        },
        designatedZones: validZone.zones,
        currentDailyParcels: 0,
        currentAssignedWeightKg: 0,
        currentAssignedMinutes: 0,
        hasActiveTrip: false,
      },
    ],
    autoAssign.DEFAULT_AUTO_PARCEL_ASSIGNMENT_SETTINGS
  );

  const cebuDecision = result.unassigned.find((u) => u.parcelId === 'P-CEBU');
  assert.ok(cebuDecision, 'Non-NCR parcel must remain unassigned');
  assert.equal(cebuDecision.reasonCode, 'outside_metro_manila');
});

test('buildFvmAnalytics excludes non-Metro Manila parcels and formats NCR barangays cleanly', () => {
  const analytics = fvmAnalytics.buildFvmAnalytics({
    vehicles: [
      { id: 'V-MC1', plate_number: 'MC-101', vehicle_type: 'Motorcycle', capacity_kg: 30, status: 'Available' },
    ],
    trips: [],
    parcels: [
      {
        id: 'p-ncr',
        vehicle_id: 'V-MC1',
        driver_id: 'D-1',
        status: 'delivered',
        weight_kg: 2,
        city: 'Pasig',
        region: 'Metro Manila',
        destination_address: 'Capitol Commons, Ortigas Center, Pasig, Metro Manila',
        dest_lat: 14.5707,
        dest_lng: 121.0615,
        updated_at: '2026-12-20T04:00:00Z',
      },
      {
        id: 'p-cebu',
        vehicle_id: 'V-MC1',
        driver_id: 'D-1',
        status: 'delivered',
        weight_kg: 2,
        city: 'Cebu City',
        region: 'Central Visayas',
        destination_address: 'IT Park, Cebu City, Cebu',
        dest_lat: 10.3157,
        dest_lng: 123.8854,
        updated_at: '2026-12-20T04:00:00Z',
      },
    ],
    supplyItems: [],
    maintenance: [],
    designatedByVehicleId: new Map([['V-MC1', { driverId: 'D-1', driverName: 'Rider One' }]]),
    barangaysByDriverId: new Map([
      ['D-1', ['Ermita, Manila', 'Lahug, Cebu City']],
    ]),
    driverNameById: new Map([['D-1', 'Rider One']]),
    granularity: 'daily',
    nowMs: Date.parse('2026-12-20T12:00:00Z'),
  });

  assert.equal(analytics.summary.deliveredItems, 1);
  const labels = analytics.barangayCoverage.map((r) => r.barangay);
  assert.ok(labels.includes('Ortigas Center, Pasig'), `Expected Ortigas Center, Pasig in ${labels.join(', ')}`);
  assert.ok(labels.includes('Ermita, Manila'), `Expected Ermita, Manila in ${labels.join(', ')}`);
  assert.equal(labels.some((l) => /cebu/i.test(l)), false, 'Cebu must be excluded from barangayCoverage');
});

test('FTM API routes and server libs wire Metro Manila (NCR) checks and assigned_areas', () => {
  const checks = [
    ['api/route/route.ts', /isWithinMetroManila/],
    ['api/optimize/route.ts', /isWithinMetroManila/],
    ['api/parcels/route.ts', /isMetroManilaLocation/],
    ['api/route-locations/route.ts', /isMetroManilaLocation/],
    ['lib/server/ftmGeocode.ts', /METRO_MANILA_BOUNDS/],
    ['lib/server/ftmGeocode.ts', /isWithinMetroManila/],
    ['lib/server/ftmFreightIntegration.ts', /isMetroManilaLocation/],
    ['lib/server/ftmIncomingTransport.ts', /isMetroManilaLocation/],
    ['api/fvm/analytics/route.ts', /"assigned_areas"/],
    ['api/fvm/cargo-monitoring/route.ts', /"assigned_areas"/],
    ['api/vehicles/route.ts', /"assigned_areas"/],
  ];
  for (const [rel, pattern] of checks) {
    const src = fs.readFileSync(path.resolve(ftmRoot, rel), 'utf8');
    assert.match(src, pattern, `${rel} must match ${pattern}`);
  }
});
