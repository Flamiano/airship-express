import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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

function createMockDirectorySupabase({ simulateMissingTables = true } = {}) {
  const settings = new Map();
  return {
    from(table) {
      let filters = {};
      let pendingUpsert = null;
      const chain = {
        select() { return chain; },
        eq(col, val) { filters[col] = val; return chain; },
        order() { return chain; },
        insert() { return chain; },
        update() { return chain; },
        upsert(val) { pendingUpsert = val; return chain; },
        async single() {
          if (table === 'branches' || table === 'branch_locations') {
            if (simulateMissingTables) return { data: null, error: { code: 'PGRST205', message: 'table does not exist' } };
          }
          return { data: null, error: null };
        },
        async maybeSingle() {
          if (table === 'branches' || table === 'branch_locations') {
            if (simulateMissingTables) return { data: null, error: { code: 'PGRST205', message: 'table does not exist' } };
          }
          if (table === 'ftm_system_settings') {
            const row = settings.get(filters.category) || null;
            return { data: row, error: null };
          }
          return { data: null, error: null };
        },
        then(resolve, reject) {
          const run = async () => {
            if (table === 'branches' || table === 'branch_locations') {
              if (simulateMissingTables) return { data: null, error: { code: 'PGRST205', message: 'table does not exist' } };
            }
            if (table === 'ftm_system_settings' && pendingUpsert) {
              settings.set(pendingUpsert.category, { ...pendingUpsert });
              return { data: pendingUpsert, error: null };
            }
            return { data: [], error: null };
          };
          return run().then(resolve, reject);
        },
      };
      return chain;
    },
  };
}

test('normalizeBranchInput and normalizeBranchLocationInput validate required fields and coordinates', () => {
  const mod = transpileLoad('lib/branchLocations.ts');

  const validBranch = mod.normalizeBranchInput({
    branch_code: ' mnl-north ',
    branch_name: 'Manila North Hub',
    branch_address: 'Rizal Ave, Manila',
    city_municipality: 'Manila',
    barangay: 'Sta. Cruz',
    latitude: '14.6112345',
    longitude: '120.9823456',
  });
  assert.equal(validBranch.ok, true);
  assert.equal(validBranch.value.branch_code, 'MNL-NORTH');
  assert.equal(validBranch.value.latitude, 14.611235);
  assert.equal(validBranch.value.status, 'active');

  const badCoord = mod.normalizeBranchInput({
    branch_code: 'BAD-1',
    branch_name: 'Bad Coords',
    branch_address: 'Somewhere',
    city_municipality: 'Manila',
    latitude: 120,
  });
  assert.equal(badCoord.ok, false);
  assert.match(badCoord.error, /Latitude/i);

  const missingName = mod.normalizeBranchLocationInput({ building_name: 'Bldg A' });
  assert.equal(missingName.ok, false);
  assert.match(missingName.error, /Location name is required/i);
});

test('resolveBranchLocationCoords inherits branch coords when location coords are blank', () => {
  const mod = transpileLoad('lib/branchLocations.ts');
  const branch = { branch_address: 'Ayala Ave, Makati', city_municipality: 'Makati', latitude: 14.5547, longitude: 121.0244 };
  assert.deepEqual(mod.resolveBranchLocationCoords(branch, { latitude: null, longitude: null }), {
    latitude: 14.5547,
    longitude: 121.0244,
  });
  assert.deepEqual(mod.resolveBranchLocationCoords(branch, { latitude: 14.555, longitude: 121.025 }), {
    latitude: 14.555,
    longitude: 121.025,
  });
});

