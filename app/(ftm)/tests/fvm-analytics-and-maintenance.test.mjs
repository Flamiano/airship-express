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

const fvmAnalytics = transpileLoad('lib/fvmAnalytics.ts');

test('buildFvmAnalytics separates Motorcycle Last-Mile vs Truck Bulk Transport and tracks barangay coverage with zero financial keys', () => {
  const nowMs = Date.parse('2026-12-20T12:00:00Z');
  const baseInput = {
    vehicles: [
      { id: 'V-MC1', plate_number: 'MC-101', vehicle_type: 'Motorcycle', capacity_kg: 30, status: 'Available' },
      { id: 'V-TRK1', plate_number: 'TRK-201', vehicle_type: 'Box Truck', capacity_kg: 2000, status: 'On Trip' },
    ],
    trips: [
      {
        id: 'T-1',
        vehicle_id: 'V-MC1',
        driver_id: 'D-1',
        status: 'completed',
        actual_departure: '2026-12-20T01:00:00Z',
        actual_arrival: '2026-12-20T04:00:00Z',
        completed_at: '2026-12-20T04:00:00Z',
      },
      {
        id: 'T-2',
        vehicle_id: 'V-TRK1',
        driver_id: 'D-2',
        status: 'in_transit',
        load_kg: 800,
        actual_departure: '2026-12-20T05:00:00Z',
      },
    ],
    parcels: [
      { id: 'p1', vehicle_id: 'V-MC1', driver_id: 'D-1', trip_id: 'T-1', status: 'delivered', weight_kg: 4, destination_address: 'Brgy. Ermita, Manila', updated_at: '2026-12-20T04:00:00Z' },
      { id: 'p2', vehicle_id: 'V-MC1', driver_id: 'D-1', trip_id: 'T-1', status: 'failed', weight_kg: 3, destination_address: 'Brgy. Ermita, Manila', updated_at: '2026-12-20T04:00:00Z' },
      { id: 'p3', vehicle_id: 'V-MC1', driver_id: 'D-1', trip_id: 'T-1', status: 'returned', weight_kg: 2, destination_address: 'Brgy. Malate, Manila', updated_at: '2026-12-20T04:00:00Z' },
    ],
    supplyItems: [
      { id: 's1', trip_id: 'T-2', status: 'delivered', weight_kg: 500, updated_at: '2026-12-20T08:00:00Z' },
      { id: 's2', trip_id: 'T-2', status: 'loaded', weight_kg: 300, updated_at: '2026-12-20T08:00:00Z' },
    ],
    maintenance: [
      { id: 'm1', vehicle_id: 'V-TRK1', status: 'completed', performed_at: '2026-12-19T08:00:00Z', duration_minutes: 120 },
    ],
    designatedByVehicleId: new Map([['V-MC1', { driverId: 'D-1', driverName: 'Rider One' }]]),
    barangaysByDriverId: new Map([['D-1', ['Brgy. Ermita', 'Brgy. Malate']]]),
    driverNameById: new Map([['D-1', 'Rider One'], ['D-2', 'Driver Two']]),
    nowMs,
  };

  const daily = fvmAnalytics.buildFvmAnalytics({ ...baseInput, granularity: 'daily' });
  const weekly = fvmAnalytics.buildFvmAnalytics({ ...baseInput, granularity: 'weekly' });
  const monthly = fvmAnalytics.buildFvmAnalytics({ ...baseInput, granularity: 'monthly' });

  assert.equal(daily.trends.length, 14);
  assert.equal(weekly.trends.length, 8);
  assert.equal(monthly.trends.length, 6);

  assert.equal(daily.workflows.motorcycleLastMile.vehicleCount, 1);
  assert.equal(daily.workflows.motorcycleLastMile.fixedDriverLinksCount, 1);
  assert.equal(daily.workflows.motorcycleLastMile.deliveredCount, 1);
  assert.equal(daily.workflows.motorcycleLastMile.failedCount, 1);
  assert.equal(daily.workflows.motorcycleLastMile.returnedCount, 1);
  assert.equal(daily.workflows.motorcycleLastMile.deliverySuccessRatePct, 33.3);
  assert.equal(daily.workflows.motorcycleLastMile.autoAssignedParcels, 3);

  assert.equal(daily.workflows.truckBulkTransport.vehicleCount, 1);
  assert.equal(daily.workflows.truckBulkTransport.deliveredSuppliesCount, 1);
  assert.equal(daily.workflows.truckBulkTransport.deliverySuccessRatePct, 100);
  assert.equal(daily.summary.completedTrips, 1);
  assert.equal(daily.summary.activeTrips, 1);
  assert.equal(daily.summary.coveredBarangaysCount, 2);
  assert.equal(daily.summary.downtimeHours, 2);

  const serialized = JSON.stringify(daily).toLowerCase();
  for (const forbidden of ['salary', 'base_pay', 'incentive', 'bonus', 'payout', 'payroll', 'commission']) {
    assert.equal(serialized.includes(forbidden), false, `Forbidden financial key detected: ${forbidden}`);
  }
});

