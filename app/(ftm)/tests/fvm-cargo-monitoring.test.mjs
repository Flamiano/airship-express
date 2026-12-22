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

const fvmCargo = transpileLoad('lib/fvmCargoMonitoring.ts');
const permissions = transpileLoad('lib/permissions.ts');

test('resolveVisualVehicleKind maps all 5 Airship Express vehicle representations accurately', () => {
  assert.equal(fvmCargo.resolveVisualVehicleKind('Motorcycle'), 'motorcycle');
  assert.equal(fvmCargo.resolveVisualVehicleKind('Honda Click 125'), 'motorcycle');
  assert.equal(fvmCargo.resolveVisualVehicleKind('Sedan', 'Toyota Vios'), 'car');
  assert.equal(fvmCargo.resolveVisualVehicleKind('Delivery Van', 'Hiace'), 'van');
  assert.equal(fvmCargo.resolveVisualVehicleKind('L300 FB Van'), 'l300');
  assert.equal(fvmCargo.resolveVisualVehicleKind('Closed Van Truck', 'Isuzu Elf'), 'truck');
  assert.equal(fvmCargo.resolveVisualVehicleKind('Box Truck'), 'truck');
});

test('buildVehicleCargoSnapshot tracks pending, loaded, delivered, returned, and fragile cargo without fabricating missing data', () => {
  const snapshot = fvmCargo.buildVehicleCargoSnapshot({
    capacityKg: 100,
    trip: {
      id: 'TRIP-101',
      status: 'in_transit',
      from_location: 'Binondo Hub',
      to_location: 'Ermita, Manila',
      progress: 40,
      pickup_confirmed_at: '2026-12-20T08:00:00Z',
    },
    stops: [
      { sequence: 1, name: 'Binondo Hub', stop_type: 'pickup', status: 'completed', parcel_ids: ['p1', 'p2', 'p3', 'p4'] },
      { sequence: 2, name: 'Stop A', stop_type: 'dropoff', status: 'completed', parcel_ids: ['p2'] },
      { sequence: 3, name: 'Stop B', stop_type: 'dropoff', status: 'return_in_progress', parcel_ids: ['p3'] },
      { sequence: 4, name: 'Stop C', stop_type: 'dropoff', status: 'upcoming', parcel_ids: ['p1', 'p4'] },
    ],
    parcels: [
      { id: 'p1', tracking_number: 'TRK-001', parcel_type: 'Fragile Glass', weight_kg: 12.5, length_cm: 30, width_cm: 20, height_cm: 15, status: 'in_transit', recipient_name: 'Maria Santos' },
      { id: 'p2', tracking_number: 'TRK-002', parcel_type: 'Standard Box', weight_kg: 7.5, status: 'delivered', recipient_name: 'Juan Cruz' },
      { id: 'p3', tracking_number: 'TRK-003', parcel_type: 'Electronics', weight_kg: 5, status: 'returning', recipient_name: 'Ana Reyes' },
      { id: 'p4', tracking_number: 'TRK-004', parcel_type: 'Documents', status: 'pending', recipient_name: 'Jose Lim' },
      { id: 'p5', tracking_number: 'TRK-005', parcel_type: 'Apparel', status: 'failed', recipient_name: 'Liza Tan' },
    ],
    supplyItems: [
      { id: 's1', item_name: 'Thermal Tape', quantity: 10, unit: 'rolls', weight_kg: null, status: 'loaded', receiving_department: 'Operations' },
    ],
    supplyEvents: [],
    supplyStorageAvailable: true,
  });

  assert.equal(snapshot.hasActiveCargo, true);
  assert.equal(snapshot.cargoType, 'mixed');
  assert.equal(snapshot.totalAssignedCount, 6);
  assert.equal(snapshot.loadedCount, 2); // p1 (in_transit) + s1 (loaded)
  assert.equal(snapshot.remainingInVehicleCount, 2);
  assert.equal(snapshot.deliveredCount, 1); // p2
  assert.equal(snapshot.returnedCount, 1); // p3
  assert.equal(snapshot.failedCount, 1); // p5
  assert.equal(snapshot.pendingCount, 1); // p4
  assert.equal(snapshot.fragileOrSpecialCount, 1); // p1
  assert.equal(snapshot.recordedWeightKg, 25); // 12.5 + 7.5 + 5
  assert.equal(snapshot.remainingWeightKg, 12.5); // p1 (s1 & p4 have null weight, NOT fabricated)
  assert.equal(snapshot.remainingCapacityKg, 87.5);
  assert.equal(snapshot.utilizationPct, 12.5);
  assert.equal(snapshot.items.find((i) => i.id === 'p1')?.dimensions, '30 × 20 × 15 cm');
  assert.equal(snapshot.items.find((i) => i.id === 'p4')?.dimensions, null);
  assert.equal(snapshot.items.find((i) => i.id === 's1')?.weightKg, null);
  assert.equal(snapshot.completedStops, 2);
  assert.equal(snapshot.totalStops, 4);
});

