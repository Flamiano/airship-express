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

function createInMemoryServiceClient(initialBookings = []) {
  const tables = {
    bookings: initialBookings.map((row) => ({ ...row })),
    couriers: [{ id: 'courier-airship', name: 'Airship Express', is_active: true }],
    users: [],
    notifications: [],
  };

  function makeQuery(tableName) {
    const state = {
      filters: [],
      inFilters: [],
      mode: 'select',
      payload: null,
      orderField: null,
      orderAsc: true,
      limitCount: null,
    };

    const run = async () => {
      const list = tables[tableName] || (tables[tableName] = []);
      if (state.mode === 'insert') {
        const items = Array.isArray(state.payload) ? state.payload : [state.payload];
        const inserted = items.map((item) => {
          if (tableName === 'bookings' && item.idempotency_key) {
            const dup = list.find((b) => b.idempotency_key === item.idempotency_key);
            if (dup) {
              return { __dupError: 'duplicate key value violates unique constraint (23505)' };
            }
          }
          const row = {
            id: item.id || `row-${list.length + 1}`,
            created_at: item.created_at || new Date().toISOString(),
            updated_at: item.updated_at || new Date().toISOString(),
            ...item,
          };
          list.push(row);
          return row;
        });
        const dup = inserted.find((r) => r.__dupError);
        if (dup) {
          return { data: null, error: { message: dup.__dupError } };
        }
        return { data: Array.isArray(state.payload) ? inserted : inserted[0], error: null };
      }

      const matches = (row) => {
        for (const [k, v] of state.filters) {
          if (row[k] !== v) return false;
        }
        for (const [k, arr] of state.inFilters) {
          if (!arr.includes(row[k])) return false;
        }
        return true;
      };

      if (state.mode === 'update') {
        let updatedRow = null;
        for (const row of list) {
          if (matches(row)) {
            Object.assign(row, state.payload);
            updatedRow = { ...row };
          }
        }
        return updatedRow
          ? { data: updatedRow, error: null }
          : { data: null, error: { message: 'Record missing' } };
      }

      let rows = list.filter(matches).map((r) => ({ ...r }));
      if (state.orderField) {
        rows.sort((a, b) => {
          const av = String(a[state.orderField] || '');
          const bv = String(b[state.orderField] || '');
          return state.orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }
      if (state.limitCount !== null) {
        rows = rows.slice(0, state.limitCount);
      }
      return { data: rows, error: null };
    };

    const chain = {
      select() { return chain; },
      eq(col, val) { state.filters.push([col, val]); return chain; },
      in(col, vals) { state.inFilters.push([col, vals]); return chain; },
      or() { return chain; },
      order(col, opts = {}) {
        state.orderField = col;
        state.orderAsc = opts.ascending !== false;
        return chain;
      },
      limit(n) { state.limitCount = n; return chain; },
      range(from, to) { state.limitCount = to - from + 1; return chain; },
      insert(payload) { state.mode = 'insert'; state.payload = payload; return chain; },
      update(payload) { state.mode = 'update'; state.payload = payload; return chain; },
      async single() {
        const res = await run();
        if (res.error) return res;
        const row = Array.isArray(res.data) ? res.data[0] : res.data;
        return row ? { data: row, error: null } : { data: null, error: { message: 'Not found' } };
      },
      async maybeSingle() {
        const res = await run();
        if (res.error) return res;
        const row = Array.isArray(res.data) ? res.data[0] ?? null : res.data ?? null;
        return { data: row, error: null };
      },
      then(resolve, reject) {
        return run().then(resolve, reject);
      },
    };
    return chain;
  }

  return {
    tables,
    from(name) { return makeQuery(name); },
    storage: {
      listBuckets: async () => ({ data: [{ name: 'ftm-transport-attachments' }], error: null }),
      from: () => ({
        upload: async () => ({ error: null }),
        createSignedUrl: async (p) => ({ data: { signedUrl: `https://signed.local/${p}` }, error: null }),
        remove: async () => ({ error: null }),
      }),
    },
  };
}

const mocks = {
  'server-only': {},
  './ftmSupabase': {
    createFtmSupplyChainClient: () => {
      throw new Error('Supply Chain readonly client stubbed');
    },
    createFtmAuthClient: () => {
      throw new Error('Auth client stubbed');
    },
    createFtmServiceClient: () => null,
  },
  './supplyChainApiClient': {
    fetchSupplyChainItemsCatalog: async () => ({ items: [], source: 'supply_chain_api', apiConfigured: false, warnings: [] }),
    fetchSupplyChainWarehouseLocations: async () => ({ warehouses: [], warnings: [] }),
    fetchApprovedSupplyChainRequests: async () => ({ requests: [], ok: true, source: 'supply_chain_api', apiConfigured: false, error: null, warnings: [] }),
    pushSupplyChainItemStatusUpdates: async () => ({ endpoint: 'stub', results: [] }),
  },
};

test('Delivery Portal routes and security exemptions are in place', () => {
  const loginPage = path.resolve(ftmRoot, '(pages)/ftm/request-login/page.tsx');
  const portalPage = path.resolve(ftmRoot, '(pages)/ftm/request-portal/page.tsx');
  assert.equal(fs.existsSync(loginPage), true, '/ftm/request-login page must exist');
  assert.equal(fs.existsSync(portalPage), true, '/ftm/request-portal page must exist');

  const secProvider = fs.readFileSync(
    path.resolve(ftmRoot, 'components/providers/FtmSecurityProvider.tsx'),
    'utf8'
  );
  assert.match(secProvider, /\/ftm\/request-login/);
  assert.match(secProvider, /\/ftm\/request-portal/);
});

test('Department data isolation blocks cross-department access', () => {
  const mod = transpileLoad('lib/server/ftmIncomingTransport.ts', mocks);
  const opsUser = {
    id: 'user-ops-1',
    email: 'ops@airship.local',
    full_name: 'Ops Coordinator',
    phone: '09171112222',
    role: 'department_requester',
    department_id: 'dept-ops',
    department_name: 'Operations',
    job_position: 'Coordinator',
    is_supply_chain_department: false,
  };
  const adminUser = {
    id: 'user-admin-1',
    email: 'adm@airship.local',
    full_name: 'Admin Officer',
    phone: '09173334444',
    role: 'department_requester',
    department_id: 'dept-admin',
    department_name: 'Administration',
    job_position: 'Officer',
    is_supply_chain_department: false,
  };
  const opsReq = {
    department_id: 'dept-ops',
    requesting_department: 'Operations',
    requester_user_id: 'user-ops-1',
  };

  assert.equal(mod.assertDepartmentCanAccessRequest(opsUser, opsReq), true);
  assert.equal(mod.assertDepartmentCanAccessRequest(adminUser, opsReq), false);

  // Even without department_id on legacy record, department_name must match
  assert.equal(
    mod.assertDepartmentCanAccessRequest(
      { ...adminUser, department_id: null },
      { ...opsReq, department_id: null }
    ),
    false
  );
  assert.equal(
    mod.assertDepartmentCanAccessRequest(
      { ...opsUser, department_id: null },
      { ...opsReq, department_id: null }
    ),
    true
  );
});

test('Portal submission enforces FTM-only restrictions, SC dedup, clarification & no-auto-assign approval', async () => {
  const mod = transpileLoad('lib/server/ftmIncomingTransport.ts', mocks);

  const existingScEnvelope = {
    version: 1,
    request_reference: 'SC-PR-2026-009',
    fleet_delivery_id: 'FD-SC-009',
    sc_request_id: 'sc-pr-uuid-009',
    sc_request_number: 'PR-2026-009',
    source_system: 'SUPPLY_CHAIN',
    requesting_department: 'Supply Chain',
    requester_name: 'SC Officer',
    requester_contact_number: '09170000000',
    requester_email: null,
    request_date: '2026-12-14T00:00:00.000Z',
    request_priority: 'Normal',
    requested_delivery_date: '2026-12-20',
    preferred_delivery_time: '',
    purpose_of_transportation: 'Supply Delivery',
    pickup_location_name: 'Main Warehouse',
    pickup_complete_address: 'Manila Port',
    pickup_contact_person: 'Warehouse Lead',
    pickup_contact_number: '09171111111',
    pickup_instructions: '',
    destination_branch: 'Pasig Branch',
    delivery_complete_address: 'Pasig',
    recipient_name: 'Branch Head',
    recipient_contact_number: '09172222222',
    delivery_instructions: '',
    items: [],
    preferred_vehicle_type: '',
    estimated_total_weight_kg: 10,
    total_items_packages: 1,
    special_vehicle_requirements: '',
    loading_assistance_required: false,
    unloading_assistance_required: false,
    attachments: [],
    requester_confirmed: true,
    requester_confirmed_at: '2026-12-14T00:00:00.000Z',
    additional_remarks: '',
    status: 'pending_review',
    reviewed_by: null,
    reviewed_by_name: null,
    reviewed_at: null,
    review_remarks: null,
    rejection_reason: null,
    assigned_vehicle_id: null,
    assigned_vehicle_plate: null,
    assigned_driver_id: null,
    assigned_driver_name: null,
    route_plan_id: null,
    booking_id: 'SC-PR-2026-009',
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
  };

  const db = createInMemoryServiceClient([
    {
      id: 'SC-PR-2026-009',
      booking_type: 'Supply Chain Transport',
      idempotency_key: 'sc-pr-2026-009',
      special_instructions: JSON.stringify({
        __ftm_sc_transport_v1: true,
        data: existingScEnvelope,
      }),
    },
  ]);

  const opsUser = {
    id: 'user-ops-1',
    email: 'ops@airship.local',
    full_name: 'Ops User',
    phone: '09171112222',
    role: 'department_requester',
    department_id: 'dept-ops',
    department_name: 'Operations',
    job_position: 'Supervisor',
    is_supply_chain_department: false,
  };
  const scUser = {
    id: 'user-sc-1',
    email: 'sc@airship.local',
    full_name: 'SC User',
    phone: '09173334444',
    role: 'department_requester',
    department_id: 'dept-sc',
    department_name: 'Supply Chain',
    job_position: 'Planner',
    is_supply_chain_department: true,
  };
  const otherDeptUser = {
    id: 'user-admin-1',
    email: 'admin-dept@airship.local',
    full_name: 'Admin Dept User',
    phone: '09175556666',
    role: 'department_requester',
    department_id: 'dept-admin',
    department_name: 'Administration',
    job_position: 'Lead',
    is_supply_chain_department: false,
  };

  const validPayload = {
    request_type: 'interdepartmental_transfer',
    origin_department: 'Operations',
    receiving_department: 'Administration',
    requester_name: 'Ops User',
    requester_contact_number: '09171112222',
    request_priority: 'High',
    requested_delivery_date: '2026-12-22',
    preferred_delivery_time: 'Morning (08:00 - 12:00)',
    purpose_of_transportation: 'Inter-office scanner & printer transfer',
    pickup_location_name: 'Manila Operations Hub',
    pickup_complete_address: '100 Binondo St, Manila',
    pickup_contact_person: 'Ops Desk',
    pickup_contact_number: '09171112222',
    delivery_destinations: [
      {
        id: 'stop-1',
        name: 'Pasig Admin Office',
        address: 'Pasig Boulevard, Pasig City',
        recipient_name: 'Admin Desk',
        recipient_contact_number: '09175556666',
      },
      {
        id: 'stop-2',
        name: 'Makati Annex',
        address: 'Ayala Ave, Makati',
        recipient_name: 'Makati Guard',
        recipient_contact_number: '09178889999',
      },
    ],
    items: [
      {
        item_name: 'Thermal Label Printer',
        item_category: 'Equipment',
        item_description: 'Zebra ZD421',
        quantity: 2,
        unit_of_measurement: 'Units',
        total_weight_kg: 6,
        handling_requirements: ['Fragile'],
      },
    ],
  };

  // 1. Reject attempts to inject FTM-only fields from portal
  await assert.rejects(
    () => mod.createDepartmentPortalDeliveryRequest(db, opsUser, { ...validPayload, assigned_vehicle_id: 'veh-1' }),
    (err) => err.statusCode === 400
  );

  // 2. Reject Supply Chain duplicate reference cleanly without triggering Stage 2
  await assert.rejects(
    () =>
      mod.createDepartmentPortalDeliveryRequest(db, scUser, {
        ...validPayload,
        external_reference: 'PR-2026-009',
      }),
    (err) => err.statusCode === 409 && err.details?.already_linked_supply_chain === true
  );

  // 3. Create valid multi-destination Department Portal request
  const created = await mod.createDepartmentPortalDeliveryRequest(db, opsUser, {
    ...validPayload,
    idempotency_key: 'portal-ops-unique-1',
  });
  assert.equal(created.source_system, 'DEPARTMENT_PORTAL');
  assert.equal(created.status, 'pending_review');
  assert.equal(created.delivery_destinations.length, 2);
  assert.equal(created.assigned_vehicle_id, null);
  assert.equal(created.assigned_driver_id, null);

  // 4. Reject duplicate idempotency_key
  const replay = await mod.createDepartmentPortalDeliveryRequest(db, opsUser, { ...validPayload, idempotency_key: 'portal-ops-unique-1' });
  assert.equal(replay.id, created.id);
  await assert.rejects(() => mod.createDepartmentPortalDeliveryRequest(db, opsUser, { ...validPayload, idempotency_key: "portal-ops-unique-1", purpose_of_transportation: "Changed details" }), (err) => err.statusCode === 409);

  // 5. FTM Manager requests clarification -> other department blocked -> Ops responds -> FTM approves (no auto-assign!)
  const managerCtx = {
    serviceClient: db,
    user: { id: 'ftm-mgr-1', email: 'fm@airship.local' },
    profile: { full_name: 'Fleet Manager', role: 'fleet_manager' },
  };

  const clarified = await mod.requestClarificationOnTransportationRequest(
    managerCtx,
    created.request_reference,
    'Confirm gate clearance hours at Makati Annex'
  );
  assert.equal(clarified.status, 'clarification_requested');

  await assert.rejects(
    () =>
      mod.respondToClarificationFromPortal(
        db,
        otherDeptUser,
        created.request_reference,
        'Unauthorized reply'
      ),
    (err) => err.statusCode === 403
  );

  const answered = await mod.respondToClarificationFromPortal(
    db,
    opsUser,
    created.request_reference,
    'Gate 2 open 08:00-17:00, contact Makati Guard.'
  );
  assert.equal(answered.status, 'pending_review');

  const approved = await mod.reviewTransportationRequest(
    managerCtx,
    created.request_reference,
    'approve',
    'Verified details, ready for FTM scheduling'
  );
  assert.equal(approved.status, 'approved');
  assert.equal(approved.assigned_vehicle_id, null);
  assert.equal(approved.assigned_driver_id, null);
  assert.equal(approved.route_plan_id, null);
  assert.equal(approved.trip_id, null);

  // 6. Post-approval cancellation from requester portal must be blocked (409)
  await assert.rejects(
    () => mod.cancelDepartmentPortalRequest(db, opsUser, created.request_reference, 'No longer needed'),
    (err) => err.statusCode === 409
  );
});


test('portal authorization ignores editable metadata and requires active registered departments', async () => {
  const mod = transpileLoad('lib/server/ftmDepartmentPortalAuth.ts', mocks);
  const db = createInMemoryServiceClient();
  db.tables.ftm_departments = [{id:'ops', name:'Operations', is_active:true}, {id:'wh', name:'Warehousing', is_active:true}];
  db.tables.users.push({id:'u1',role:'customer',is_active:true,department_id:'ops'});
  const attacker = {id:'u1', email:'test@example.com', user_metadata:{role:'department_requester',can_access_delivery_portal:true,department_name:'Administration'},app_metadata:{}};
  assert.equal((await mod.resolveDepartmentPortalUser(db,attacker)).ok,false);
  db.tables.users[0].role='department_requester';
  const trusted=await mod.resolveDepartmentPortalUser(db,attacker);
  assert.equal(trusted.ok,true);
  assert.equal(trusted.user.department_name,'Operations');
  db.tables.ftm_departments[0].is_active=false;
  assert.equal((await mod.resolveDepartmentPortalUser(db,attacker)).ok,false);
  db.tables.users[0].department_id='missing';
  assert.equal((await mod.resolveDepartmentPortalUser(db,attacker)).ok,false);
  db.tables.users[0].department_id='wh';
  assert.equal((await mod.resolveDepartmentPortalUser(db,attacker)).user.is_supply_chain_department,false);
});

test('origin checks support the FTM proxy and reject cross-origin updates', () => {
  const {hasValidPortalOrigin} = transpileLoad('lib/server/ftmDepartmentPortalAuth.ts', mocks);
  assert.equal(hasValidPortalOrigin(new Request('https://localhost:3000/api/delivery-portal/auth',{headers:{host:'ftm.localhost:3000',origin:'https://ftm.localhost:3000'}})),true);
  assert.equal(hasValidPortalOrigin(new Request('https://localhost:3000/api/delivery-portal/auth',{headers:{host:'ftm.localhost:3000',origin:'https://sc.localhost:3000'}})),false);
});


test('department requesters cannot enter fleet APIs using editable role metadata', async () => {
  const db=createInMemoryServiceClient();
  db.tables.users.push({id:'requester',role:'department_requester',full_name:'Requester'});
  const authMod=transpileLoad('lib/server/ftmRequestAuth.ts', {...mocks,'./ftmSupabase':{createFtmServiceClient:()=>db,createFtmAuthClient:()=>({auth:{getUser:async()=>({data:{user:{id:'requester',email:'test@example.com',user_metadata:{role:'admin'},app_metadata:{},created_at:'2026-12-15'}},error:null})}})}});
  const result=await authMod.authenticateFtmRequest(new Request('https://ftm.localhost/api/transportation-requests',{headers:{authorization:'Bearer test'}}));
  assert.equal(result.response.status,403);
  db.tables.users[0].role = "customer";
  const customer = await authMod.authenticateFtmRequest(new Request("https://ftm.localhost/api/transportation-requests", { headers: { authorization: "Bearer test" } }));
  assert.equal(customer.response.status,403);
});


test('new portal data access stays closed until its database isolation migration exists', async () => {
  const db=createInMemoryServiceClient();
  db.tables.users.push({id:'requester',role:'department_requester',department_id:'ops',is_active:true});
  db.tables.ftm_departments=[{id:'ops',name:'Operations',is_active:true}];
  db.rpc=async()=>({error:{code:'PGRST202',message:'Function not found'}});
  const mod=transpileLoad('lib/server/ftmDepartmentPortalAuth.ts',{...mocks,'./ftmSupabase':{createFtmServiceClient:()=>db,createFtmAuthClient:()=>({auth:{getUser:async()=>({data:{user:{id:'requester',email:'test@example.com',user_metadata:{},app_metadata:{}}},error:null})}})}});
  const result=await mod.authenticateDepartmentPortalRequest(new Request('https://ftm.localhost/api/delivery-portal/requests',{headers:{authorization:'Bearer test'}}));
  assert.equal(result.response.status,503);
  db.rpc=async()=>({data:false,error:null});
  const ready=await mod.authenticateDepartmentPortalRequest(new Request('https://ftm.localhost/api/delivery-portal/requests',{headers:{authorization:'Bearer test'}}));
  assert.equal(ready.context.user.department_name,'Operations');
});
test('retry recovers failed pickup before completion and skips completion if pickup still fails', async () => {
  for (const failPickup of [false,true]) {
    const calls=[];
    const mod=transpileLoad('lib/server/ftmIncomingTransport.ts',{...mocks,'./supplyChainApiClient':{...mocks['./supplyChainApiClient'],pushSupplyChainItemStatusUpdates:async input=>{calls.push(input.target_status);return {endpoint:'https://sc.example.test/api/warehousing/fleet/status',results:input.items.map(item=>({sc_item_id:item.sc_item_id,ok:!(failPickup&&input.target_status==='On the Way'),sync_result:failPickup&&input.target_status==='On the Way'?'failed':'success',http_status:failPickup?503:200,reported_status:failPickup?null:input.target_status==='Completed'?'Released':input.target_status,error_message:failPickup?'Unavailable':null}))}}}});
    const db=createInMemoryServiceClient();
    const user={id:'ops',email:'ops@example.com',full_name:'Ops',phone:'09171234567',role:'department_requester',department_id:'ops-dept',department_name:'Operations',is_supply_chain_department:false};
    const created=await mod.createDepartmentPortalDeliveryRequest(db,user,{request_type:'company_supplies',requested_delivery_date:'2026-12-25',purpose_of_transportation:'Retry fixture',pickup_location_name:'Warehouse',pickup_complete_address:'Manila',pickup_contact_person:'Sender',pickup_contact_number:'09171234567',destination_branch:'Branch',delivery_complete_address:'Pasig',recipient_name:'Receiver',recipient_contact_number:'09171234567',items:[{item_name:'Fixture',quantity:1}]});
    const row=db.tables.bookings.find(b=>b.id===created.id),envelope=JSON.parse(row.special_instructions);
    envelope.data.source_system='SUPPLY_CHAIN';envelope.data.status='completed';envelope.data.items[0].ftm_item_status='delivered';envelope.data.items[0].sc_sync_status='sync_failed';envelope.data.items[0].sc_reported_status=null;row.special_instructions=JSON.stringify(envelope);
    const result=await mod.syncTransportationItems({serviceClient:db,user:{id:'manager',email:'manager@example.com'},profile:{full_name:'Manager'}},created.id,{action:'retry_sync'});
    assert.deepEqual(calls,failPickup?['On the Way']:['On the Way','Completed']);
    assert.equal(result.request.items[0].sc_sync_status,failPickup?'sync_failed':'synced_completed');
    assert.equal(result.request.items[0].sc_reported_status,failPickup?null:'Released');
  }
});
const portalCatalogFixtures = [
  {id:'catalog-paper',item_code:'SC-PAPER',item_name:'A4 Bond Paper',category:'Office Supplies',unit:'ream',description:'500 sheets',stock_on_hand:0,stock_status:'out-of-stock'},
  {id:'catalog-soap',item_code:'SC-SOAP',item_name:'Hand Soap',category:'Cleaning Supplies',unit:'bottle',description:'500 ml',stock_on_hand:25,stock_status:'available'},
];
function portalCatalogPayload(overrides={}) {
  return {idempotency_key:'catalog-test',request_type:'company_supplies',requester_name:'Operations Reviewer',requester_contact_number:'09171112222',requested_delivery_date:'2026-12-22',purpose_of_transportation:'Catalog delivery test',pickup_location_name:'Main Warehouse',pickup_complete_address:'Manila',pickup_contact_person:'Warehouse contact',pickup_contact_number:'09171112222',delivery_destinations:[{name:'Operations Office',address:'Pasig',recipient_name:'Department receiver',recipient_contact_number:'09173334444'}],items:portalCatalogFixtures.map((item,index)=>({catalog_item_id:item.id,item_name:'Forged name',item_category:'Forged category',unit_of_measurement:'Forged unit',quantity:index+2})),...overrides};
}
const portalCatalogUser={id:'catalog-requester',email:'operations@example.test',full_name:'Operations Reviewer',phone:'09171112222',role:'fleet_manager',department_id:'dept-ops',department_name:'Operations',is_supply_chain_department:false};

test('FTM uses fresh Supply Chain request data, retains source IDs, caps quantities and waits for Supply Chain submission',async()=>{
  const db=createInMemoryServiceClient();
  const source={request_id:'sc-pr-uuid',request_number:'PR-OPS-100',status:'Approved',department:'Finance',branch:'Finance HQ',delivery_location:'Makati',requested_by:'Finance Reviewer',requester_contact:'09175556666',priority:'High',needed_by_date:'2026-12-24',purpose:'Quarterly supplies',items:[{item_id:'sc-pr-line-1',catalog_item_id:'catalog-soap',item_code:'SC-SOAP',item_name:'Hand Soap',description:'500 ml bottle',unit:'bottle',category:'Cleaning',requested_qty:5,issued_qty:0,remaining_qty:5,available_to_issue:3,in_stock:12}]};
  let reads=0;
  const mod=transpileLoad('lib/server/ftmIncomingTransport.ts',{...mocks,'./supplyChainApiClient':{...mocks['./supplyChainApiClient'],fetchApprovedSupplyChainRequests:async(_q,id)=>{reads++;assert.equal(id,'sc-pr-uuid');return {ok:true,apiConfigured:true,requests:[source],warnings:[],error:null,source:'supply_chain_api'}}}});
  const payload=portalCatalogPayload({idempotency_key:'selected-pr-test',sc_request_id:source.request_id,sc_request_number:source.request_number,external_reference:source.request_number,items:[{sc_item_id:'sc-pr-line-1',catalog_item_id:'catalog-soap',item_name:'Forged item',item_category:'Forged category',unit_of_measurement:'pcs',quantity:3}]});
  const created=await mod.createDepartmentPortalDeliveryRequest(db,portalCatalogUser,payload);
  assert.equal(reads,1);assert.equal(created.status,'pending_review');assert.equal(created.delivery_submission_status,'pending');assert.equal(created.requesting_department,'Finance');assert.equal(created.sc_request_id,source.request_id);assert.equal(created.sc_request_number,source.request_number);assert.equal(created.external_reference,source.request_number);
  assert.equal(created.items[0].sc_item_id,'sc-pr-line-1');assert.equal(created.items[0].sc_purchase_request_id,source.request_id);assert.equal(created.items[0].sc_request_number,source.request_number);assert.equal(created.items[0].item_name,'Hand Soap');assert.equal(created.items[0].item_category,'Cleaning');assert.equal(created.items[0].unit_of_measurement,'bottle');assert.equal(created.items[0].quantity,3);assert.equal(created.items[0].available_quantity,3);
  assert.equal(created.assigned_vehicle_id,null);assert.equal(created.assigned_driver_id,null);
  await assert.rejects(()=>mod.createDepartmentPortalDeliveryRequest(db,{...portalCatalogUser,role:'department_requester'},{...payload,idempotency_key:'unauthorized-pr-test'}),error=>error.statusCode===403);
  const ownDeptMod=transpileLoad('lib/server/ftmIncomingTransport.ts',{...mocks,'./supplyChainApiClient':{...mocks['./supplyChainApiClient'],fetchApprovedSupplyChainRequests:async()=>({ok:true,apiConfigured:true,requests:[{...source,department:'Operations'}],warnings:[],error:null,source:'supply_chain_api'})}});
  const ownCreated=await ownDeptMod.createDepartmentPortalDeliveryRequest(createInMemoryServiceClient(),{...portalCatalogUser,role:'department_requester'},{...payload,idempotency_key:'own-dept-pr-test'});
  assert.equal(ownCreated.requesting_department,'Operations');
  const stale=transpileLoad('lib/server/ftmIncomingTransport.ts',{...mocks,'./supplyChainApiClient':{...mocks['./supplyChainApiClient'],fetchApprovedSupplyChainRequests:async()=>({ok:true,apiConfigured:true,requests:[],warnings:[],error:null,source:'supply_chain_api'})}});
  await assert.rejects(()=>stale.createDepartmentPortalDeliveryRequest(createInMemoryServiceClient(),portalCatalogUser,{...payload,idempotency_key:'stale-pr-test'}),error=>error.statusCode===409);
});

test('department catalog helper never queries or exposes full Supply Chain inventory', async () => {
  let touchedTables = 0;
  const catalogClient = {
    from() {
      touchedTables++;
      return {};
    },
  };
  const mod = transpileLoad('lib/server/ftmDepartmentSupplyCatalog.ts', {
    'server-only': {},
    './ftmSupabase': { createFtmSupplyChainClient: () => catalogClient },
  });
  const catalog = await mod.fetchDepartmentSupplyCatalog();
  assert.deepEqual(catalog, []);
  assert.equal(touchedTables, 0);
});

test('catalog endpoint authenticates first and blocks direct Supply Chain inventory browsing (403)', async () => {
  let allowed = false;
  const mod = transpileLoad('api/delivery-portal/catalog/route.ts', {
    '../../../lib/server/ftmDepartmentPortalAuth': {
      authenticateDepartmentPortalRequest: async () =>
        allowed ? { context: { user: portalCatalogUser } } : { response: new Response('{}', { status: 401 }) },
    },
  });
  assert.equal((await mod.GET(new Request('http://ftm.localhost/api/delivery-portal/catalog'))).status, 401);
  allowed = true;
  const response = await mod.GET(new Request('http://ftm.localhost/api/delivery-portal/catalog'));
  assert.equal(response.status, 403);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
});

test('portal rejects direct inventory catalog_item_id selection and accepts custom parcel transfers safely', async () => {
  const db = createInMemoryServiceClient();
  const mod = transpileLoad('lib/server/ftmIncomingTransport.ts', mocks);
  await assert.rejects(
    () => mod.createDepartmentPortalDeliveryRequest(db, portalCatalogUser, portalCatalogPayload()),
    (error) => error.statusCode === 400
  );
  assert.equal(db.tables.bookings.length, 0);

  const customPayload = portalCatalogPayload({
    request_type: 'business_parcel',
    items: [{ item_name: 'Legal Documents Box', item_category: 'Business Parcel', unit_of_measurement: 'boxes', quantity: 2 }],
  });
  const created = await mod.createDepartmentPortalDeliveryRequest(db, portalCatalogUser, customPayload);
  assert.equal(created.status, 'pending_review');
  assert.equal(created.items[0].in_stock, null);
  assert.equal(created.items[0].item_name, 'Legal Documents Box');
  const retry = await mod.createDepartmentPortalDeliveryRequest(db, portalCatalogUser, customPayload);
  assert.equal(retry.id, created.id);
  assert.equal(db.tables.bookings.length, 1);
});

test('portal rejects invalid custom quantities before saving', async () => {
  const db = createInMemoryServiceClient();
  const mod = transpileLoad('lib/server/ftmIncomingTransport.ts', mocks);
  for (const items of [[{ item_name: '', quantity: 1 }], [{ item_name: 'Parcel', quantity: 0 }], [{ item_name: 'Parcel', quantity: Infinity }]]) {
    await assert.rejects(
      () => mod.createDepartmentPortalDeliveryRequest(db, portalCatalogUser, portalCatalogPayload({ request_type: 'business_parcel', items })),
      (error) => error.statusCode === 400
    );
  }
  assert.equal(db.tables.bookings.length, 0);
});

test('supply-requests endpoint scopes non-SC requesters to own department and lets SC browse all official departments', async () => {
  const scUser = { id: 'sc-u1', email: 'sc@example.test', full_name: 'SC Dispatcher', phone: '09171111111', role: 'department_requester', department_id: 'dept-sc', department_name: 'Supply Chain & Inventory Management', job_position: 'Coordinator', is_supply_chain_department: true };
  const opsUser = { ...scUser, id: 'ops-u1', department_id: 'dept-ops', department_name: 'Freight Operations & Shipment Execution', is_supply_chain_department: false };
  let activeUser = opsUser;

  const samplePr = {
    request_id: 'sc-pr-101',
    request_number: 'PR-ADM-101',
    status: 'Approved',
    department: 'Administration',
    branch: 'Pasig HQ',
    delivery_location: 'Pasig Room 302',
    requested_by: 'Kimberly Ganace',
    requester_contact: '09172223333',
    priority: 'High',
    needed_by_date: '2026-12-28',
    purpose: 'Office equipment deployment',
    items: [
      { item_id: 'item-101-a', catalog_item_id: '68', item_code: 'SKU-LAPT', item_name: 'Laptop', description: 'Business laptop', unit: 'pcs', category: 'IT', requested_qty: 4, approved_qty: 3, issued_qty: 0, remaining_qty: 3, in_stock: 10, available_to_issue: 3 },
    ],
  };
  const opsPr = {
    request_id: 'sc-pr-202',
    request_number: 'PR-FOSE-202',
    status: 'Approved',
    department: 'Freight Operations & Shipment Execution',
    branch: 'Manila Hub',
    delivery_location: 'Manila Sorting Bay',
    requested_by: 'Ops Coordinator',
    requester_contact: '09173334444',
    priority: 'Normal',
    needed_by_date: '2026-12-28',
    purpose: 'Operations scanners',
    items: [
      { item_id: 'item-202-a', catalog_item_id: '69', item_code: 'SKU-SCAN', item_name: 'Barcode Scanner', description: 'Handheld scanner', unit: 'pcs', category: 'IT', requested_qty: 2, approved_qty: 2, issued_qty: 0, remaining_qty: 2, in_stock: 5, available_to_issue: 2 },
    ],
  };
  const pendingPr = {
    request_id: 'sc-pr-pend',
    request_number: 'PR-FIN-999',
    status: 'Pending',
    department: 'Finance',
    branch: 'Makati',
    delivery_location: 'Makati',
    requested_by: 'Finance User',
    items: [{ item_id: 'item-pend-1', item_name: 'Bond Paper', unit: 'ream', requested_qty: 5, approved_qty: 0, issued_qty: 0, remaining_qty: 0, in_stock: 20, available_to_issue: 0, eligible_for_transport: false, selectable_qty: 0, ineligible_reason: 'Pending Supply Chain approval — cannot be selected' }],
    eligible_for_transport: false,
    eligibility_reason: 'Pending Supply Chain approval — cannot be selected',
  };

  const db = createInMemoryServiceClient([
    {
      id: 'DR-EXISTING-1',
      booking_type: 'Department Delivery Request',
      idempotency_key: 'existing-1',
      special_instructions: JSON.stringify({
        __ftm_sc_transport_v1: true,
        data: {
          request_reference: 'DR-EXISTING-1',
          source_system: 'DEPARTMENT_PORTAL',
          status: 'pending_review',
          requesting_department: 'Administration',
          sc_request_id: 'sc-pr-101',
          sc_request_number: 'PR-ADM-101',
          items: [{ id: 'row-1', sc_item_id: 'item-101-a', sc_purchase_request_id: 'sc-pr-101', sc_request_number: 'PR-ADM-101', quantity: 2, ftm_item_status: 'pending' }],
          attachments: [],
          sync_logs: [],
          events: [],
        },
      }),
    },
  ]);
  db.tables.ftm_departments = [
    { id: 'd1', code: 'HRMS', name: 'Human Resource Management System (HRMS / HCM)', is_active: true },
    { id: 'd2', code: 'FMS', name: 'Financial Management System (Transaction Core)', is_active: true },
    { id: 'd3', code: 'SCIM', name: 'Supply Chain & Inventory Management', is_active: true },
    { id: 'd4', code: 'FTM', name: 'Fleet & Transportation Management', is_active: true },
    { id: 'd5', code: 'FOSE', name: 'Freight Operations & Shipment Execution', is_active: true },
    { id: 'd6', code: 'SPNC', name: 'Service Provider & Network Control', is_active: true },
    { id: 'd7', code: 'CRBC', name: 'Customer Relationship & Business Control', is_active: true },
  ];

  const mod = transpileLoad('api/delivery-portal/supply-requests/route.ts', {
    '../../../lib/server/ftmDepartmentPortalAuth': {
      authenticateDepartmentPortalRequest: async () => ({ context: { serviceClient: db, user: activeUser } }),
    },
    '../../../lib/server/ftmIncomingTransport': transpileLoad('lib/server/ftmIncomingTransport.ts', mocks),
    '../../../lib/server/supplyChainApiClient': {
      ...mocks['./supplyChainApiClient'],
      fetchApprovedSupplyChainRequests: async () => ({ ok: true, apiConfigured: false, source: 'supply_chain_readonly_bridge', requests: [samplePr, opsPr], warnings: [], error: null }),
      fetchSupplyChainReferenceRequests: async () => [pendingPr],
    },
  });

  const ownScopeRes = await mod.GET(new Request('https://ftm.localhost/api/delivery-portal/supply-requests?includeReference=true'));
  assert.equal(ownScopeRes.status, 200);
  const ownBody = await ownScopeRes.json();
  assert.equal(ownBody.scope, 'own_department');
  assert.deepEqual(ownBody.requests.map((r) => r.request_number), ['PR-FOSE-202']);
  assert.equal(ownBody.referenceRequests.length, 0);
  assert.deepEqual(ownBody.departments.map((d) => d.name), ['Freight Operations & Shipment Execution']);

  activeUser = scUser;
  const allowed = await mod.GET(new Request('https://ftm.localhost/api/delivery-portal/supply-requests?includeReference=true'));
  assert.equal(allowed.status, 200);
  const body = await allowed.json();
  assert.equal(body.scope, 'all_departments');
  assert.equal(body.requests.length, 2);
  const admPrBody = body.requests.find((r) => r.request_id === 'sc-pr-101');
  assert.equal(admPrBody.items[0].already_committed_qty, 2);
  assert.equal(admPrBody.items[0].selectable_qty, 1);
  assert.equal(body.referenceRequests.length, 1);
  assert.equal(body.referenceRequests[0].eligible_for_transport, false);
  const deptNames = body.departments.map((d) => d.name);
  assert.equal(deptNames[0], 'Human Resource Management System (HRMS / HCM)');
  assert.equal(deptNames[6], 'Customer Relationship & Business Control');
  assert(deptNames.includes('Administration'));
  assert(deptNames.includes('Finance'));
});

test('Supply Chain personnel can combine multi-department requests, prevent duplicate quantities, and keep isolation', async () => {
  const scUser = { id: 'sc-u2', email: 'sc@example.test', full_name: 'SC Lead', phone: '09171111111', role: 'department_requester', department_id: 'dept-sc', department_name: 'Supply Chain', job_position: 'Logistics', is_supply_chain_department: true };
  const opsUser = { id: 'ops-u2', email: 'ops@example.test', full_name: 'Ops User', phone: '09172222222', role: 'department_requester', department_id: 'dept-ops', department_name: 'Operations', job_position: 'Ops', is_supply_chain_department: false };
  const financeUser = { id: 'fin-u2', email: 'fin@example.test', full_name: 'Finance User', phone: '09173333333', role: 'department_requester', department_id: 'dept-fin', department_name: 'Finance', job_position: 'Fin', is_supply_chain_department: false };

  const adminPr = {
    request_id: 'sc-pr-adm',
    request_number: 'PR-ADM-01',
    status: 'Approved',
    department: 'Administration',
    branch: 'Manila Admin',
    delivery_location: 'Manila Admin Wing',
    requested_by: 'Admin Officer',
    requester_contact: '09174445555',
    priority: 'High',
    needed_by_date: '2026-12-26',
    purpose: 'Office laptops',
    items: [{ item_id: 'adm-item-1', item_code: 'LAP-1', item_name: 'Laptop', unit: 'pcs', category: 'IT', requested_qty: 5, approved_qty: 4, issued_qty: 1, remaining_qty: 3, in_stock: 10, available_to_issue: 3 }],
  };
  const opsPr = {
    request_id: 'sc-pr-ops',
    request_number: 'PR-OPS-02',
    status: 'Approved',
    department: 'Operations',
    branch: 'Binondo Hub',
    delivery_location: 'Binondo Sorting Bay',
    requested_by: 'Ops Manager',
    requester_contact: '09176667777',
    priority: 'Normal',
    needed_by_date: '2026-12-26',
    purpose: 'Barcode scanners',
    items: [{ item_id: 'ops-item-1', item_code: 'SCN-1', item_name: 'Barcode Scanner', unit: 'pcs', category: 'Equipment', requested_qty: 2, approved_qty: 2, issued_qty: 0, remaining_qty: 2, in_stock: 5, available_to_issue: 2 }],
  };

  const db = createInMemoryServiceClient();
  const mod = transpileLoad('lib/server/ftmIncomingTransport.ts', {
    ...mocks,
    './supplyChainApiClient': {
      ...mocks['./supplyChainApiClient'],
      fetchApprovedSupplyChainRequests: async () => ({
        ok: true,
        apiConfigured: false,
        source: 'supply_chain_readonly_bridge',
        requests: [adminPr, opsPr],
        warnings: [],
        error: null,
      }),
    },
  });

  // Require linked SC request when Supply Chain submits without SC reference
  await assert.rejects(
    () =>
      mod.createDepartmentPortalDeliveryRequest(db, scUser, {
        request_type: 'company_supplies',
        requested_delivery_date: '2026-12-26',
        purpose_of_transportation: 'Unlinked manual entry',
        pickup_location_name: 'Main Warehouse',
        pickup_complete_address: 'Manila',
        pickup_contact_person: 'Warehouse Lead',
        pickup_contact_number: '09171111111',
        destination_branch: 'Pasig',
        delivery_complete_address: 'Pasig',
        recipient_name: 'Receiver',
        recipient_contact_number: '09172222222',
        items: [{ item_name: 'Laptop', quantity: 1 }],
      }),
    (err) => err.statusCode === 400
  );

  // Consolidate Administration PR-ADM-01 (2 of 3 pcs) + Operations PR-OPS-02 (2 of 2 pcs)
  const consolidated = await mod.createDepartmentPortalDeliveryRequest(db, scUser, {
    idempotency_key: 'sc-consolidated-1',
    request_type: 'company_supplies',
    requested_delivery_date: '2026-12-26',
    purpose_of_transportation: 'Consolidated Administration & Operations replenishment',
    pickup_location_name: 'Main Warehouse',
    pickup_complete_address: 'Port Area, Manila',
    pickup_contact_person: 'Warehouse Lead',
    pickup_contact_number: '09171111111',
    delivery_destinations: [
      { name: 'Manila Admin Wing', address: 'Manila Admin Wing', recipient_name: 'Admin Officer', recipient_contact_number: '09174445555' },
      { name: 'Binondo Sorting Bay', address: 'Binondo Sorting Bay', recipient_name: 'Ops Manager', recipient_contact_number: '09176667777' },
    ],
    items: [
      { sc_request_id: 'sc-pr-adm', sc_request_number: 'PR-ADM-01', sc_item_id: 'adm-item-1', quantity: 2 },
      { sc_request_id: 'sc-pr-ops', sc_request_number: 'PR-OPS-02', sc_item_id: 'ops-item-1', quantity: 2 },
    ],
  });

  assert.equal(consolidated.source_system, 'DEPARTMENT_PORTAL');
  assert.equal(consolidated.submitted_by_department, 'Supply Chain');
  assert.deepEqual(consolidated.source_departments, ['Administration', 'Operations']);
  assert.deepEqual(consolidated.source_sc_request_numbers, ['PR-ADM-01', 'PR-OPS-02']);
  assert.equal(consolidated.items[0].department, 'Administration');
  assert.equal(consolidated.items[0].sc_purchase_request_id, 'sc-pr-adm');
  assert.equal(consolidated.items[0].requested_qty, 5);
  assert.equal(consolidated.items[0].approved_qty, 4);
  assert.equal(consolidated.items[0].available_quantity, 3);
  assert.equal(consolidated.items[0].quantity, 2);
  assert.equal(consolidated.items[1].department, 'Operations');
  assert.equal(consolidated.items[1].sc_purchase_request_id, 'sc-pr-ops');

  // Access check: Supply Chain submitter & Operations origin allowed, Finance blocked
  assert.equal(mod.assertDepartmentCanAccessRequest(scUser, consolidated), true);
  assert.equal(mod.assertDepartmentCanAccessRequest(opsUser, consolidated), true);
  assert.equal(mod.assertDepartmentCanAccessRequest(financeUser, consolidated), false);

  // Partial remaining quantity enforcement: PR-ADM-01 only has 1 left; requesting 2 must fail with 409
  await assert.rejects(
    () =>
      mod.createDepartmentPortalDeliveryRequest(db, scUser, {
        idempotency_key: 'sc-over-qty',
        request_type: 'company_supplies',
        requested_delivery_date: '2026-12-27',
        purpose_of_transportation: 'Over-committed follow-up',
        pickup_location_name: 'Main Warehouse',
        pickup_complete_address: 'Port Area, Manila',
        pickup_contact_person: 'Warehouse Lead',
        pickup_contact_number: '09171111111',
        destination_branch: 'Manila Admin Wing',
        delivery_complete_address: 'Manila Admin Wing',
        recipient_name: 'Admin Officer',
        recipient_contact_number: '09174445555',
        items: [{ sc_request_id: 'sc-pr-adm', sc_request_number: 'PR-ADM-01', sc_item_id: 'adm-item-1', quantity: 2 }],
      }),
    (err) => err.statusCode === 409
  );

  // Requesting the final 1 remaining pc succeeds, then requesting 1 more fails with 409
  const remainder = await mod.createDepartmentPortalDeliveryRequest(db, scUser, {
    idempotency_key: 'sc-remainder-1',
    request_type: 'company_supplies',
    requested_delivery_date: '2026-12-27',
    purpose_of_transportation: 'Remaining unit',
    pickup_location_name: 'Main Warehouse',
    pickup_complete_address: 'Port Area, Manila',
    pickup_contact_person: 'Warehouse Lead',
    pickup_contact_number: '09171111111',
    destination_branch: 'Manila Admin Wing',
    delivery_complete_address: 'Manila Admin Wing',
    recipient_name: 'Admin Officer',
    recipient_contact_number: '09174445555',
    items: [{ sc_request_id: 'sc-pr-adm', sc_request_number: 'PR-ADM-01', sc_item_id: 'adm-item-1', quantity: 1 }],
  });
  assert.equal(remainder.items[0].available_quantity, 1);

  await assert.rejects(
    () =>
      mod.createDepartmentPortalDeliveryRequest(db, scUser, {
        idempotency_key: 'sc-duplicate-depleted',
        request_type: 'company_supplies',
        requested_delivery_date: '2026-12-27',
        purpose_of_transportation: 'Depleted request',
        pickup_location_name: 'Main Warehouse',
        pickup_complete_address: 'Port Area, Manila',
        pickup_contact_person: 'Warehouse Lead',
        pickup_contact_number: '09171111111',
        destination_branch: 'Manila Admin Wing',
        delivery_complete_address: 'Manila Admin Wing',
        recipient_name: 'Admin Officer',
        recipient_contact_number: '09174445555',
        items: [{ sc_request_id: 'sc-pr-adm', sc_request_number: 'PR-ADM-01', sc_item_id: 'adm-item-1', quantity: 1 }],
      }),
    (err) => err.statusCode === 409
  );
});

test('Select Supply Request uses floating approved-only flyout, real SC metadata normalization & confirmation summary', () => {
  const selectorSrc = fs.readFileSync(
    path.resolve(ftmRoot, '(pages)/ftm/request-portal/components/SupplyRequestSelector.tsx'),
    'utf8'
  );
  assert.match(selectorSrc, /Select Supply Request/);
  assert.match(selectorSrc, /Department/);
  assert.match(selectorSrc, /Approved Requests/);
  assert.doesNotMatch(selectorSrc, /Pending Requests/);
  assert.match(selectorSrc, /onMouseEnter/);
  assert.match(selectorSrc, /View Supply Request/);
  assert.match(selectorSrc, /aria-modal="true"/);
  assert.match(selectorSrc, /available_to_issue/);
  assert.match(selectorSrc, /hoveredDept/);
  assert.match(selectorSrc, /hoveredRequestId/);
  assert.match(selectorSrc, /leaveTimerRef/);
  assert.match(selectorSrc, /expandedMobileDept/);
  assert.match(selectorSrc, /aria-expanded=/);
  assert.match(selectorSrc, /flyoutPanel/);

  const formSrc = fs.readFileSync(
    path.resolve(ftmRoot, '(pages)/ftm/request-portal/components/DeliveryRequestForm.tsx'),
    'utf8'
  );
  assert.match(formSrc, /includeReference=false/);
  assert.match(formSrc, /Confirm &amp; Submit to FTM/);
  assert.match(formSrc, /preferred_vehicle_type: preferredVehicleType\.trim\(\)/);
  assert.match(formSrc, /loading_assistance_required: loadingAssistance/);
  assert.match(formSrc, /unloading_assistance_required: unloadingAssistance/);
  assert.match(formSrc, /special_vehicle_requirements: specialVehicleRequirements\.trim\(\)/);

  const apiClient = transpileLoad('lib/server/supplyChainApiClient.ts', mocks);
  const normalized = apiClient.normalizeApprovedRequestRow({
    request_id: 'req-meta-1',
    request_number: 'PR-META-1',
    status: 'Approved',
    department: 'Human Resources',
    requester_notes: 'Deliver to HR pantry wing',
    admin_notes: 'Verified by WH supervisor',
    reviewed_by: 'wh-admin-01',
    reviewed_at: '2026-12-17T01:00:00Z',
    items: [
      {
        item_id: 'item-meta-1',
        item_name: 'Copy Paper',
        requested_qty: 10,
        approved_qty: 8,
        issued_qty: 0,
        in_stock: 5,
        available_to_issue: 5,
        handling_instructions: 'Keep Dry',
      },
    ],
  });
  assert.equal(normalized.requester_notes, 'Deliver to HR pantry wing');
  assert.equal(normalized.admin_notes, null);
  assert.equal(normalized.reviewed_by, null);
  assert.equal(normalized.reviewed_at, '2026-12-17T01:00:00Z');
  assert.equal(normalized.partially_available, true);
  assert.equal(normalized.items[0].in_stock, null);
  assert.equal(normalized.items[0].handling_instructions, 'Keep Dry');

  const loginSrc = fs.readFileSync(
    path.resolve(ftmRoot, '(pages)/ftm/request-login/page.tsx'),
    'utf8'
  );
  for (const officialDept of [
    'Human Resource Management System (HRMS / HCM)',
    'Financial Management System (Transaction Core)',
    'Supply Chain & Inventory Management',
    'Fleet & Transportation Management',
    'Freight Operations & Shipment Execution',
    'Service Provider & Network Control',
    'Customer Relationship & Business Control',
  ]) {
    assert(loginSrc.includes(officialDept), `Missing official department in request-login: ${officialDept}`);
  }
});
