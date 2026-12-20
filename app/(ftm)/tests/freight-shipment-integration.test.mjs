import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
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

function createInMemoryFtmAndFreightHarness({ rpcShouldFail = false } = {}) {
  const ftmParcels = [];
  const ftmFreightShipments = [];
  const ftmFreightLogs = [];
  const freightDispatches = [
    {
      id: 'disp-001',
      shipment_id: '11111111-1111-4111-8111-111111111111',
      dispatch_target: 'FLEET',
      dispatch_status: 'PENDING',
      payload: { package_count: 2 },
    },
  ];
  const freightRpcCalls = [];

  function makeTableQuery(rows, tableName) {
    let filters = [];
    let pendingUpdate = null;
    let pendingInsert = null;
    let pendingUpsert = null;

    const matchRows = () =>
      rows.filter((row) =>
        filters.every((f) => {
          if (f.type === 'eq') return String(row[f.col]) === String(f.val);
          if (f.type === 'in') return f.vals.map(String).includes(String(row[f.col]));
          if (f.type === 'or') {
            return f.clauses.some((clause) => {
              const m = clause.match(/^([^.]+)\.eq\.(.+)$/);
              return m && String(row[m[1]]) === m[2];
            });
          }
          return true;
        }),
      );

    const exec = async (singleMode = null) => {
      if (pendingInsert) {
        for (const item of pendingInsert) {
          const clone = { ...item };
          if (!clone.id) clone.id = crypto.randomUUID();
          rows.push(clone);
        }
        return { data: singleMode ? pendingInsert[0] : pendingInsert, error: null };
      }
      if (pendingUpsert) {
        const out = [];
        for (const item of pendingUpsert.items) {
          const conflictCol = pendingUpsert.onConflict || 'id';
          const idx = rows.findIndex((r) => String(r[conflictCol]) === String(item[conflictCol]));
          if (idx >= 0) {
            rows[idx] = { ...rows[idx], ...item };
            out.push(rows[idx]);
          } else {
            const clone = { id: crypto.randomUUID(), ...item };
            rows.push(clone);
            out.push(clone);
          }
        }
        return { data: singleMode ? out[0] : out, error: null };
      }
      if (pendingUpdate) {
        const matched = matchRows();
        for (const row of matched) Object.assign(row, pendingUpdate);
        return { data: singleMode ? matched[0] || null : matched, error: null };
      }
      const matched = matchRows();
      if (singleMode === 'maybeSingle') return { data: matched[0] || null, error: null };
      if (singleMode === 'single') return { data: matched[0] || null, error: matched[0] ? null : { message: `${tableName} not found` } };
      return { data: matched, error: null };
    };

    const builder = {
      select() {
        return builder;
      },
      eq(col, val) {
        filters.push({ type: 'eq', col, val });
        return builder;
      },
      in(col, vals) {
        filters.push({ type: 'in', col, vals });
        return builder;
      },
      or(expr) {
        filters.push({ type: 'or', clauses: String(expr).split(',') });
        return builder;
      },
      is() {
        return builder;
      },
      order() {
        return builder;
      },
      limit() {
        return builder;
      },
      insert(val) {
        pendingInsert = Array.isArray(val) ? val : [val];
        return builder;
      },
      upsert(val, opts = {}) {
        pendingUpsert = { items: Array.isArray(val) ? val : [val], onConflict: opts.onConflict };
        return builder;
      },
      update(val) {
        pendingUpdate = val;
        return builder;
      },
      maybeSingle() {
        return exec('maybeSingle');
      },
      single() {
        return exec('single');
      },
      then(resolve, reject) {
        return exec(null).then(resolve, reject);
      },
    };
    return builder;
  }

  const ftmClient = {
    from(table) {
      if (table === 'parcels') return makeTableQuery(ftmParcels, table);
      if (table === 'ftm_freight_shipments') return makeTableQuery(ftmFreightShipments, table);
      if (table === 'ftm_freight_sync_logs') return makeTableQuery(ftmFreightLogs, table);
      throw new Error(`Unexpected FTM table in test: ${table}`);
    },
  };

  let failRpc = rpcShouldFail;
  const freightClient = {
    from(table) {
      if (table === 'shipment_dispatches') return makeTableQuery(freightDispatches, table);
      return makeTableQuery([], table);
    },
    async rpc(fnName, params) {
      freightRpcCalls.push({ fnName, params });
      if (failRpc) {
        return { data: null, error: { message: 'Simulated Freight RPC network failure' } };
      }
      return { data: { ok: true }, error: null };
    },
  };

  return {
    ftmClient,
    freightClient,
    ftmParcels,
    ftmFreightShipments,
    ftmFreightLogs,
    freightDispatches,
    freightRpcCalls,
    setRpcFail(next) {
      failRpc = next;
    },
  };
}