test('buildFvmFleetOverview aggregates fixed links, barangays, workflow modes, maintenance, and trip/parcel counts with zero payroll keys', () => {
  const result = fvmCargo.buildFvmFleetOverview({
    vehicles: [
      { id: 'V1', plate_number: 'MC-100', vehicle_type: 'Motorcycle', capacity_kg: 30, status: 'Available' },
      { id: 'V2', plate_number: 'TRK-200', vehicle_type: 'Box Truck', capacity_kg: 2000, status: 'Under Maintenance' },
    ],
    trips: [
      { id: 'T1', vehicle_id: 'V1', driver_id: 'D1', status: 'in_transit', to_location: 'Ermita' },
      { id: 'T2', vehicle_id: 'V1', driver_id: 'D1', status: 'completed', to_location: 'Binondo' },
      { id: 'T3', vehicle_id: 'V2', driver_id: 'D2', status: 'pending', to_location: 'Pasig' },
    ],
    maintenance: [
      { id: 'M1', vehicle_id: 'V2', maintenance_type: 'Brake Service', status: 'in_progress', scheduled_at: '2026-12-20T09:00:00Z' },
    ],
    designatedByVehicleId: new Map([['V1', { driverId: 'D1', driverName: 'Rider One', source: 'driver_assignments' }]]),
    barangaysByDriverId: new Map([['D1', ['Ermita', 'Malate']]]),
    driverPhoneById: new Map([['D1', '09171234567']]),
    driverNameById: new Map([['D1', 'Rider One'], ['D2', 'Trucker Two']]),
    canonicalDriverByVehicleId: new Map(),
    cargoByVehicleId: new Map(),
    relationshipsReady: true,
    nowMs: Date.parse('2026-12-20T12:00:00Z'),
  });

  assert.equal(result.summary.total, 2);
  assert.equal(result.summary.active, 1);
  assert.equal(result.summary.underMaintenance, 1);
  assert.equal(result.summary.motorcycleCount, 1);
  assert.equal(result.summary.bulkVehicleCount, 1);
  assert.equal(result.summary.permanentDesignatedCount, 1);

  const mc = result.vehicles.find((v) => v.id === 'V1');
  assert.ok(mc);
  assert.equal(mc.isPermanentDesignated, true);
  assert.deepEqual(mc.designatedBarangays, ['Ermita', 'Malate']);
  assert.equal(mc.completedTripsCount, 1);
  assert.equal(mc.activeTripsCount, 1);

  const trk = result.vehicles.find((v) => v.id === 'V2');
  assert.ok(trk);
  assert.equal(trk.maintenanceStatus, 'in_progress');
  assert.equal(trk.pendingTripsCount, 1);

  const serialized = JSON.stringify(result).toLowerCase();
  for (const forbidden of ['salary', 'base_pay', 'incentive', 'bonus', 'payout', 'payroll', 'commission']) {
    assert.equal(serialized.includes(forbidden), false, `Forbidden financial key detected: ${forbidden}`);
  }
});

