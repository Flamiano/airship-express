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

test('normalizeParcelResponse strips confidential external fields while preserving required delivery fields', () => {
  const ftmParcels = transpileLoad('lib/server/ftmParcels.ts', {
    'server-only': {},
    '../routeParcelSuggestions': { computeMatchingParcelSuggestions: () => [] },
  });

  const normalized = ftmParcels.normalizeParcelResponse({
    id: 'PAR-100',
    tracking_number: 'AXP-100',
    courier: 'Airship Express',
    courier_id: 'c-1',
    sender_name: 'ABC Retail',
    sender_phone: '09171112222',
    recipient_name: 'Juan Santos',
    recipient_phone: '09183334444',
    pickup_address: 'Binondo Hub',
    dropoff_location: 'Makati Branch',
    parcel_type: 'Electronics',
    weight_kg: 4.5,
    parcel_count: 3,
    priority: 'High',
    requested_delivery_date: '2026-12-20',
    notes: 'Fragile',
    status: 'picked_up',
    cost: 1200,
    declared_value: 25000,
    cod_amount: 5000,
    billing_account: 'SECRET-ACCT-99',
    internal_notes: 'Confidential freight margin',
    supplier_id: 'SUP-77',
    payment_reference: 'PAY-XYZ',
  });

  assert.equal(normalized.tracking_number, 'AXP-100');
  assert.equal(normalized.pickup_address, 'Binondo Hub');
  assert.equal(normalized.dropoff_location, 'Makati Branch');
  assert.equal(normalized.recipient_name, 'Juan Santos');
  assert.equal(normalized.recipient_phone, '09183334444');
  assert.equal(normalized.parcel_count, 3);
  assert.equal(normalized.parcel_type, 'Electronics');
  assert.equal(normalized.weight_kg, 4.5);
  assert.equal(normalized.priority, 'High');
  assert.equal(normalized.requested_delivery_date, '2026-12-20');
  assert.equal(normalized.status, 'picked_up');

  for (const forbidden of [
    'cost',
    'declared_value',
    'cod_amount',
    'billing_account',
    'internal_notes',
    'supplier_id',
    'payment_reference',
  ]) {
    assert.equal(Object.prototype.hasOwnProperty.call(normalized, forbidden), false, `${forbidden} must not leak`);
  }
});

test('Parcel Operations connects Parcel Requests -> Parcel Operations -> Route Planning -> Assignment -> Active Trips', () => {
  const parcelsPage = fs.readFileSync(path.resolve(ftmRoot, '(pages)/vrds/parcels/page.tsx'), 'utf8');
  assert.match(parcelsPage, /\/vrds\/route-planning\?parcels=/);
  assert.match(parcelsPage, /\/vrds\/route-planning\?requests=/);
  assert.match(parcelsPage, /\/api\/transportation-requests\?includeResources=true/);
  assert.match(parcelsPage, /\/vrds\/missions\?tab=assignment/);
  assert.doesNotMatch(parcelsPage, /\/vrds\/bookings/);
  assert.doesNotMatch(parcelsPage, /BulkDeliverModal|Bulk Book|Mark as Booked/);

  const routePlanning = fs.readFileSync(path.resolve(ftmRoot, '(pages)/vrds/route-planning/RoutePlanningWorkspace.tsx'), 'utf8');
  assert.match(routePlanning, /params\.get\("parcels"\)/);
  assert.match(routePlanning, /applySelectedParcelsToForm/);
  assert.match(routePlanning, /lastSavedPlanMeta\.purpose === "business_parcel" \? "\/vrds\/parcels" : "\/vrds\/supply-operations"/);
  assert.match(routePlanning, /\/vrds\/missions\?tab=assignment&routePlanId=/);

  const assignmentPanel = fs.readFileSync(path.resolve(ftmRoot, '(pages)/vrds/missions/DispatchAssignmentPanel.tsx'), 'utf8');
  assert.match(assignmentPanel, /createdBooking\?\.booking\?\.id \|\| createdBooking\?\.id/);

  const assignmentApi = fs.readFileSync(path.resolve(ftmRoot, 'api/bookings/[id]/assignment/route.ts'), 'utf8');
  assert.match(assignmentApi, /booking_id: bookingId, trip_id: syncedTripId/);
  assert.match(assignmentApi, /\.eq\("route_plan_id", String\(data\.route_plan_id\)\)/);

  const navConfig = fs.readFileSync(path.resolve(ftmRoot, 'components/global/ftmNavConfig.ts'), 'utf8');
  assert.match(navConfig, /Parcel Operations/);
  assert.doesNotMatch(navConfig, /Incoming Delivery Requests/);
});

