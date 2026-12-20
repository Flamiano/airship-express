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

const fleetManagerAuthMock = {
  authenticateFtmRequest: async () => ({
    context: {
      user: { id: 'fm-1', role: 'fleet_manager', email: 'fm@airship.test' },
      profile: { full_name: 'Fleet Manager' },
      serviceClient: {},
    },
  }),
};

const sampleScPurchaseRequests = [
  {
    id: 'pr-ftm-1',
    request_number: 'PR-FTM-001',
    department: 'Fleet',
    requested_for: 'FTM — Fleet & Transportation Management',
    requested_by: 'Fleet Manager',
    requester_position: 'Fleet Manager (FTM)',
    requester_contact: 'secret.phone@internal.test',
    priority: 'Normal',
    needed_by_date: '2026-12-30',
    purpose: 'Safety vests for drivers',
    description: 'Safety vests for drivers',
    requester_notes: '[Source: FTM] [Ref: FTM-SR-001]',
    admin_notes: 'CONFIDENTIAL SC INTERNAL REVIEW',
    status: 'Approved',
    reviewed_at: '2026-12-18T00:00:00Z',
    completed_at: null,
    rejection_reason: null,
    created_at: '2026-12-18T00:00:00Z',
    updated_at: '2026-12-18T00:00:00Z',
    items: [
      {
        id: 'line-ftm-1',
        item_code: 'PPE-001',
        name: 'Reflective Vest',
        category: 'Safety Gear',
        quantity: 10,
        approved_quantity: 10,
        issued_quantity: 0,
        unit: 'pcs',
        specs: 'Hi-vis orange',
        status: 'Approved',
      },
    ],
  },
  {
    id: 'pr-hr-secret',
    request_number: 'PR-HR-999',
    department: 'Human Resources',
    requested_for: 'HR Payroll Room',
    requested_by: 'HR Director',
    priority: 'High',
    purpose: 'Confidential HR supplies',
    requester_notes: 'Internal HR requisition',
    status: 'Pending',
    created_at: '2026-12-18T00:00:00Z',
    updated_at: '2026-12-18T00:00:00Z',
    items: [{ id: 'line-hr-1', name: 'Payroll Forms', quantity: 50, unit: 'packs', status: 'Pending' }],
  },
];

function createStrictScStub() {
  const queriedTables = [];
  const selectedColumns = [];
  const scClient = {
    from(table) {
      queriedTables.push(table);
      assert.equal(table, 'purchase_requests', `Confidential table queried unexpectedly: ${table}`);
      const state = { selectCols: '', filterExpr: '' };
      const api = {
        select(cols) {
          state.selectCols = String(cols || '');
          selectedColumns.push(state.selectCols);
          assert(!state.selectCols.includes('*'), 'Wildcard select(*) is prohibited on Supply Chain purchase_requests');
          assert(!state.selectCols.includes('admin_notes'), 'admin_notes must not be queried');
          assert(!state.selectCols.includes('reviewed_by'), 'reviewed_by must not be queried');
          assert(!state.selectCols.includes('requester_contact'), 'requester_contact must not be queried');
          return api;
        },
        or(expr) {
          state.filterExpr = expr;
          return api;
        },
        eq() {
          return api;
        },
        order() {
          return api;
        },
        limit() {
          return api;
        },
        maybeSingle: async () => ({ data: sampleScPurchaseRequests[1], error: null }),
        then(resolve) {
          const rows = state.filterExpr.includes('Fleet')
            ? [sampleScPurchaseRequests[0]]
            : sampleScPurchaseRequests;
          return Promise.resolve({ data: rows, error: null }).then(resolve);
        },
      };
      return api;
    },
  };
  return { scClient, queriedTables, selectedColumns };
}

