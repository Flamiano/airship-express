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
      jsx: ts.JsxEmit.ReactJSX,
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

const clientMocks = {
  'server-only': {},
  './ftmSupabase': {
    createFtmSupplyChainClient: () => {
      throw new Error('Supply Chain readonly client stubbed out in unit test');
    },
  },
};

test('Supply Chain owns delivery submission and the old incoming page redirects to the request portal', async () => {
  const page=fs.readFileSync(path.resolve(ftmRoot,'(pages)/vrds/incoming-requests/page.tsx'),'utf8');
  assert.match(page,/redirect\("\/ftm\/request-portal"\)/);
  const nav=fs.readFileSync(path.resolve(ftmRoot,'components/global/ftmNavConfig.ts'),'utf8');
  assert.doesNotMatch(nav,/Incoming Delivery Requests/);
  const client=fs.readFileSync(path.resolve(ftmRoot,'lib/server/supplyChainApiClient.ts'),'utf8');
  assert.match(client,/import "server-only"/);
  assert.doesNotMatch(client,/warehousing\/fleet\/delivery-request/);
  const intake=transpileLoad('api/transportation-requests/route.ts',clientMocks);
  assert.equal(intake.POST,undefined);
  const portal=fs.readFileSync(path.resolve(ftmRoot,'(pages)/ftm/request-portal/components/DeliveryRequestForm.tsx'),'utf8');
  assert.match(portal,/SupplyRequestSelector/);
  assert.match(portal,/Supply \/ Item \*/);
  assert.match(portal,/sc_request_id: selectedSupplyRequest/);
});

test('Stage 1 fetchApprovedSupplyChainRequests parses grouped Supply Chain payload with x-api-key', async () => {
  const prevBase = process.env.SC_FLEET_API_BASE_URL;
  const prevKey = process.env.SC_FLEET_API_KEY;
  const origFetch = globalThis.fetch;

  process.env.SC_FLEET_API_BASE_URL = 'https://sc.example.test';
  process.env.SC_FLEET_API_KEY = 'test-fleet-api-key';

  let capturedUrl = '';
  let capturedHeaders = {};
  globalThis.fetch = async (url, opts) => {
    capturedUrl = String(url);
    capturedHeaders = opts?.headers || {};
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        count: 1,
        data: [
          {
            request_id: '11111111-1111-4111-8111-111111111111',
            request_number: 'PR-2026-0042',
            status: 'Approved',
            department: 'Operations',
            branch: 'Makati Hub',
            delivery_location: 'Makati Receiving Bay',
            requested_by: 'Kimberly Ganace',
            priority: 'High',
            needed_by_date: '2026-12-18',
            purpose: 'Branch Replenishment',
            items: [
              {
                item_id: 'item-uuid-1',
                item_code: 'SKU-TAPE-01',
                item_name: 'Packing Tape',
                unit: 'roll',
                category: 'Packaging',
                requested_qty: 20,
                issued_qty: 5,
                remaining_qty: 15,
                in_stock: 100,
                available_to_issue: 15,
              },
            ],
          },
        ],
      }),
    };
  };

  try {
    const apiClient = transpileLoad('lib/server/supplyChainApiClient.ts', clientMocks);
    const result = await apiClient.fetchApprovedSupplyChainRequests('Packing');
    assert.equal(result.ok, true);
    assert.equal(result.apiConfigured, true);
    assert.equal(capturedUrl, 'https://sc.example.test/api/warehousing/fleet/approved-requests?q=Packing');
    assert.equal(capturedHeaders['x-api-key'], 'test-fleet-api-key');
    assert.equal(result.requests.length, 1);
    assert.equal(result.requests[0].request_number, 'PR-2026-0042');
    assert.equal(result.requests[0].department, 'Operations');
    assert.equal(result.requests[0].branch, 'Makati Hub');
    assert.equal(result.requests[0].delivery_location, 'Makati Receiving Bay');
    assert.equal(result.requests[0].items[0].item_id, 'item-uuid-1');
    assert.equal(result.requests[0].items[0].available_to_issue, 15);
  } finally {
    globalThis.fetch = origFetch;
    process.env.SC_FLEET_API_BASE_URL = prevBase;
    process.env.SC_FLEET_API_KEY = prevKey;
  }
});