test('consolidated hub pickup + multi-parcel delivery stops pass hasCompleteParcelEventPairs and solveHeuristic', () => {
  const optimizeMod = transpileLoad('lib/optimize.ts');
  const heuristicMod = transpileLoad('lib/heuristicSolver.ts');

  const origin = { lat: 14.6019, lng: 120.9749 };
  const destination = { lat: 14.6019, lng: 120.9749 };
  const stops = [
    {
      id: 'stop-pickup-hub-1',
      name: 'Airship Express Hub - Binondo, Manila',
      kind: 'pickup',
      lat: 14.6019,
      lng: 120.9749,
      serviceTimeMinutes: 10,
      weightKg: 2.5,
      parcelEvents: [
        { parcelId: 'p-1', kind: 'pickup', weightKg: 2.5 },
        { parcelId: 'p-2', kind: 'pickup', weightKg: 0 },
      ],
    },
    {
      id: 'stop-pickup-distinct-3',
      name: 'Makati Sender Branch',
      kind: 'pickup',
      lat: 14.5547,
      lng: 121.0244,
      serviceTimeMinutes: 8,
      weightKg: 1.5,
      parcelEvents: [
        { parcelId: 'p-3', kind: 'pickup', weightKg: 1.5 },
      ],
    },
    {
      id: 'stop-delivery-p1',
      name: 'Pasay Dropoff',
      kind: 'delivery',
      lat: 14.5378,
      lng: 121.0014,
      serviceTimeMinutes: 10,
      weightKg: 2.5,
      parcelEvents: [
        { parcelId: 'p-1', kind: 'delivery', weightKg: 2.5 },
      ],
    },
    {
      id: 'stop-delivery-p2',
      name: 'Ermita Dropoff',
      kind: 'delivery',
      lat: 14.5815,
      lng: 120.9813,
      serviceTimeMinutes: 10,
      weightKg: 0,
      parcelEvents: [
        { parcelId: 'p-2', kind: 'delivery', weightKg: 0 },
      ],
    },
    {
      id: 'stop-delivery-p3',
      name: 'BGC Dropoff',
      kind: 'delivery',
      lat: 14.5515,
      lng: 121.045,
      serviceTimeMinutes: 10,
      weightKg: 1.5,
      parcelEvents: [
        { parcelId: 'p-3', kind: 'delivery', weightKg: 1.5 },
      ],
    },
  ];

  assert.equal(optimizeMod.hasCompleteParcelEventPairs(stops), true);
  const solved = heuristicMod.solveHeuristic(origin, destination, stops, {
    vehicleCount: 1,
    cargoWeightKg: 4,
    vehicleCapacityKg: 1000,
    optimizationMode: 'fastest',
  });
  assert.ok(Array.isArray(solved.orderedStopIds));
  assert.equal(solved.orderedStopIds.length, stops.length);
  assert.equal(optimizeMod.hasValidParcelEventOrder(stops, solved.orderedStopIds), true);
});

test('applySelectedParcelsToForm pairs every parcel inside stops rather than origin/destination', () => {
  const routePlanning = fs.readFileSync(path.resolve(ftmRoot, '(pages)/vrds/route-planning/RoutePlanningWorkspace.tsx'), 'utf8');
  const start = routePlanning.indexOf('const applySelectedParcelsToForm = useCallback(');
  const end = routePlanning.indexOf('useEffect(() => {', start);
  assert.ok(start > 0 && end > start);
  const block = routePlanning.slice(start, end);

  assert.doesNotMatch(block, /originPoint\.parcelEvents\s*=/);
  assert.doesNotMatch(block, /finalDeliveryStop\s*=/);
  assert.match(block, /consolidatedHubPickupStop/);
  assert.match(block, /hubPickupEvents/);
  assert.match(block, /weightKg:\s*eventWeightKg/);
});

test('RoutePlanningWorkspace treats hub pickups without pickup coords as HUB_POINT and defaults blank destination on manual add', () => {
  const routePlanning = fs.readFileSync(path.resolve(ftmRoot, '(pages)/vrds/route-planning/RoutePlanningWorkspace.tsx'), 'utf8');
  assert.match(routePlanning, /function isHubPickupPoint\(/);
  assert.match(routePlanning, /binondo\|airship express hub\|branch hub/i);
  assert.match(routePlanning, /!isHubPickupPoint\(pickupPt\)/);
  assert.match(routePlanning, /validPoint\(prev\.destination\)/);
});

test('Parcel Operations fetches only Freight & Shipment parcels via source=freight without manual intake modal', () => {
  const parcelsApi = fs.readFileSync(path.resolve(ftmRoot, 'api/parcels/route.ts'), 'utf8');
  assert.match(parcelsApi, /url\.searchParams\.get\("source"\)/);
  assert.match(parcelsApi, /source === "freight"/);
  assert.match(parcelsApi, /\.ilike\("id", "FRT-%"\)/);

  const parcelsPage = fs.readFileSync(path.resolve(ftmRoot, '(pages)/vrds/parcels/page.tsx'), 'utf8');
  assert.match(parcelsPage, /source:\s*"freight"/);
  assert.match(parcelsPage, /isFreightParcel/);
  assert.doesNotMatch(parcelsPage, /ReceiveParcelModal/);
  assert.doesNotMatch(parcelsPage, /Receive Parcel/);
});