test('GET /api/fvm/supplies returns only FTM-requested items and blocks POST/PATCH/DELETE mutations', async () => {
  const { scClient, queriedTables } = createStrictScStub();
  const ftmSupplyRequests = transpileLoad('lib/server/ftmSupplyRequests.ts', {
    'server-only': {},
    './ftmSupabase': { createFtmSupplyChainClient: () => scClient },
  });

  const suppliesRoute = transpileLoad('api/fvm/supplies/route.ts', {
    '../../../lib/permissions': { hasPermission: () => true },
    '../../../lib/server/ftmRequestAuth': fleetManagerAuthMock,
    '../../../lib/server/ftmSupplyRequests': ftmSupplyRequests,
  });

  const res = await suppliesRoute.GET(new Request('https://ftm.localhost/api/fvm/supplies'));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(queriedTables, ['purchase_requests']);
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].item_name, 'Reflective Vest');
  assert.equal(body.items[0].request_number, 'PR-FTM-001');
  assert.equal(body.items[0].requested_quantity, 10);
  assert.equal(body.items[0].approval_status, 'Approved');
  assert.equal(body.items[0].delivery_status, 'Approved — Ready for Fulfillment');

  for (const forbidden of [
    'purchase_price',
    'current_stock',
    'minimum_stock',
    'quarantine_stock',
    'supplier',
    'official_supplier_id',
    'storage_location',
    'warehouse_storage_zone_id',
    'admin_notes',
    'linked_po_number',
  ]) {
    assert(!(forbidden in body.items[0]), `Confidential key exposed on /api/fvm/supplies item: ${forbidden}`);
  }

  const postRes = await suppliesRoute.POST(
    new Request('https://ftm.localhost/api/fvm/supplies', { method: 'POST', body: '{}' })
  );
  assert.equal(postRes.status, 403);

  const itemRoute = transpileLoad('api/fvm/supplies/[id]/route.ts', {
    '../../../../lib/server/ftmRequestAuth': fleetManagerAuthMock,
  });
  assert.equal((await itemRoute.PATCH(new Request('https://ftm.localhost/api/fvm/supplies/1', { method: 'PATCH' }), { params: Promise.resolve({ id: '1' }) })).status, 403);
  assert.equal((await itemRoute.DELETE(new Request('https://ftm.localhost/api/fvm/supplies/1', { method: 'DELETE' }), { params: Promise.resolve({ id: '1' }) })).status, 403);
});

test('GET /api/fvm/supply-requests blocks catalog view (403) and strips PO/admin/contact fields', async () => {
  const { scClient, queriedTables } = createStrictScStub();
  const ftmSupplyRequests = transpileLoad('lib/server/ftmSupplyRequests.ts', {
    'server-only': {},
    './ftmSupabase': { createFtmSupplyChainClient: () => scClient },
  });

  const route = transpileLoad('api/fvm/supply-requests/route.ts', {
    '../../../lib/permissions': { hasPermission: () => true },
    '../../../lib/server/ftmRequestAuth': fleetManagerAuthMock,
    '../../../lib/server/ftmSupplyRequests': ftmSupplyRequests,
  });

  const catalogRes = await route.GET(new Request('https://ftm.localhost/api/fvm/supply-requests?view=catalog'));
  assert.equal(catalogRes.status, 403);

  const reqRes = await route.GET(new Request('https://ftm.localhost/api/fvm/supply-requests?view=requests'));
  assert.equal(reqRes.status, 200);
  const body = await reqRes.json();
  assert.deepEqual(queriedTables, ['purchase_requests']);
  assert.equal('catalog' in body, false);
  assert.equal(body.requests.length, 1);
  assert.equal(body.requests[0].request_number, 'PR-FTM-001');
  assert.equal('linked_po_number' in body.requests[0], false);
  assert.equal('linked_po_status' in body.requests[0], false);
  assert.equal('admin_notes' in body.requests[0], false);
  assert.equal('requester_contact' in body.requests[0], false);

  // Non-FTM owned PR must be blocked even when looked up directly by ID
  const nonFtmDirect = await ftmSupplyRequests.fetchFtmSupplyRequestById('pr-hr-secret');
  assert.equal(nonFtmDirect, null);
});