function loadFreightIntegrationModule(harness) {
  return transpileLoad('lib/server/ftmFreightIntegration.ts', {
    'server-only': {},
    './ftmCourier': {
      AIRSHIP_COURIER_NAME: 'Airship Express',
      getAirshipCouriers: async () => [{ id: 'courier-airship', name: 'Airship Express', code: 'AIRSHIP' }],
    },
    './ftmGeocode': {
      searchGeocode: async () => [],
    },
    './ftmSupabase': {
      getFtmFreightConfig: () => ({
        url: 'https://rfsljvdhluamauoubbll.supabase.co',
        serviceRoleKey: 'test-service-role-key',
        apiBaseUrl: null,
        apiToken: 'unit-test-secret-123',
        webhookSecret: 'unit-test-secret-123',
        statusWebhookUrl: null,
        apiConfigured: false,
        supabaseConfigured: true,
        preferHttpApi: false,
        primaryChannel: 'freight_supabase',
        configured: true,
      }),
      createFtmFreightClient: () => harness.freightClient,
      createFtmOwnedParcelClient: () => harness.ftmClient,
    },
  });
}

test('verifyFreightWebhookAuth accepts header, bearer token, HMAC-SHA256 signature and rejects invalid secrets', () => {
  const harness = createInMemoryFtmAndFreightHarness();
  const mod = loadFreightIntegrationModule(harness);
  const body = JSON.stringify({ tracking_number: 'PKG-TEST-1' });
  const hmac = crypto.createHmac('sha256', 'unit-test-secret-123').update(body, 'utf8').digest('hex');

  const headerReq = new Request('https://ftm.localhost/api/integration/freight/shipments', {
    method: 'POST',
    headers: { 'x-freight-secret': 'unit-test-secret-123' },
  });
  assert.equal(mod.verifyFreightWebhookAuth(headerReq, body).ok, true);

  const bearerReq = new Request('https://ftm.localhost/api/integration/freight/shipments', {
    method: 'POST',
    headers: { authorization: 'Bearer unit-test-secret-123' },
  });
  assert.equal(mod.verifyFreightWebhookAuth(bearerReq, body).ok, true);

  const sigReq = new Request('https://ftm.localhost/api/integration/freight/shipments', {
    method: 'POST',
    headers: { 'x-webhook-signature': `sha256=${hmac}` },
  });
  assert.equal(mod.verifyFreightWebhookAuth(sigReq, body).ok, true);

  const badReq = new Request('https://ftm.localhost/api/integration/freight/shipments', {
    method: 'POST',
    headers: { 'x-freight-secret': 'wrong-secret' },
  });
  const badRes = mod.verifyFreightWebhookAuth(badReq, body);
  assert.equal(badRes.ok, false);
  assert.equal(badRes.status, 401);
});

