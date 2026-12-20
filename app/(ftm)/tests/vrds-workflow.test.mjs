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

test('Booking page and UI navigation references are removed across FTM', () => {
  assert.equal(fs.existsSync(path.resolve(ftmRoot, '(pages)/vrds/bookings/page.tsx')), false);
  const uiFiles = [
    'components/global/ftmNavConfig.ts',
    'components/global/GlobalNavbar.tsx',
    'lib/permissions.ts',
    '(pages)/vrds/_chrome.tsx',
    '(pages)/ftm-dashboard/page.tsx',
    '(pages)/fvm/FvmWorkspace.tsx',
    '(pages)/fvm/inventory/components/VehicleDetailsPanel.tsx',
    '(pages)/account/profile/page.tsx',
    '(pages)/alerts/page.tsx',
    '(pages)/alerts/MonitoringPages.tsx',
    'lib/server/ftmAlerts.ts',
    'lib/server/backend/services/alertService.mjs',
  ];
  for (const rel of uiFiles) {
    const src = fs.readFileSync(path.resolve(ftmRoot, rel), 'utf8');
    assert.doesNotMatch(src, /\/vrds\/bookings/, `${rel} should not reference /vrds/bookings`);
    assert.doesNotMatch(src, /New Booking/, `${rel} should not contain New Booking`);
  }
});

test('End-to-end VRDS pages connect Supply Operations -> Route Planning -> Assignment -> Active Trips', () => {
  const supplyOps = fs.readFileSync(path.resolve(ftmRoot, '(pages)/supply-operations/SupplyOperationsWorkspace.tsx'), 'utf8');
  assert.match(supplyOps, /\/api\/transportation-requests\?includeResources=true/);
  assert.match(supplyOps, /\/vrds\/route-planning\?requests=/);
  assert.match(supplyOps, /IncomingDeliveryRequests|Incoming Delivery Requests/);
  assert.match(supplyOps, /IncomingRequestDetailModal/);

  const routePlanning = fs.readFileSync(path.resolve(ftmRoot, '(pages)/vrds/route-planning/RoutePlanningWorkspace.tsx'), 'utf8');
  assert.match(routePlanning, /linked_transport_request_ids/);
  assert.match(routePlanning, /\/api\/transportation-requests/);
  assert.match(routePlanning, /\/vrds\/missions\?tab=assignment&routePlanId=/);

  const missions = fs.readFileSync(path.resolve(ftmRoot, '(pages)/vrds/missions/page.tsx'), 'utf8');
  assert.match(missions, /DispatchAssignmentPanel/);
  assert.match(missions, /Driver &amp; Vehicle Assignment/);
  assert.match(missions, /isActiveMapTrip/);

  const assignmentPanel = fs.readFileSync(path.resolve(ftmRoot, '(pages)/vrds/missions/DispatchAssignmentPanel.tsx'), 'utf8');
  assert.match(assignmentPanel, /\/api\/bookings\/saved-routes/);
  assert.match(assignmentPanel, /\/api\/bookings\/\$\{encodeURIComponent\(dispatchBookingId\)\}\/assignment/);
});