test('GET /api/vrds/supply-inventory returns only FTM-requested supplies with zero warehouse stock counts', async () => {
  const { scClient } = createStrictScStub();
  const ftmSupplyRequests = transpileLoad('lib/server/ftmSupplyRequests.ts', {
    'server-only': {},
    './ftmSupabase': { createFtmSupplyChainClient: () => scClient },
  });

  const route = transpileLoad('api/vrds/supply-inventory/route.ts', {
    '../../../lib/permissions': { hasPermission: () => true },
    '../../../lib/server/ftmRequestAuth': fleetManagerAuthMock,
    '../../../lib/server/ftmIncomingTransport': {
      listIncomingTransportationRequests: async () => [
        {
          request_reference: 'DR-20261218-001',
          sc_request_number: 'PR-2026-550183',
          status: 'approved',
          requesting_department: 'Operations',
          destination_branch: 'Binondo Hub',
          updated_at: '2026-12-18T00:00:00Z',
          items: [
            {
              id: 'line-dr-1',
              sc_item_code: 'SKU-TAPE',
              item_name: 'Packing Tape',
              item_category: 'Packaging',
              unit_of_measurement: 'rolls',
              requested_qty: 5,
              approved_qty: 5,
              quantity: 5,
              ftm_item_status: 'pending',
              department: 'Operations',
            },
          ],
        },
      ],
    },
    '../../../lib/server/ftmSupplyRequests': ftmSupplyRequests,
  });

  const res = await route.GET(new Request('https://ftm.localhost/api/vrds/supply-inventory'));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.items.length, 2);
  for (const item of body.items) {
    assert(item.request_reference);
    assert(item.item_name);
    assert.equal('current_stock' in item, false);
    assert.equal('minimum_stock' in item, false);
    assert.equal('quarantine_stock' in item, false);
    assert.equal('storage_location' in item, false);
    assert.equal('warehouse_storage_zone_id' in item, false);
  }
});

test('GET /api/inventory returns 403 and warehouse location lookup never queries warehouse_storage_zones', async () => {
  const invRoute = transpileLoad('api/inventory/route.ts', {
    '../../lib/permissions': { hasPermission: () => true },
    '../../lib/server/ftmRequestAuth': fleetManagerAuthMock,
  });
  const res = await invRoute.GET(new Request('https://ftm.localhost/api/inventory'));
  assert.equal(res.status, 403);

  let zonesQueried = 0;
  const apiClient = transpileLoad('lib/server/supplyChainApiClient.ts', {
    'server-only': {},
    './ftmSupabase': {
      createFtmSupplyChainClient: () => {
        zonesQueried++;
        return {};
      },
    },
  });
  const zoneRes = await apiClient.fetchSupplyChainWarehouseLocations();
  assert.deepEqual(zoneRes.warehouses, []);
  assert.equal(zonesQueried, 0);
});

test('Supply Management UI source contains no confidential Supply Chain inventory/pricing/supplier/PO leaks', () => {
  const fvmSuppliesPage = fs.readFileSync(path.resolve(ftmRoot, '(pages)/fvm/supplies/page.tsx'), 'utf8');
  assert.doesNotMatch(fvmSuppliesPage, /purchase_price|official_supplier|warehouse_storage_zone|quarantine_stock|Total inventory value|Unit price/);

  const detailModal = fs.readFileSync(path.resolve(ftmRoot, '(pages)/fvm/supplies/components/SupplyRequestDetailModal.tsx'), 'utf8');
  assert.doesNotMatch(detailModal, /linked_po_number|admin_notes/);

  const requestsPanel = fs.readFileSync(path.resolve(ftmRoot, '(pages)/fvm/supplies/components/SupplyRequestsPanel.tsx'), 'utf8');
  assert.doesNotMatch(requestsPanel, /linked_po_number|admin_notes/);

  const supplyOps = fs.readFileSync(path.resolve(ftmRoot, '(pages)/supply-operations/SupplyOperationsWorkspace.tsx'), 'utf8');
  assert.doesNotMatch(supplyOps, /Warehouse stock snapshot|current_stock|quarantine_stock|minimum_stock/);

  const form = fs.readFileSync(path.resolve(ftmRoot, '(pages)/ftm/request-portal/components/DeliveryRequestForm.tsx'), 'utf8');
  assert.doesNotMatch(form, /\/api\/delivery-portal\/catalog|Warehouse stock:/);

  const selector = fs.readFileSync(path.resolve(ftmRoot, '(pages)/ftm/request-portal/components/SupplyRequestSelector.tsx'), 'utf8');
  assert.doesNotMatch(selector, /Warehouse Stock:|Supply Chain Admin Notes/);

  const backupRoute = fs.readFileSync(path.resolve(ftmRoot, 'api/system-backup/export/route.ts'), 'utf8');
  assert.doesNotMatch(backupRoute, /"inventory_items"/);
});