test('api/maintenance/route.ts restores availability on passing completion, blocks on attention items, and blocks starting during active trip', async () => {
  function createMockSupabase(initial) {
    const db = {
      vehicles: structuredClone(initial.vehicles),
      maintenance_history: structuredClone(initial.maintenance_history),
      trips: structuredClone(initial.trips),
      maintenance_automation_audit: [],
    };
    function makeBuilder(table) {
      let filters = [];
      let action = 'select';
      let payload = null;
      let singleMode = null;
      const run = () => {
        const rows = db[table] || [];
        const matches = (row) => filters.every((fn) => fn(row));
        if (action === 'select') {
          const out = rows.filter(matches);
          return { data: singleMode === 'maybe' ? (out[0] ?? null) : singleMode === 'single' ? (out[0] ?? null) : out, error: null };
        }
        if (action === 'update') {
          const updated = [];
          for (const row of rows) {
            if (matches(row)) {
              Object.assign(row, payload);
              updated.push({ ...row });
            }
          }
          return { data: singleMode ? (updated[0] ?? null) : updated, error: null };
        }
        if (action === 'insert') {
          const arr = Array.isArray(payload) ? payload : [payload];
          const inserted = arr.map((r, i) => ({ id: r.id || `${table}-${rows.length + i + 1}`, ...r }));
          rows.push(...inserted);
          return { data: singleMode ? inserted[0] : inserted, error: null };
        }
        return { data: [], error: null };
      };
      const b = {
        select() { return b; },
        update(p) { action = 'update'; payload = p; return b; },
        insert(p) { action = 'insert'; payload = p; return b; },
        eq(col, val) { filters.push((r) => String(r[col]) === String(val)); return b; },
        neq(col, val) { filters.push((r) => String(r[col]) !== String(val)); return b; },
        in(col, vals) { const set = new Set(vals.map(String)); filters.push((r) => set.has(String(r[col]))); return b; },
        is(col, val) { filters.push((r) => (r[col] ?? null) === val); return b; },
        order() { return b; },
        limit() { return b; },
        maybeSingle() { singleMode = 'maybe'; return Promise.resolve(run()); },
        single() { singleMode = 'single'; return Promise.resolve(run()); },
        then(resolve, reject) { return Promise.resolve(run()).then(resolve, reject); },
      };
      return b;
    }
    return {
      db,
      client: { from: (t) => makeBuilder(t) },
    };
  }

  const mock = createMockSupabase({
    vehicles: [
      { id: 'V1', courier_id: 'C1', status: 'Under Maintenance', availability: 'under maintenance', mileage: 1000 },
      { id: 'V2', courier_id: 'C1', status: 'Available', availability: 'available', mileage: 2000 },
    ],
    maintenance_history: [
      { id: 'M1', vehicle_id: 'V1', maintenance_type: 'Oil Change', status: 'in_progress', scheduled_at: '2026-12-20T08:00:00Z' },
      { id: 'M2', vehicle_id: 'V2', maintenance_type: 'Brake Check', status: 'scheduled', scheduled_at: '2026-12-20T09:00:00Z' },
    ],
    trips: [
      { id: 'T2', vehicle_id: 'V2', status: 'In Transit' },
    ],
  });

  const route = transpileLoad('api/maintenance/route.ts', {
    '../../lib/server/ftmRequestAuth': {
      authenticateFtmRequest: async () => ({
        context: { user: { id: 'admin-1', role: 'admin' }, serviceClient: mock.client },
      }),
    },
    '../../lib/server/ftmCourier': {
      getAirshipCouriers: async () => [{ id: 'C1', name: 'Airship Express' }],
      belongsToAirshipCourier: () => true,
    },
    '../../lib/server/ftmBudgetExpenses': {
      applyFtmBudgetExpense: async () => {},
      resolveFtmBudgetCategory: () => null,
    },
  });

  // 1. Cannot start maintenance while vehicle has active trip
  const blockedRes = await route.PATCH(new Request('https://ftm.localhost/api/maintenance', {
    method: 'PATCH',
    body: JSON.stringify({
      id: 'M2',
      vehicle_id: 'V2',
      maintenance_type: 'Brake Check',
      scheduled_at: '2026-12-20T09:00:00Z',
      status: 'in_progress',
    }),
  }));
  assert.equal(blockedRes.status, 409);

  // 2. Completing with attention inspection keeps vehicle Under Maintenance
  const attnRes = await route.PATCH(new Request('https://ftm.localhost/api/maintenance', {
    method: 'PATCH',
    body: JSON.stringify({
      id: 'M1',
      vehicle_id: 'V1',
      maintenance_type: 'Oil Change',
      scheduled_at: '2026-12-20T08:00:00Z',
      status: 'completed',
      work_performed: 'Changed oil',
      inspection_results: [{ item: 'Brakes', result: 'attention' }],
    }),
  }));
  const attnBody = await attnRes.json();
  assert.equal(attnRes.status, 200);
  assert.equal(attnBody.vehicle_availability_restored, false);
  assert.equal(mock.db.vehicles[0].status, 'Under Maintenance');

  // 3. Completing with passing inspection automatically restores vehicle to Available
  mock.db.maintenance_history[0].status = 'in_progress';
  const passRes = await route.PATCH(new Request('https://ftm.localhost/api/maintenance', {
    method: 'PATCH',
    body: JSON.stringify({
      id: 'M1',
      vehicle_id: 'V1',
      maintenance_type: 'Oil Change',
      scheduled_at: '2026-12-20T08:00:00Z',
      status: 'completed',
      work_performed: 'Changed oil and replaced brake pads',
      odometer_reading: 1250,
      inspection_results: [{ item: 'Brakes', result: 'pass' }],
    }),
  }));
  const passBody = await passRes.json();
  assert.equal(passRes.status, 200);
  assert.equal(passBody.vehicle_availability_restored, true);
  assert.equal(mock.db.vehicles[0].status, 'Available');
  assert.equal(mock.db.vehicles[0].mileage, 1250);
});