test('/fvm/cargo is registered in navigation and permissions', () => {
  const nav = fs.readFileSync(path.resolve(ftmRoot, 'components/global/ftmNavConfig.ts'), 'utf8');
  assert.match(nav, /path:\s*"\/fvm\/cargo"/);

  assert.equal(permissions.canAccessPath('admin', '/fvm/cargo'), true);
  assert.equal(permissions.canAccessPath('fleet_manager', '/fvm/cargo'), true);
  assert.equal(permissions.canAccessPath('dispatcher', '/fvm/cargo'), true);
  assert.equal(permissions.canAccessPath('driver', '/fvm/cargo'), false);
  assert.equal(permissions.canAccessPath('finance', '/fvm/cargo'), false);
  assert.equal(permissions.canAccessPath('customer', '/fvm/cargo'), false);
});

test('FVM cargo monitoring UI enforces Recorded Cargo Load label and excludes telemetry/sensors/cameras and payroll terms', () => {
  const visualizer = fs.readFileSync(path.resolve(ftmRoot, '(pages)/fvm/cargo/components/VehicleCargoVisualizer.tsx'), 'utf8');
  const workspace = fs.readFileSync(path.resolve(ftmRoot, '(pages)/fvm/cargo/components/CargoMonitoringWorkspace.tsx'), 'utf8');
  const fvmOverview = fs.readFileSync(path.resolve(ftmRoot, '(pages)/fvm/FvmWorkspace.tsx'), 'utf8');
  const inventoryDetails = fs.readFileSync(path.resolve(ftmRoot, '(pages)/fvm/inventory/components/VehicleDetailsPanel.tsx'), 'utf8');
  const analytics = fs.readFileSync(path.resolve(ftmRoot, '(pages)/fvm/analytics/components/FvmAnalyticsDashboard.tsx'), 'utf8');
  const maintenance = fs.readFileSync(path.resolve(ftmRoot, '(pages)/fvm/maintenance/components/MaintenanceWorkspace.tsx'), 'utf8');
  const supplies = fs.readFileSync(path.resolve(ftmRoot, '(pages)/fvm/supplies/page.tsx'), 'utf8');

  assert.match(visualizer, /Recorded Cargo Load/);
  assert.match(visualizer, /Not a live camera/i);
  assert.match(visualizer, />Failed</);
  assert.match(visualizer, />Returned</);
  assert.match(workspace, /Recorded Cargo Load/);
  assert.match(workspace, /label: "Failed"/);
  assert.match(workspace, /label: "Returned"/);

  for (const [name, src] of [
    ['VehicleCargoVisualizer.tsx', visualizer],
    ['CargoMonitoringWorkspace.tsx', workspace],
  ]) {
    assert.doesNotMatch(
      src,
      /Cargo temperature|Cargo humidity|door status|engine status|IoT sensor/i,
      `${name} must not fabricate telemetry or IoT sensor UI`
    );
  }

  for (const [name, src] of [
    ['FvmWorkspace.tsx', fvmOverview],
    ['CargoMonitoringWorkspace.tsx', workspace],
    ['VehicleCargoVisualizer.tsx', visualizer],
    ['VehicleDetailsPanel.tsx', inventoryDetails],
    ['FvmAnalyticsDashboard.tsx', analytics],
    ['MaintenanceWorkspace.tsx', maintenance],
    ['supplies/page.tsx', supplies],
  ]) {
    assert.doesNotMatch(src, /\/vrds\/bookings|New Booking/, `${name} must not reference removed Bookings page`);
    assert.doesNotMatch(src, /\bsalary\b|\bpayroll\b|\bincentives?\b|\bbonuses?\b|\bcommissions?\b/i, `${name} must not contain financial/payroll terms`);
  }
});
