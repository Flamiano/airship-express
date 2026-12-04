import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const root = path.resolve('app/(ftm)');
function load(relative, dependencies = {}) {
  const source = fs.readFileSync(path.join(root, relative), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: (name) => {
    if (name in dependencies) return dependencies[name];
    throw new Error(`Unexpected dependency ${name}`);
  }, console, Set, Date, URL });
  return exports;
}
const policy = load('lib/securityPolicy.ts');

test('device policy accepts supported persisted string values and rejects invalid limits', () => {
  assert.equal(policy.parseSecurityPolicy({ maxUsersPerDevice: '5' }).maxUsersPerDevice, 5);
  for (const value of ['0', '-1', '1.5', '500', 'bad', null, true, [1]]) {
    assert.equal(policy.parseSecurityPolicy({ maxUsersPerDevice: value }).maxUsersPerDevice, undefined);
  }
});

test('security settings persist, preserve other fields, and reload from the database', async () => {
  let stored = { sessionTimeoutMinutes: '15', maxUsersPerDevice: '1' };
  let role = 'admin';
  let writes = 0;
  const serviceClient = {
    from: (table) => {
      const query = {
        select: () => query, eq: () => query, limit: () => query,
        maybeSingle: async () => ({ data: { config: stored }, error: null }),
        order: () => query,
        then: (resolve) => Promise.resolve({ data: table === 'ftm_system_settings' ? [{ category: 'security', config: stored }] : [], error: null }).then(resolve),
      };
      return query;
    },
    rpc: async (_name, args) => {
      writes++;
      stored = args.p_config;
      return { data: { category: 'security', config: stored }, error: null };
    },
  };
  const route = load('api/system-settings/route.ts', {
    'next/server': { NextResponse: { json: (body, options = {}) => ({ body, status: options.status || 200 }) } },
    '../../lib/securityPolicy': policy,
    '../../lib/server/ftmRequestAuth': { authenticateFtmRequest: async () => ({ context: { serviceClient, user: { id: 'admin', role } } }) },
  });
  const request = (config) => ({ json: async () => ({ category: 'security', config }) });
  assert.equal((await route.PATCH(request({ maxUsersPerDevice: '5' }))).status, 200);
  assert.equal(stored.maxUsersPerDevice, '5');
  assert.equal(stored.sessionTimeoutMinutes, '15');
  const reloaded = await route.GET({});
  assert.equal(reloaded.body.settings[0].config.maxUsersPerDevice, '5');
  assert.equal((await route.PATCH(request({ maxUsersPerDevice: '999' }))).status, 400);
  role = 'driver';
  assert.equal((await route.PATCH(request({ maxUsersPerDevice: '10' }))).status, 403);
  assert.equal(writes, 1);
});