test('Updated FVM pages contain no fabricated sensor/telemetry wording, no /vrds/bookings, and no payroll terms', () => {
  const files = [
    '(pages)/fvm/analytics/components/FvmAnalyticsDashboard.tsx',
    '(pages)/fvm/inventory/components/VehicleInventoryPage.tsx',
    '(pages)/fvm/inventory/components/VehicleInventoryTable.tsx',
    '(pages)/fvm/inventory/components/VehicleDetailsPanel.tsx',
    '(pages)/fvm/maintenance/components/MaintenanceWorkspace.tsx',
    '(pages)/fvm/maintenance/components/MaintenanceRecordTable.tsx',
    '(pages)/fvm/maintenance/components/MaintenanceRecordDetails.tsx',
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.resolve(ftmRoot, rel), 'utf8');
    assert.doesNotMatch(src, /\/vrds\/bookings|New Booking/, `${rel} must not reference removed Bookings page`);
    assert.doesNotMatch(src, /\bsalary\b|\bpayroll\b|\bincentives?\b|\bbonuses?\b|\bcommissions?\b/i, `${rel} must not contain financial/payroll labels`);
    assert.doesNotMatch(src, /Cargo temperature|Cargo humidity|IoT sensor|live camera feed/i, `${rel} must not claim physical sensors or cameras`);
  }
});

test('FVM API routes use schema-tolerant select("*") queries for trips, maintenance_history, parcels, and trip_supply_items', () => {
  const analyticsSrc = fs.readFileSync(path.resolve(ftmRoot, 'api/fvm/analytics/route.ts'), 'utf8');
  const cargoSrc = fs.readFileSync(path.resolve(ftmRoot, 'api/fvm/cargo-monitoring/route.ts'), 'utf8');
  const vehiclesSrc = fs.readFileSync(path.resolve(ftmRoot, 'api/vehicles/route.ts'), 'utf8');

  assert.match(analyticsSrc, /\.from\("trips"\)\s*\.select\("\*"\)/);
  assert.match(analyticsSrc, /\.from\("maintenance_history"\)\s*\.select\("\*"\)/);
  assert.match(analyticsSrc, /\.from\("parcels"\)\s*\.select\("\*"\)/);
  assert.match(analyticsSrc, /\.from\("trip_supply_items"\)\s*\.select\("\*"\)/);
  assert.doesNotMatch(analyticsSrc, /\.select\([^)]*\bload_kg\b[^)]*\)/);
  assert.doesNotMatch(analyticsSrc, /\.select\([^)]*\bcompleted_at\b[^)]*\)/);

  assert.match(cargoSrc, /\.from\("maintenance_history"\)\s*\.select\("\*"\)/);
  assert.doesNotMatch(cargoSrc, /\.select\([^)]*\bcompleted_at\b[^)]*\)/);

  assert.match(vehiclesSrc, /\.from\("maintenance_history"\)\.select\("\*"\)/);
  assert.match(vehiclesSrc, /\.from\("trip_supply_items"\)\s*\.select\("\*"\)/);
});