test('Stage 3 ("On the Way" / "Picked Up"), Stage 4 ("Completed"), and Cancel post to /api/warehousing/fleet/status', async () => {
  const prevBase = process.env.SC_FLEET_API_BASE_URL;
  const prevKey = process.env.SC_FLEET_API_KEY;
  const origFetch = globalThis.fetch;

  process.env.SC_FLEET_API_BASE_URL = 'https://sc.example.test';
  process.env.SC_FLEET_API_KEY = 'test-fleet-api-key';

  const calls = [];
  globalThis.fetch = async (url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push({ url: String(url), headers: opts.headers, body });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        stock_changed: body.status === 'On the Way' || body.status === 'Picked Up',
        data: {
          request_id: body.request_id,
          request_number: body.request_number,
          delivery_status: body.status === 'Completed' ? 'Released' : body.status,
        },
      }),
    };
  };

  try {
    const apiClient = transpileLoad('lib/server/supplyChainApiClient.ts', clientMocks);
    const items = [
      {
        sc_item_id: 'item-uuid-1',
        sc_purchase_request_id: '11111111-1111-4111-8111-111111111111',
        sc_request_number: 'PR-2026-0042',
        sc_item_code: 'SKU-TAPE-01',
        item_name: 'Packing Tape',
      },
    ];

    const step3 = await apiClient.pushSupplyChainItemStatusUpdates({
      request_reference: 'FLT-2026-001',
      fleet_delivery_id: 'FLT-2026-001',
      trip_id: 'TRIP-FLT-2026-001',
      target_status: 'On the Way',
      driver_name: 'Juan Dela Cruz',
      performed_by: 'Fleet Manager',
      items,
      remarks: 'Picked up from warehouse',
    });
    assert.equal(step3.results[0].ok, true);
    assert.equal(step3.results[0].reported_status, 'On the Way');
    assert.equal(calls[0].url, 'https://sc.example.test/api/warehousing/fleet/status');
    assert.equal(calls[0].headers['x-api-key'], 'test-fleet-api-key');
    assert.equal(calls[0].body.status, 'On the Way');
    assert.equal(calls[0].body.fleet_delivery_id, 'FLT-2026-001');
    assert.equal(calls[0].body.request_number, 'PR-2026-0042');
    assert.equal(calls[0].body.items[0].item_id, 'item-uuid-1');

    const step4 = await apiClient.pushSupplyChainItemStatusUpdates({
      request_reference: 'FLT-2026-001',
      fleet_delivery_id: 'FLT-2026-001',
      trip_id: 'TRIP-FLT-2026-001',
      target_status: 'Completed',
      driver_name: 'Juan Dela Cruz',
      performed_by: 'Juan Dela Cruz',
      items,
      remarks: 'Delivered to branch receiver',
    });
    assert.equal(step4.results[0].ok, true);
    assert.equal(step4.results[0].reported_status, 'Released');
    assert.equal(calls[1].body.status, 'Completed');
  } finally {
    globalThis.fetch = origFetch;
    process.env.SC_FLEET_API_BASE_URL = prevBase;
    process.env.SC_FLEET_API_KEY = prevKey;
  }
});
async function withStatusResponse(reply, run) {
  const previous={base:process.env.SC_FLEET_API_BASE_URL,key:process.env.SC_FLEET_API_KEY,fetch:globalThis.fetch};
  process.env.SC_FLEET_API_BASE_URL='https://sc.example.test';process.env.SC_FLEET_API_KEY='fixture-key';
  const calls=[];
  globalThis.fetch=async(url,options)=>{calls.push(JSON.parse(options.body));return {ok:reply.http!==500,status:reply.http||200,json:async()=>reply.body};};
  try {await run(transpileLoad('lib/server/supplyChainApiClient.ts',clientMocks),calls);} finally {
    globalThis.fetch=previous.fetch;
    if(previous.base===undefined)delete process.env.SC_FLEET_API_BASE_URL;else process.env.SC_FLEET_API_BASE_URL=previous.base;
    if(previous.key===undefined)delete process.env.SC_FLEET_API_KEY;else process.env.SC_FLEET_API_KEY=previous.key;
  }
}
const statusFixture={request_reference:'FD-FIXTURE',fleet_delivery_id:'FD-FIXTURE',trip_id:'TRIP-FIXTURE',target_status:'Completed',items:[{sc_item_id:'line-a',sc_request_number:'PR-FIXTURE',item_name:'Fixture item'}],remarks:'Fixture test'};

