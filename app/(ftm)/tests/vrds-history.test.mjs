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

function transpileLoad(relPath, customMocks = {}, cache = new Map()) {
  const fullPath = path.resolve(ftmRoot, relPath);
  if (cache.has(fullPath)) return cache.get(fullPath).exports;
  const source = fs.readFileSync(fullPath, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  cache.set(fullPath, mod);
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
        return transpileLoad(path.relative(ftmRoot, `${resolved}.ts`), customMocks, cache);
      }
      if (fs.existsSync(resolved)) {
        return transpileLoad(path.relative(ftmRoot, resolved), customMocks, cache);
      }
    }
    return cjsRequire(specifier);
  };
  fn(mod.exports, localRequire, mod);
  return mod.exports;
}

const vrdsHistory = transpileLoad('lib/vrdsHistory.ts');

test('buildVrdsHistory includes completed parcels during active trips, merges linked requests without duplicates, and handles both workflows', () => {
  const payload = vrdsHistory.buildVrdsHistory({
    trips: [
      // Active motorcycle trip with 1 completed parcel + 1 still active parcel
      {
        id: 'TRIP-ACTIVE',
        trip_code: 'TRP-ACT-01',
        status: 'In Transit',
        vehicle_id: 'V-MC1',
        driver_id: 'D-MC1',
        from_location: 'Binondo, Manila',
        to_location: 'Ermita, Manila',
        created_at: '2026-12-21T01:00:00Z',
      },
      // Closed truck bulk transport trip with inspection + cargo ack + linked supply request
      {
        id: 'TRIP-TRK-DONE',
        trip_code: 'TRP-TRK-01',
        status: 'Completed',
        vehicle_id: 'V-TRK1',
        driver_id: 'D-TRK1',
        from_location: 'Binondo Main Hub',
        to_location: 'Ortigas Center, Pasig',
        actual_departure: '2026-12-20T01:00:00Z',
        actual_arrival: '2026-12-20T03:00:00Z',
        completed_at: '2026-12-20T03:00:00Z',
        notes: '[VEHICLE_INSPECTION 2026-12-20T00:45:00Z] brakes=OK tires=OK lights=OK locks=OK fuel=OK cargo=VERIFIED note=Ready\n[CARGO_ACK 2026-12-20T03:00:00Z] recipient=Maria Santos condition=good qty=10 note=Intact',
      },
    ],
    tripStopsByTripId: new Map(),
    tripEventsByTripId: new Map([
      ['TRIP-TRK-DONE', [{ id: 'e1', status: 'Completed', remarks: 'All cargo delivered', created_at: '2026-12-20T03:00:00Z' }]],
    ]),
    proofByTripId: new Map([
      ['TRIP-TRK-DONE', { trip_id: 'TRIP-TRK-DONE', photo_url: 'https://example.com/pod.jpg', receiver_name: 'Maria Santos', delivered_at: '2026-12-20T03:00:00Z' }],
    ]),
    bookingsById: new Map(),
    routePlansById: new Map(),
    routePlansByTripId: new Map(),
    vehiclesById: new Map([
      ['V-MC1', { id: 'V-MC1', plate_number: 'MC-101', vehicle_type: 'Motorcycle' }],
      ['V-TRK1', { id: 'V-TRK1', plate_number: 'TRK-500', vehicle_type: 'Box Truck' }],
    ]),
    driversById: new Map([
      ['D-MC1', { fullName: 'Rider One', phone: '09170000001' }],
      ['D-TRK1', { fullName: 'Truck Driver Two', phone: '09170000002' }],
    ]),
    designatedByVehicleId: new Map([
      ['V-MC1', { driverId: 'D-MC1', driverName: 'Rider One' }],
    ]),
    barangaysByDriverId: new Map([
      ['D-MC1', ['Ermita, Manila', 'Malate, Manila']],
    ]),
    branches: [
      { id: 'B1', branch_code: 'MNL-HQ', branch_name: 'Binondo Main Hub', city_municipality: 'Manila' },
      { id: 'B2', branch_code: 'PSG-BR', branch_name: 'Pasig Branch', city_municipality: 'Pasig' },
    ],
    parcels: [
      // Completed parcel on an ACTIVE trip — MUST appear in history
      {
        id: 'P-DONE-ACTIVE',
        tracking_number: 'AXP-ACTIVE-001',
        trip_id: 'TRIP-ACTIVE',
        driver_id: 'D-MC1',
        vehicle_id: 'V-MC1',
        status: 'delivered',
        weight_kg: 1.5,
        city: 'Manila',
        region: 'Metro Manila',
        destination_address: '1000 Pedro Gil St, Ermita, Manila',
        dest_lat: 14.5818,
        dest_lng: 120.9834,
        recipient_name: 'Juan Dela Cruz',
        proof_of_delivery_url: 'https://example.com/parcel-pod.jpg',
        delivered_at: '2026-12-21T02:00:00Z',
      },
      // Non-Metro Manila parcel — MUST be excluded
      {
        id: 'P-CEBU',
        tracking_number: 'AXP-CEBU-001',
        status: 'delivered',
        city: 'Cebu City',
        region: 'Central Visayas',
        destination_address: 'IT Park, Cebu City, Cebu',
        dest_lat: 10.3157,
        dest_lng: 123.8854,
        delivered_at: '2026-12-21T02:00:00Z',
      },
    ],
    tripSupplyItems: [
      {
        id: 'SUP-RET-1',
        trip_id: 'TRIP-ACTIVE',
        sc_request_number: 'PR-2026-009',
        item_name: 'Thermal Label Roll',
        quantity: 4,
        unit: 'rolls',
        status: 'returned',
        remarks: 'Wrong item count',
        returned_at: '2026-12-21T02:30:00Z',
      },
    ],
    supplyEventsByTripId: new Map(),
    incomingRequests: [
      // Linked to closed trip TRIP-TRK-DONE — must NOT duplicate as separate request record
      {
        id: 'REQ-LINKED',
        request_reference: 'REQ-2026-100',
        request_type: 'company_supplies',
        trip_id: 'TRIP-TRK-DONE',
        status: 'completed',
        requesting_department: 'Operations',
        requester_name: 'Anna Cruz',
        requester_contact_number: '09180000001',
        request_priority: 'Normal',
        requested_delivery_date: '2026-12-20',
        purpose_of_transportation: 'Branch restock',
        pickup_location_name: 'Main Warehouse',
        pickup_complete_address: 'Binondo, Manila',
        pickup_contact_person: 'Warehouse Staff',
        pickup_contact_number: '09180000002',
        destination_branch: 'Pasig Branch',
        delivery_complete_address: 'Ortigas Center, Pasig, Metro Manila',
        recipient_name: 'Maria Santos',
        recipient_contact_number: '09180000003',
        total_items_packages: 10,
        items: [
          {
            id: 'RI-1',
            sc_item_id: 'SC-1',
            sc_source_type: 'purchase_request_item',
            sc_request_number: 'PR-100',
            item_name: 'Bond Paper A4',
            item_category: 'Office Supplies',
            quantity: 10,
            unit_of_measurement: 'reams',
            total_weight_kg: 20,
            dimensions_text: '',
            handling_requirements: [],
            ftm_item_status: 'delivered',
          },
        ],
        events: [],
        created_at: '2026-12-19T08:00:00Z',
        updated_at: '2026-12-20T03:00:00Z',
      },
      // Standalone cancelled request — MUST appear in cancelled_requests
      {
        id: 'REQ-CANCELLED',
        request_reference: 'REQ-2026-101',
        request_type: 'company_supplies',
        status: 'cancelled',
        rejection_reason: 'Duplicate request',
        requesting_department: 'HR',
        requester_name: 'Ben Reyes',
        requester_contact_number: '09180000009',
        request_priority: 'Low',
        requested_delivery_date: '2026-12-21',
        purpose_of_transportation: 'Office supplies',
        pickup_location_name: 'Main Warehouse',
        pickup_complete_address: 'Binondo, Manila',
        pickup_contact_person: 'Staff',
        pickup_contact_number: '09180000002',
        destination_branch: 'Binondo Main Hub',
        delivery_complete_address: 'Binondo, Manila',
        recipient_name: 'Ben Reyes',
        recipient_contact_number: '09180000009',
        total_items_packages: 2,
        items: [],
        events: [],
        created_at: '2026-12-21T01:00:00Z',
        updated_at: '2026-12-21T01:30:00Z',
      },
    ],
  });

  // No Cebu parcel, no duplicate REQ-LINKED
  assert.equal(payload.records.some((r) => r.reference === 'AXP-CEBU-001'), false);
  assert.equal(payload.records.filter((r) => r.id === 'request:REQ-LINKED').length, 0);

  // Completed parcel on active trip IS present
  const parcelRec = payload.records.find((r) => r.id === 'parcel:P-DONE-ACTIVE');
  assert.ok(parcelRec, 'Delivered parcel on active trip must appear in VRDS History');
  assert.equal(parcelRec.tripIsStillActive, true);
  assert.equal(parcelRec.workflowMode, 'motorcycle_last_mile');
  assert.deepEqual(parcelRec.designatedBarangays, ['Ermita, Manila', 'Malate, Manila']);
  assert.ok(parcelRec.tabs.includes('completed_deliveries'));

  // Truck trip has vehicle inspection + cargo ack + merged request info
  const truckRec = payload.records.find((r) => r.id === 'trip:TRIP-TRK-DONE');
  assert.ok(truckRec);
  assert.equal(truckRec.workflowMode, 'truck_bulk_transport');
  assert.equal(truckRec.requestReference, 'REQ-2026-100');
  assert.equal(truckRec.vehicleInspection?.brakesOk, true);
  assert.equal(truckRec.vehicleInspection?.cargoVerified, true);
  assert.equal(truckRec.cargoAcknowledgment?.recipientName, 'Maria Santos');
  assert.equal(truckRec.cargoAcknowledgment?.deliveredQuantity, 10);
  assert.equal(truckRec.quantities.deliveredSupplies, 10);
  assert.ok(truckRec.tabs.includes('completed_trips'));

  // Returned supply appears in returned_supplies
  const supRec = payload.records.find((r) => r.id === 'supply:SUP-RET-1');
  assert.ok(supRec);
  assert.ok(supRec.tabs.includes('returned_supplies'));

  // Cancelled request appears in cancelled_requests
  const cancelRec = payload.records.find((r) => r.id === 'request:REQ-CANCELLED');
  assert.ok(cancelRec);
  assert.equal(cancelRec.cancellationReason, 'Duplicate request');
  assert.ok(cancelRec.tabs.includes('cancelled_requests'));

  // Accurate KPI counts without double-counting
  assert.equal(payload.summary.completedTrips, 1);
  assert.equal(payload.summary.deliveredParcels, 1);
  assert.equal(payload.summary.deliveredSupplies, 10);
  assert.equal(payload.summary.returnedSupplies, 1);
  assert.equal(payload.summary.cancelledRequests, 1);

  // Zero forbidden financial/telemetry terms in payload
  const serialized = JSON.stringify(payload).toLowerCase();
  for (const forbidden of ['salary', 'base_pay', 'incentive', 'bonus', 'payout', 'payroll', 'commission', 'telemetry', 'iot sensor', 'live camera']) {
    assert.equal(serialized.includes(forbidden), false, `Forbidden term found: ${forbidden}`);
  }
});