test('validateAndNormalizeFreightShipment preserves Freight IDs, dimensions fallback, and rejects incomplete payloads', () => {
  const harness = createInMemoryFtmAndFreightHarness();
  const mod = loadFreightIntegrationModule(harness);

  const valid = mod.validateAndNormalizeFreightShipment({
    id: '11111111-1111-4111-8111-111111111111',
    reference: 'SHP-2026-9001',
    tracking_number: 'PKG-2026-9001',
    shipper: 'Metro Supply Corp',
    consignee: 'Juan Dela Cruz',
    recipient_phone: '09171234567',
    origin: 'Manila Distribution Hub',
    destination: 'Ayala Tower One, Makati, Metro Manila',
    description: 'Medical Electronics',
    package_count: 3,
    weight_kg: 4.75,
    length_cm: 30,
    width_cm: 20,
    height_cm: 15,
    priority: 'Urgent',
    special_instructions: 'Keep upright and handle with care',
  });

  assert.equal(valid.ok, true);
  assert.equal(valid.value.freightShipmentId, '11111111-1111-4111-8111-111111111111');
  assert.equal(valid.value.freightReference, 'SHP-2026-9001');
  assert.equal(valid.value.trackingNumber, 'PKG-2026-9001');
  assert.equal(valid.value.packageCount, 3);
  assert.equal(valid.value.weightKg, 4.75);
  assert.equal(valid.value.dimensions, '30x20x15 cm');
  assert.equal(valid.value.deliveryPriority, 'Urgent');

  const invalid = mod.validateAndNormalizeFreightShipment({
    id: '22222222-2222-4222-8222-222222222222',
    tracking_number: 'PKG-NO-DEST',
  });
  assert.equal(invalid.ok, false);
  assert.match(invalid.error, /destination/i);
});

test('mapFtmEventToFreightStatus maps all 7 lifecycle statuses cleanly', () => {
  const harness = createInMemoryFtmAndFreightHarness();
  const mod = loadFreightIntegrationModule(harness);

  assert.equal(mod.mapFtmEventToFreightStatus('picked_up').freightStatus, 'Picked Up');
  assert.equal(mod.mapFtmEventToFreightStatus('in_transit').freightStatus, 'In Transit');
  assert.equal(mod.mapFtmEventToFreightStatus('out_for_delivery').freightStatus, 'Out for Delivery');
  assert.equal(mod.mapFtmEventToFreightStatus('delivered').freightStatus, 'Delivered');
  assert.equal(mod.mapFtmEventToFreightStatus('failed_delivery').freightStatus, 'Delivery Failed');
  assert.equal(mod.mapFtmEventToFreightStatus('returned').freightStatus, 'Returned');
  assert.equal(mod.mapFtmEventToFreightStatus('cancelled').freightStatus, 'Cancelled');
});

test('ingestFreightShipment enforces idempotency, acknowledges Freight dispatch, and never auto-dispatches', async () => {
  const harness = createInMemoryFtmAndFreightHarness();
  const mod = loadFreightIntegrationModule(harness);

  const sampleInput = {
    id: '11111111-1111-4111-8111-111111111111',
    reference: 'SHP-2026-9100',
    tracking_number: 'PKG-2026-9100',
    shipper: 'NorthStar Seller',
    consignee: 'Ana Reyes',
    recipient_phone: '09175551234',
    origin: 'Manila Hub',
    destination: 'BGC High Street, Taguig, Metro Manila',
    description: 'Fragile Glassware',
    weight_kg: 3.2,
    status: 'Handed Over',
  };

  const first = await mod.ingestFreightShipment(harness.ftmClient, sampleInput, {
    dispatchRecord: harness.freightDispatches[0],
    freightClient: harness.freightClient,
    sourceChannel: 'freight_dispatch_table',
  });

  assert.equal(first.ok, true);
  assert.equal(first.duplicate, false);
  assert.equal(first.ftmParcelId, 'FRT-11111111-1111-4111-8111-111111111111');
  assert.equal(first.ackStatus, 'acknowledged');
  assert.equal(harness.ftmParcels.length, 1);
  assert.equal(harness.ftmParcels[0].status, 'picked_up');
  assert.equal(harness.ftmParcels[0].route_plan_id, null);
  assert.equal(harness.ftmParcels[0].driver_id, null);
  assert.equal(harness.ftmParcels[0].vehicle_id, null);
  assert.equal(harness.freightDispatches[0].dispatch_status, 'ACKNOWLEDGED');
  assert.equal(harness.freightDispatches[0].external_reference, first.ftmParcelId);

  const second = await mod.ingestFreightShipment(harness.ftmClient, sampleInput, {
    dispatchRecord: harness.freightDispatches[0],
    freightClient: harness.freightClient,
    sourceChannel: 'freight_dispatch_table',
  });
  assert.equal(second.ok, true);
  assert.equal(second.duplicate, true);
  assert.equal(harness.ftmParcels.length, 1);
});