test('completion uses line-item Released status even when the PR response says Completed',async()=>{
  await withStatusResponse({body:{success:true,stock_changed:false,data:{status:'Completed',delivery_status:'Completed',items:[{id:'line-a',status:'Released',is_released:true}]}}},async(api,calls)=>{
    const r=await api.pushSupplyChainItemStatusUpdates(statusFixture);
    assert.equal(r.results[0].ok,true);assert.equal(r.results[0].reported_status,'Released');assert.equal(r.results[0].stock_changed,false);
    assert.equal(calls[0].fleet_delivery_id,'FD-FIXTURE');assert.deepEqual(calls[0].items,[{item_id:'line-a'}]);
  });
});

test('empty acknowledgements, HTTP failures and completion stock changes never report success',async()=>{
  for(const reply of [{body:{}},{http:500,body:{success:true,results:[{item_id:'line-a',ok:true}]}},{body:{success:true,stock_changed:true}}]){
    await withStatusResponse(reply,async(api)=>{const r=await api.pushSupplyChainItemStatusUpdates(statusFixture);assert.equal(r.results[0].ok,false);assert(r.results[0].error_message);});
  }
});

test('partial Supply Chain item results preserve failures and exact item IDs',async()=>{
  await withStatusResponse({body:{success:true,results:[{item_id:'line-a',ok:true,status:'Released'},{item_id:'line-b',ok:false,error:'Not picked up'}]}},async(api)=>{
    const r=await api.pushSupplyChainItemStatusUpdates({...statusFixture,items:[...statusFixture.items,{sc_item_id:'line-b',sc_request_number:'PR-FIXTURE',item_name:'Second item'},{sc_item_id:'line-c',sc_request_number:'PR-FIXTURE',item_name:'Missing acknowledgement'}]});
    assert.deepEqual(r.results.map(i=>[i.sc_item_id,i.ok]),[['line-a',true],['line-b',false],['line-c',false]]);
  });
});

test('dispatch retries keep the fleet reference and record already-deducted acknowledgements',async()=>{
  await withStatusResponse({body:{success:true,already_deducted:true,data:{delivery_status:'Picked Up'}}},async(api,calls)=>{
    const request={...statusFixture,target_status:'Picked Up'};
    const first=await api.pushSupplyChainItemStatusUpdates(request),retry=await api.pushSupplyChainItemStatusUpdates(request);
    assert.equal(first.results[0].sync_result,'already_synced');assert.equal(retry.results[0].already_deducted,true);assert.deepEqual(calls[0],calls[1]);
  });
});

test('approved dropdown never invents availability and retains only stocked line items',()=>{
  const api=transpileLoad('lib/server/supplyChainApiClient.ts',clientMocks);
  const result=api.parseApprovedRequestsApiPayload({success:true,data:[{request_id:'pr-a',request_number:'PR-A',items:[{item_id:'available',quantity:5,available_to_issue:2},{item_id:'unknown',quantity:5},{item_id:'empty',quantity:2,available_to_issue:0}]}]});
  assert.deepEqual(result[0].items.map(i=>i.item_id),['available']);assert.equal(result[0].items[0].available_to_issue,2);
});
test('approved department requests use one hierarchical Supply / Item picker with a detail modal',()=>{
  const form=fs.readFileSync(path.resolve(ftmRoot,'(pages)/ftm/request-portal/components/DeliveryRequestForm.tsx'),'utf8');
  const picker=fs.readFileSync(path.resolve(ftmRoot,'(pages)/ftm/request-portal/components/SupplyRequestSelector.tsx'),'utf8');
  assert.match(form,/Supply \/ Item \*/);
  assert.match(form,/SupplyRequestSelector requests=\{supplyRequests\}/);
  assert.match(form,/sc_request_id: selectedSupplyRequest\?\.request_id/);
  assert.match(picker,/Department/);assert.match(picker,/Request status/);assert.match(picker,/View Supply Request/);assert.match(picker,/aria-modal="true"/);assert.match(picker,/available_to_issue/);
  assert.doesNotMatch(form,/aria-label=\{`Supply for item/);
});