test('ftmBranchLocations repository supports CRUD, duplicate 409 checks, dependent filtering, and soft deactivation', async () => {
  const libMod = transpileLoad('lib/branchLocations.ts');
  const repo = transpileLoad('lib/server/ftmBranchLocations.ts', {
    'server-only': {},
    '../permissions': { hasPermission: () => true },
    './ftmRequestAuth': { authenticateFtmRequest: async () => ({ response: new Response('', { status: 401 }) }) },
    './ftmDepartmentPortalAuth': { authenticateDepartmentPortalRequest: async () => ({ response: new Response('', { status: 401 }) }) },
    './ftmIncomingTransport': { verifyScIntegrationSecret: () => ({ ok: false, status: 401, message: 'unauthorized' }) },
    './ftmSupabase': { createFtmServiceClient: () => null },
    '../branchLocations': libMod,
  });

  const db = createMockDirectorySupabase();
  const initial = await repo.listBranches(db, { status: 'active', includeLocations: true });
  assert.equal(initial.branches.length, 6);

  const created = await repo.createBranch(db, {
    branch_code: 'PSY-BR',
    branch_name: 'Pasay Branch',
    branch_address: 'EDSA Ext., Pasay City',
    city_municipality: 'Pasay',
    barangay: 'Barangay 76',
    latitude: 14.5378,
    longitude: 121.0014,
  });
  assert.equal(created.branch.branch_code, 'PSY-BR');

  await assert.rejects(
    () => repo.createBranch(db, {
      branch_code: 'psy-br',
      branch_name: 'Duplicate Pasay',
      branch_address: 'Other Addr',
      city_municipality: 'Pasay',
    }),
    (err) => err && err.status === 409
  );

  const loc = await repo.createBranchLocation(db, created.branch.id, {
    location_name: 'MOA Depot - Bay 2',
    building_name: 'Building C',
    floor_number: 'Ground Floor',
    room_or_department: 'Receiving Bay',
  });
  assert.equal(loc.location.branch_id, created.branch.id);

  await assert.rejects(
    () => repo.createBranchLocation(db, created.branch.id, { location_name: 'moa depot - bay 2' }),
    (err) => err && err.status === 409
  );

  const forPasay = await repo.listLocationsForBranch(db, created.branch.id, { status: 'active' });
  assert.equal(forPasay.locations.length, 1);

  // Soft deactivate preserves historical record
  const deactivated = await repo.deactivateBranchLocation(db, loc.location.id);
  assert.equal(deactivated.location.status, 'inactive');

  const activeOnly = await repo.listLocationsForBranch(db, created.branch.id, { status: 'active' });
  assert.equal(activeOnly.locations.length, 0);

  const allStatuses = await repo.listLocationsForBranch(db, created.branch.id, { status: 'all' });
  assert.equal(allStatuses.locations.length, 1);
  assert.equal(allStatuses.locations[0].status, 'inactive');
});

test('FTM UI pages, nav config, and API docs wire Branch & Location management cleanly', () => {
  const nav = fs.readFileSync(path.resolve(ftmRoot, 'components/global/ftmNavConfig.ts'), 'utf8');
  assert.match(nav, /\/vrds\/branches/);

  const perms = fs.readFileSync(path.resolve(ftmRoot, 'lib/permissions.ts'), 'utf8');
  assert.match(perms, /\/vrds\/branches/);

  const selector = fs.readFileSync(path.resolve(ftmRoot, 'components/shared/BranchLocationSelector.tsx'), 'utf8');
  assert.match(selector, /\/api\/branches\?status=active/);
  assert.match(selector, /Select a branch first/);

  const form = fs.readFileSync(path.resolve(ftmRoot, '(pages)/ftm/request-portal/components/DeliveryRequestForm.tsx'), 'utf8');
  assert.match(form, /BranchLocationSelector/);

  const rp = fs.readFileSync(path.resolve(ftmRoot, '(pages)/vrds/route-planning/RoutePlanningWorkspace.tsx'), 'utf8');
  assert.match(rp, /BranchLocationSelector/);

  const docs = fs.readFileSync(path.resolve(ftmRoot, 'docs/branch-location-api-guide.md'), 'utf8');
  assert.match(docs, /GET \/api\/branches/);
  assert.match(docs, /GET \/api\/branches\/:id\/locations/);
  assert.match(docs, /GET \/api\/locations/);
});