test('linkTransportationRequestsToRoutePlan and syncTransportationRequestsOnAssignment synchronize statuses without duplication', async () => {
  const baseEnvelope = {
    id: 'TR-20261218-ABC123',
    request_reference: 'TR-20261218-ABC123',
    source_system: 'DEPARTMENT_PORTAL',
    request_type: 'company_supplies',
    requesting_department: 'Human Resources',
    requester_name: 'Ana Cruz',
    requester_contact_number: '09170000001',
    requester_email: 'ana@airship.test',
    request_date: '2026-12-18T00:00:00Z',
    request_priority: 'High',
    requested_delivery_date: '2026-12-19',
    preferred_delivery_time: 'Morning',
    purpose_of_transportation: 'Supply Delivery',
    pickup_location_name: 'Airship Supply Chain Warehouse',
    pickup_complete_address: 'Binondo, Manila',
    pickup_contact_person: 'Warehouse Lead',
    pickup_contact_number: '09170000002',
    pickup_instructions: '',
    destination_branch: 'HR Makati Office',
    delivery_complete_address: 'Makati City',
    recipient_name: 'Ana Cruz',
    recipient_contact_number: '09170000001',
    delivery_instructions: '',
    items: [
      {
        id: 'item-local-1',
        sc_item_id: 'sc-orig-item-999',
        sc_source_type: 'purchase_request_item',
        sc_purchase_request_id: 'sc-pr-100',
        sc_request_number: 'PR-2026-100',
        sc_item_code: 'SKU-100',
        item_name: 'Bond Paper A4',
        item_category: 'Office Supplies',
        item_description: '80gsm',
        quantity: 10,
        unit_of_measurement: 'reams',
        total_weight_kg: 25,
        length_cm: null,
        width_cm: null,
        height_cm: null,
        dimensions_text: '',
        handling_requirements: [],
        ftm_item_status: 'pending',
        picked_up_at: null,
        picked_up_by: null,
        delivered_at: null,
        delivered_by: null,
        sc_sync_status: 'not_synced',
        sc_reported_status: null,
        sc_last_synced_at: null,
        sc_last_sync_error: null,
      },
    ],
    preferred_vehicle_type: 'Delivery Van',
    estimated_total_weight_kg: 25,
    total_items_packages: 1,
    special_vehicle_requirements: '',
    loading_assistance_required: false,
    unloading_assistance_required: false,
    attachments: [],
    requester_confirmed: true,
    requester_confirmed_at: '2026-12-18T00:00:00Z',
    additional_remarks: '',
    status: 'approved',
    reviewed_by: 'fm-1',
    reviewed_by_name: 'Fleet Manager',
    reviewed_at: '2026-12-18T01:00:00Z',
    review_remarks: 'Approved',
    rejection_reason: null,
    assigned_vehicle_id: null,
    assigned_vehicle_plate: null,
    assigned_driver_id: null,
    assigned_driver_name: null,
    route_plan_id: null,
    booking_id: null,
    trip_id: null,
    scheduled_pickup_at: null,
    scheduled_delivery_at: null,
    trip_status: null,
    delivery_proof_url: null,
    delivery_proof_notes: null,
    completion_remarks: null,
    completed_at: null,
    sync_logs: [],
    events: [],
    created_at: '2026-12-18T00:00:00Z',
    updated_at: '2026-12-18T01:00:00Z',
  };

  const bookingRow = {
    id: baseEnvelope.id,
    booking_type: 'Department Delivery Request',
    route_plan_id: null,
    status: 'Approved',
    special_instructions: JSON.stringify({ __ftm_sc_transport_v1: true, data: baseEnvelope }),
    created_at: '2026-12-18T00:00:00Z',
    updated_at: '2026-12-18T01:00:00Z',
  };

  const routePlanRow = {
    id: 'rp-test-1',
    name: 'HR Makati Supply Run',
    scheduled_at: '2026-12-19T08:00:00Z',
    expected_arrival: '2026-12-19T12:00:00Z',
    route_details: { linked_transport_request_ids: ['TR-20261218-ABC123'] },
  };

  const insertedSupplyItems = [];
  const existingSupplyItems = [];

  const mockSupabase = {
    from(table) {
      const ctx = { table, filters: {}, updatePayload: null };
      const chain = {
        select() { return chain; },
        eq(col, val) { ctx.filters[col] = val; return chain; },
        in(col, val) { ctx.filters[col] = val; return chain; },
        order() { return chain; },
        range() {
          if (ctx.table === 'bookings') {
            return Promise.resolve({ data: [bookingRow], error: null });
          }
          return Promise.resolve({ data: [], error: null });
        },
        maybeSingle() {
          if (ctx.table === 'route_plans' && ctx.filters.id === routePlanRow.id) {
            return Promise.resolve({ data: routePlanRow, error: null });
          }
          if (ctx.table === 'bookings' && ctx.filters.id === bookingRow.id) {
            return Promise.resolve({ data: bookingRow, error: null });
          }
          return Promise.resolve({ data: null, error: null });
        },
        single() {
          if (ctx.table === 'bookings' && ctx.updatePayload && ctx.filters.id === bookingRow.id) {
            Object.assign(bookingRow, ctx.updatePayload);
            return Promise.resolve({ data: bookingRow, error: null });
          }
          return Promise.resolve({ data: null, error: { message: 'not found' } });
        },
        update(payload) {
          ctx.updatePayload = payload;
          return chain;
        },
        insert(rows) {
          if (ctx.table === 'trip_supply_items') {
            for (const row of Array.isArray(rows) ? rows : [rows]) {
              insertedSupplyItems.push(row);
              existingSupplyItems.push({ item_name: row.item_name, delivery_location: row.delivery_location });
            }
          }
          return Promise.resolve({ data: rows, error: null });
        },
        then(resolve) {
          if (ctx.table === 'trip_supply_items') {
            return Promise.resolve({ data: existingSupplyItems, error: null }).then(resolve);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve);
        },
      };
      return chain;
    },
  };

  const svc = transpileLoad('lib/server/ftmIncomingTransport.ts', {
    'server-only': {},
    './ftmSupabase': { createFtmSupplyChainClient: () => { throw new Error('SC unused'); } },
    './ftmCourier': { getAirshipCouriers: async () => [] },
    './ftmBookings': { validateBookingAssignment: async () => ({}) },
    './ftmTrips': { notifyDriverTripAssigned: async () => {}, updateTripStatus: async () => {} },
    './supplyChainApiClient': {
      fetchApprovedSupplyChainRequests: async () => ({ ok: true, requests: [], warnings: [] }),
      fetchSupplyChainItemsCatalog: async () => ({ items: [], warnings: [] }),
      fetchSupplyChainWarehouseLocations: async () => ({ warehouses: [], warnings: [] }),
      pushSupplyChainItemStatusUpdates: async () => ({ endpoint: '', results: [] }),
    },
  });

  // 1. Link delivery request to saved route plan
  const linkRes = await svc.linkTransportationRequestsToRoutePlan(mockSupabase, {
    requestIds: ['TR-20261218-ABC123', 'TR-20261218-ABC123'],
    routePlanId: 'rp-test-1',
    routePlanName: 'HR Makati Supply Run',
    actorName: 'Planner One',
  });
  assert.deepEqual(linkRes.linkedIds, ['TR-20261218-ABC123']);
  assert.equal(bookingRow.status, 'Scheduled');
  // Top-level bookings.route_plan_id remains null on request envelope so BK-<routePlanId> dispatch creation does not collide
  assert.equal(bookingRow.route_plan_id, null);

  // 2. Sync driver & vehicle assignment onto linked requests and manifest items (idempotent)
  const syncRes1 = await svc.syncTransportationRequestsOnAssignment(mockSupabase, {
    routePlanId: 'rp-test-1',
    bookingId: 'BK-rp-test-1',
    tripId: 'TRIP-BK-rp-test-1',
    driverId: 'drv-1',
    driverName: 'Juan Dela Cruz',
    vehicleId: 'veh-1',
    vehiclePlate: 'ABC-1234',
    actorName: 'Dispatcher One',
    actorId: 'disp-1',
  });
  assert.deepEqual(syncRes1.syncedIds, ['TR-20261218-ABC123']);
  assert.equal(bookingRow.status, 'Assigned');
  const updatedEnv = JSON.parse(bookingRow.special_instructions).data;
  assert.equal(updatedEnv.status, 'assigned');
  assert.equal(updatedEnv.trip_id, 'TRIP-BK-rp-test-1');
  assert.equal(updatedEnv.assigned_driver_name, 'Juan Dela Cruz');
  assert.equal(updatedEnv.assigned_vehicle_plate, 'ABC-1234');
  assert.equal(updatedEnv.items[0].sc_item_id, 'sc-orig-item-999');
  assert.equal(insertedSupplyItems.length, 1);

  // Re-running sync on reassignment should not duplicate trip_supply_items
  const syncRes2 = await svc.syncTransportationRequestsOnAssignment(mockSupabase, {
    routePlanId: 'rp-test-1',
    bookingId: 'BK-rp-test-1',
    tripId: 'TRIP-BK-rp-test-1',
    driverId: 'drv-2',
    driverName: 'Maria Santos',
    vehicleId: 'veh-2',
    vehiclePlate: 'XYZ-9999',
    actorName: 'Dispatcher One',
    actorId: 'disp-1',
  });
  assert.deepEqual(syncRes2.syncedIds, ['TR-20261218-ABC123']);
  assert.equal(insertedSupplyItems.length, 1);
});