test('syncFreightStatusForParcels sends RPC updates, suppresses duplicates, queues retries on error, and recovers via retryFailedFreightSyncs', async () => {
  const harness = createInMemoryFtmAndFreightHarness();
  const mod = loadFreightIntegrationModule(harness);

  await mod.ingestFreightShipment(harness.ftmClient, {
    id: '11111111-1111-4111-8111-111111111111',
    tracking_number: 'PKG-2026-9200',
    consignee: 'Carlo Dizon',
    destination: 'Ortigas Center, Pasig, Metro Manila',
    weight_kg: 2.0,
  }, {
    freightClient: harness.freightClient,
  });

  const parcelId = 'FRT-11111111-1111-4111-8111-111111111111';

  // Success push + duplicate suppression
  const push1 = await mod.syncFreightStatusForParcels(harness.ftmClient, [parcelId], {
    eventType: 'delivered',
    tripId: 'TRP-900',
    proofOfDeliveryUrl: 'https://cdn.airship.test/pod/TRP-900.jpg',
    remarks: 'Delivered to security desk',
  }, {
    freightClient: harness.freightClient,
  });
  assert.equal(push1.synced, 1);
  assert.equal(push1.failed, 0);
  assert.equal(harness.freightRpcCalls.length, 2);
  assert.equal(harness.freightRpcCalls[0].fnName, 'receive_external_tracking_update');
  assert.equal(harness.freightRpcCalls[0].params.p_status, 'Delivered');
  assert.equal(harness.freightRpcCalls[1].fnName, 'post_tracking_update');
  assert.equal(harness.freightRpcCalls[1].params.p_progress, 100);

  const dupPush = await mod.syncFreightStatusForParcels(harness.ftmClient, [parcelId], {
    eventType: 'delivered',
    tripId: 'TRP-900',
    remarks: 'Delivered to security desk',
  }, {
    freightClient: harness.freightClient,
  });
  assert.equal(dupPush.skippedDuplicate, 1);
  assert.equal(dupPush.synced, 0);

  // Simulate outage on Failed Delivery -> queued for retry -> recover
  harness.setRpcFail(true);
  const failedPush = await mod.syncFreightStatusForParcels(harness.ftmClient, [parcelId], {
    eventType: 'failed_delivery',
    tripId: 'TRP-901',
    remarks: 'Recipient unreachable',
  }, {
    freightClient: harness.freightClient,
  });
  assert.equal(failedPush.failed, 1);
  assert.equal(harness.ftmFreightLogs.some((l) => l.status === 'pending_retry'), true);

  harness.setRpcFail(false);
  const retried = await mod.retryFailedFreightSyncs(harness.ftmClient, {
    freightClient: harness.freightClient,
  });
  assert.equal(retried.retried, 1);
  assert.equal(retried.succeeded, 1);
  assert.equal(retried.failed, 0);
  assert.equal(harness.ftmFreightShipments[0].last_outbound_status, 'Delivery Failed');
});