test('VRDS History API route and UI use schema-tolerant select("*"), exclude payroll/telemetry terms, and wire all 7 tabs', () => {
  const apiSrc = fs.readFileSync(path.resolve(ftmRoot, 'api/vrds/history/route.ts'), 'utf8');
  const wsSrc = fs.readFileSync(path.resolve(ftmRoot, '(pages)/vrds/history/components/VrdsHistoryWorkspace.tsx'), 'utf8');
  const drawerSrc = fs.readFileSync(path.resolve(ftmRoot, '(pages)/vrds/history/components/HistoryDetailDrawer.tsx'), 'utf8');
  const pageSrc = fs.readFileSync(path.resolve(ftmRoot, '(pages)/vrds/history/page.tsx'), 'utf8');

  assert.match(pageSrc, /VrdsHistoryWorkspace/);
  assert.match(apiSrc, /\.from\("trips"\)\.select\("\*"\)/);
  assert.match(apiSrc, /\.from\("parcels"\)\.select\("\*"\)/);
  assert.match(apiSrc, /\.from\("trip_supply_items"\)\.select\("\*"\)/);
  assert.match(apiSrc, /"assigned_areas"/);

  for (const [label, src] of [['workspace', wsSrc], ['drawer', drawerSrc]]) {
    assert.doesNotMatch(src, /\/vrds\/bookings/, `${label} must not reference removed Bookings page`);
    assert.doesNotMatch(src, /\bsalary\b|\bpayroll\b|\bincentives?\b|\bbonuses?\b|\bcommissions?\b/i, `${label} must not contain financial/payroll labels`);
    assert.doesNotMatch(src, /IoT sensor|temperature sensor|humidity sensor|live camera feed/i, `${label} must not claim physical sensors or cameras`);
  }

  // All 7 tabs defined
  for (const tabLabel of [
    'All History',
    'Completed Deliveries',
    'Completed Trips',
    'Failed Deliveries',
    'Returned Parcels',
    'Cancelled Requests',
    'Returned Supplies',
  ]) {
    const libSrc = fs.readFileSync(path.resolve(ftmRoot, 'lib/vrdsHistory.ts'), 'utf8');
    assert.ok(libSrc.includes(tabLabel), `Missing tab label: ${tabLabel}`);
  }
});