test('FTM lifecycle routes and Parcel Operations UI wire Freight integration cleanly', () => {
  const parcelsPage = fs.readFileSync(path.resolve(ftmRoot, '(pages)/vrds/parcels/page.tsx'), 'utf8');
  assert.match(parcelsPage, /\/api\/freight-integration\/sync\?autoSync=true/);
  assert.match(parcelsPage, /\/api\/freight-integration\/retry/);
  assert.match(parcelsPage, /FreightSyncModal/);

  for (const rel of [
    'api/trips/[id]/pickup-confirmation/route.ts',
    'api/trips/[id]/start/route.ts',
    'api/trips/[id]/complete/route.ts',
    'api/route-plans/[id]/collect-parcel/route.ts',
    'api/bookings/[id]/route.ts',
    'api/parcels/[id]/route.ts',
    'lib/server/ftmTrips.ts',
  ]) {
    const src = fs.readFileSync(path.resolve(ftmRoot, rel), 'utf8');
    assert.match(src, /ftmFreightIntegration/, `${rel} must invoke Freight outbound sync`);
  }
});

test('fetchPendingFreightDispatchesFromApi sends Bearer auth to GET /api/integrations/dispatches?target=FLEET&status=PENDING and parses envelopes', async () => {
  const harness = createInMemoryFtmAndFreightHarness();
  const mod = loadFreightIntegrationModule(harness);
  const calls = [];

  for (const body of [
    [{ id: 'd-1', shipment_id: 's-1', dispatch_target: 'FLEET', dispatch_status: 'PENDING' }],
    { dispatches: [{ id: 'd-2', shipment_id: 's-2', dispatch_target: 'FLEET', dispatch_status: 'PENDING' }] },
    { data: [{ id: 'd-3', shipment_id: 's-3', dispatch_target: 'FLEET', dispatch_status: 'PENDING' }] },
  ]) {
    const res = await mod.fetchPendingFreightDispatchesFromApi({
      baseUrl: 'http://localhost:3001/',
      apiToken: 'test-bearer-token',
      fetchImpl: async (url, init) => {
        calls.push({ url, headers: init.headers, method: init.method });
        return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
      },
    });
    assert.equal(res.ok, true);
    assert.equal(res.httpStatus, 200);
    assert.equal(res.dispatches.length, 1);
  }

  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].url, 'http://localhost:3001/api/integrations/dispatches?target=FLEET&status=PENDING');
  assert.equal(calls[0].headers.Authorization, 'Bearer test-bearer-token');
});

test('validateAndNormalizeFreightShipment parses nested shipment_dispatches.payload and preserves traceability fields', () => {
  const harness = createInMemoryFtmAndFreightHarness();
  const mod = loadFreightIntegrationModule(harness);

  const normalized = mod.validateAndNormalizeFreightShipment(
    {},
    {
      dispatchRecord: {
        id: 'disp-nested-99',
        shipment_id: '33333333-3333-4333-8333-333333333333',
        dispatch_target: 'FLEET',
        target_code: 'FTM-NCR',
        dispatch_status: 'PENDING',
        external_reference: 'FREIGHT-EXT-99',
        sent_at: '2026-12-19T00:00:00.000Z',
        payload: {
          shipment: {
            reference: 'SHP-NESTED-99',
            tracking_number: 'TRK-NESTED-99',
            status: 'Ready for Dispatch',
          },
          sender: { name: 'Alpha Distribution', phone: '09170001111' },
          recipient: { name: 'Liza Santos', phone: '09180002222' },
          pickup: { address: 'Port Area, Manila', hub: 'Manila Distribution Hub' },
          delivery: { address: 'Ayala Ave, Makati, Metro Manila', city: 'Makati', instructions: 'Call gate guard' },
          package: { description: 'Electronics Box', package_count: 4, weight_kg: 9.5, dimensions: '40x30x25 cm' },
        },
      },
      sourceChannel: 'freight_http_api',
    },
  );

  assert.equal(normalized.ok, true);
  assert.equal(normalized.value.freightDispatchId, 'disp-nested-99');
  assert.equal(normalized.value.freightShipmentId, '33333333-3333-4333-8333-333333333333');
  assert.equal(normalized.value.targetCode, 'FTM-NCR');
  assert.equal(normalized.value.freightExternalReference, 'FREIGHT-EXT-99');
  assert.equal(normalized.value.dispatchSentAt, '2026-12-19T00:00:00.000Z');
  assert.equal(normalized.value.trackingNumber, 'TRK-NESTED-99');
  assert.equal(normalized.value.senderName, 'Alpha Distribution');
  assert.equal(normalized.value.recipientName, 'Liza Santos');
  assert.equal(normalized.value.pickupAddress, 'Port Area, Manila');
  assert.equal(normalized.value.deliveryAddress, 'Ayala Ave, Makati, Metro Manila');
  assert.equal(normalized.value.packageCount, 4);
  assert.equal(normalized.value.weightKg, 9.5);
  assert.equal(normalized.value.dimensions, '40x30x25 cm');
  assert.equal(normalized.value.specialInstructions, 'Call gate guard');
});

test('syncEligibleFreightShipments uses Shared Supabase as primary channel without calling localhost:3001', async () => {
  const harness = createInMemoryFtmAndFreightHarness();
  let fetchCalled = false;
  harness.freightDispatches[0].payload = {
    tracking_number: 'TRK-SB-PRIMARY-1',
    consignee: 'Marco Cruz',
    destination: 'Cubao, Quezon City, Metro Manila',
    weight_kg: 3.1,
    cod_amount: 9999,
    shipping_fee: 450,
  };
  const mod = loadFreightIntegrationModule(harness);

  const run1 = await mod.syncEligibleFreightShipments(harness.ftmClient, {
    freightClient: harness.freightClient,
    fetchImpl: async () => {
      fetchCalled = true;
      throw new Error('Should not call localhost:3001 when Shared Supabase is primary');
    },
  });
  assert.equal(fetchCalled, false);
  assert.equal(run1.transportUsed, 'freight_supabase');
  assert.equal(run1.apiPoll, null);
  assert.equal(run1.ingested, 1);
  assert.equal(harness.ftmParcels.length, 1);
  assert.equal(harness.ftmParcels[0].route_plan_id, null);
  assert.equal(harness.ftmParcels[0].driver_id, null);
  assert.equal(harness.freightDispatches[0].dispatch_status, 'ACKNOWLEDGED');
  // Financial keys must be stripped from persisted raw_payload
  assert.equal(Object.prototype.hasOwnProperty.call(harness.ftmFreightShipments[0].raw_payload, 'cod_amount'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(harness.ftmFreightShipments[0].raw_payload, 'shipping_fee'), false);

  // Simulate the same dispatch remaining PENDING (duplicate delivery retry) -> deduplicates by dispatch_id / shipment_id
  harness.freightDispatches[0].dispatch_status = 'PENDING';
  const run2 = await mod.syncEligibleFreightShipments(harness.ftmClient, {
    freightClient: harness.freightClient,
  });
  assert.equal(run2.transportUsed, 'freight_supabase');
  assert.equal(run2.ingested, 0);
  assert.equal(run2.duplicates, 1);
  assert.equal(harness.ftmParcels.length, 1);
  assert.equal(harness.freightDispatches[0].dispatch_status, 'ACKNOWLEDGED');
});

test('checkFreightIntegrationHealth reports healthy, degraded, and unconfigured states accurately', async () => {
  const harness = createInMemoryFtmAndFreightHarness();
  const mod = loadFreightIntegrationModule(harness);

  const healthy = await mod.checkFreightIntegrationHealth(harness.freightClient);
  assert.equal(healthy.status, 'healthy');
  assert.equal(healthy.channel, 'shared_supabase');
  assert.equal(typeof healthy.latencyMs, 'number');

  const failingClient = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        in: async () => ({ count: null, error: { message: 'timeout' } }),
      };
    },
  };
  const degraded = await mod.checkFreightIntegrationHealth(failingClient);
  assert.equal(degraded.status, 'degraded');
  assert.match(degraded.error, /timeout/);

  const unconfigured = await mod.checkFreightIntegrationHealth(null);
  assert.equal(unconfigured.status, 'unconfigured');
});

test('syncEligibleFreightShipments uses remote HTTP API when explicitly preferred and falls back to Shared Supabase on error', async () => {
  const harness = createInMemoryFtmAndFreightHarness();
  const mod = loadFreightIntegrationModule(harness);

  const runErr = await mod.syncEligibleFreightShipments(harness.ftmClient, {
    freightClient: null,
    apiBaseUrl: 'https://freight.airship-express.com',
    apiToken: 'test-token',
    preferHttpApi: true,
    fetchImpl: async () => {
      const err = new Error('connect ECONNREFUSED');
      err.cause = { code: 'ECONNREFUSED' };
      throw err;
    },
  });
  assert.equal(runErr.transportUsed, 'unconfigured');
  assert.equal(runErr.apiPoll.ok, false);
  assert.match(runErr.apiPoll.error, /ECONNREFUSED/);
  assert.equal(harness.ftmFreightLogs.some((l) => l.event_type === 'poll_dispatches' && l.status === 'pending_retry'), true);
});

test('minimal Freight select allowlists exclude financial and internal billing fields', () => {
  const harness = createInMemoryFtmAndFreightHarness();
  const mod = loadFreightIntegrationModule(harness);
  for (const forbidden of ['cod_amount', 'shipping_fee', 'walk_in_transaction_id', 'seller_id', 'client_id']) {
    assert.equal(mod.FREIGHT_SHIPMENT_SELECT.includes(forbidden), false, `${forbidden} must not be queried`);
  }
  assert.equal(mod.sanitizeFreightRawPayload({ tracking_number: 'PKG-1', cod_amount: 500, nested: { shipping_fee: 100, note: 'ok' } }).cod_amount, undefined);
  assert.equal(mod.sanitizeFreightRawPayload({ tracking_number: 'PKG-1', cod_amount: 500, nested: { shipping_fee: 100, note: 'ok' } }).nested.shipping_fee, undefined);
  assert.equal(mod.sanitizeFreightRawPayload({ tracking_number: 'PKG-1', cod_amount: 500, nested: { shipping_fee: 100, note: 'ok' } }).nested.note, 'ok');
});

test('isEligibleFreightShipmentRow accepts all active Freight statuses and excludes archived or terminal shipments', () => {
  const harness = createInMemoryFtmAndFreightHarness();
  const mod = loadFreightIntegrationModule(harness);

  for (const status of [
    'Intake',
    'Registered',
    'Handed Over',
    'Pickup Scheduled',
    'Out for Delivery',
    'Ready for Delivery',
    'Ready for Dispatch',
    'In Transit',
    'Picked Up',
    'At Origin Hub',
    'At Destination Hub',
    'Batched',
  ]) {
    assert.equal(
      mod.isEligibleFreightShipmentRow({ status, workflow_state: 'REGISTERED', archived_at: null }),
      true,
      `Expected active Freight status "${status}" to be eligible`,
    );
  }

  // Archived timestamp excludes regardless of status
  assert.equal(
    mod.isEligibleFreightShipmentRow({ status: 'Handed Over', workflow_state: 'REGISTERED', archived_at: '2026-10-01T21:03:38.107+00:00' }),
    false,
  );

  // Terminal statuses excluded even when archived_at is null
  for (const status of ['Archived', 'Delivered', 'Completed', 'Cancelled', 'Canceled', 'Returned', 'Failed', 'Delivery Failed', 'Void']) {
    assert.equal(
      mod.isEligibleFreightShipmentRow({ status, workflow_state: 'REGISTERED', archived_at: null }),
      false,
      `Expected terminal Freight status "${status}" to be excluded`,
    );
  }
});
