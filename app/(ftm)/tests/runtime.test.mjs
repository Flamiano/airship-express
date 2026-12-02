import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const cjsRequire = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backend = path.resolve(__dirname, '../lib/server/backend');

function isolatedFtmEnv(overrides = {}) {
  const env = { ...process.env };
  for (const name of Object.keys(env)) {
    if (name.startsWith('FTM_') || name.startsWith('NEXT_PUBLIC_FTM_')) delete env[name];
  }
  return { ...env, ...overrides };
}

test('all restored backend modules load, including their exports', async () => {
  for (const folder of ['config', 'models', 'routes', 'services']) {
    for (const name of fs.readdirSync(path.join(backend, folder)).filter(n => /\.(js|mjs)$/.test(n))) {
      const file = path.join(backend, folder, name);
      const loaded = name.endsWith('.mjs')
        ? await import(pathToFileURL(file).href)
        : cjsRequire(file);
      assert.ok(loaded, `${folder}/${name}`);
    }
  }
});

test('Main FTM and Parcels database clients use separate modern key pairs', () => {
  const moduleUrl = pathToFileURL(path.join(backend, 'config/db.mjs')).href;
  const script = `
    const db = await import(${JSON.stringify(moduleUrl)});
    db.initSupabase();
    const main = db.getSupabase();
    const parcels = db.getParcelsSupabase();
    const hr = db.getHrSupabase();
    if (!main || !parcels || !hr || main === parcels || main === hr || parcels === hr) process.exit(1);
    if (main.supabaseUrl !== process.env.FTM_SUPABASE_URL) process.exit(1);
    if (parcels.supabaseUrl !== process.env.FTM_PARCELS_SUPABASE_URL) process.exit(1);
    if (hr.supabaseUrl !== process.env.FTM_HR_SUPABASE_URL) process.exit(1);
    if (db.getServiceSupabase()?.supabaseKey !== process.env.FTM_SUPABASE_SERVICE_ROLE_KEY) process.exit(1);
    if (hr.supabaseKey !== process.env.FTM_HR_SUPABASE_SERVICE_ROLE_KEY) process.exit(1);
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    encoding: 'utf8',
    env: isolatedFtmEnv({
      FTM_SUPABASE_URL: 'https://ftm.example.test',
      FTM_SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_ftm_test',
      FTM_SUPABASE_ANON_KEY: 'sb_publishable_ftm_test',
      FTM_PARCELS_SUPABASE_URL: 'https://separate-parcels.example.test',
      FTM_PARCELS_SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_parcels_test',
      FTM_PARCELS_SUPABASE_ANON_KEY: 'sb_publishable_parcels_test',
      FTM_HR_SUPABASE_URL: 'https://separate-hr.example.test',
      FTM_HR_SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_hr_test',
      FTM_HR_SUPABASE_ANON_KEY: 'sb_publishable_hr_test',
    }),
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test('server Supabase factories reject legacy keys and never fall back across projects', () => {
  const moduleUrl = pathToFileURL(path.join(__dirname, '../lib/server/ftmSupabase.ts')).href;
  const script = `
    const clients = await import(${JSON.stringify(moduleUrl)});
    const main = clients.createFtmAuthClient();
    const service = clients.createFtmServiceClient();
    const parcels = clients.createFtmParcelClient();
    const hr = clients.createFtmHrServiceClient();
    const session = await main.auth.getSession();
    if (main.supabaseUrl !== process.env.FTM_SUPABASE_URL) process.exit(1);
    if (main.supabaseKey !== process.env.FTM_SUPABASE_ANON_KEY) process.exit(1);
    if (session.error || session.data.session !== null) process.exit(1);
    if (service?.supabaseKey !== process.env.FTM_SUPABASE_SERVICE_ROLE_KEY) process.exit(1);
    if (parcels?.supabaseUrl !== process.env.FTM_PARCELS_SUPABASE_URL) process.exit(1);
    if (parcels?.supabaseKey !== process.env.FTM_PARCELS_SUPABASE_SERVICE_ROLE_KEY) process.exit(1);
    if (hr?.supabaseUrl !== process.env.FTM_HR_SUPABASE_URL) process.exit(1);
    if (hr?.supabaseKey !== process.env.FTM_HR_SUPABASE_SERVICE_ROLE_KEY) process.exit(1);
    process.env.FTM_PARCELS_SUPABASE_SERVICE_ROLE_KEY = 'legacy-jwt-key';
    try {
      clients.createFtmParcelClient();
      process.exit(1);
    } catch (error) {
      if (!error.message.includes('secret key')) process.exit(1);
    }
    delete process.env.FTM_PARCELS_SUPABASE_URL;
    delete process.env.FTM_PARCELS_SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.FTM_PARCELS_SUPABASE_ANON_KEY;
    if (clients.createFtmParcelClient() !== null) process.exit(1);
  `;
  const result = spawnSync(process.execPath, [
    '--conditions=react-server',
    '--experimental-strip-types',
    '--input-type=module',
    '-e',
    script,
  ], {
    encoding: 'utf8',
    env: isolatedFtmEnv({
      FTM_SUPABASE_URL: 'https://ftm.example.test',
      FTM_SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_ftm_test',
      FTM_SUPABASE_ANON_KEY: 'sb_publishable_ftm_test',
      FTM_PARCELS_SUPABASE_URL: 'https://separate-parcels.example.test',
      FTM_PARCELS_SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_parcels_test',
      FTM_PARCELS_SUPABASE_ANON_KEY: 'sb_publishable_parcels_test',
      FTM_HR_SUPABASE_URL: 'https://separate-hr.example.test',
      FTM_HR_SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_hr_test',
      FTM_HR_SUPABASE_ANON_KEY: 'sb_publishable_hr_test',
    }),
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test('browser-safe FTM client factory uses only its public publishable configuration', () => {
  const moduleUrl = pathToFileURL(path.join(__dirname, '../lib/supabase/supabaseClientFactory.ts')).href;
  const script = `
    const { getCachedSupabaseClient } = await import(${JSON.stringify(moduleUrl)});
    const client = getCachedSupabaseClient(
      process.env.NEXT_PUBLIC_FTM_SUPABASE_URL,
      process.env.NEXT_PUBLIC_FTM_SUPABASE_ANON_KEY,
    );
    if (client.supabaseUrl !== process.env.NEXT_PUBLIC_FTM_SUPABASE_URL) process.exit(1);
    if (client.supabaseKey !== process.env.NEXT_PUBLIC_FTM_SUPABASE_ANON_KEY) process.exit(1);
    if (getCachedSupabaseClient(client.supabaseUrl, client.supabaseKey + '_rotated') === client) process.exit(1);
  `;
  const result = spawnSync(process.execPath, [
    '--experimental-strip-types',
    '--input-type=module',
    '-e',
    script,
  ], {
    encoding: 'utf8',
    env: isolatedFtmEnv({
      NEXT_PUBLIC_FTM_SUPABASE_URL: 'https://ftm.example.test',
      NEXT_PUBLIC_FTM_SUPABASE_ANON_KEY: 'sb_publishable_ftm_test',
    }),
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test('server read and write requests retain each projects URL and secret key', () => {
  const moduleUrl = pathToFileURL(path.join(__dirname, '../lib/server/ftmSupabase.ts')).href;
  const script = `
    const clients = await import(${JSON.stringify(moduleUrl)});
    const requests = [];
    globalThis.fetch = async (input, init = {}) => {
      const headers = new Headers(init.headers);
      requests.push({ url: String(input), method: init.method || 'GET', key: headers.get('apikey') });
      const body = headers.get('accept')?.includes('vnd.pgrst.object+json')
        ? JSON.stringify({ id: 'fixture' })
        : JSON.stringify([{ id: 'fixture' }]);
      return new Response(body, {
        status: 200,
        headers: { 'content-type': 'application/json', 'content-range': '0-0/1' },
      });
    };
    const projects = [
      [clients.createFtmServiceClient(), 'vehicles', process.env.FTM_SUPABASE_URL, process.env.FTM_SUPABASE_SERVICE_ROLE_KEY],
      [clients.createFtmParcelClient(), 'parcels', process.env.FTM_PARCELS_SUPABASE_URL, process.env.FTM_PARCELS_SUPABASE_SERVICE_ROLE_KEY],
      [clients.createFtmHrServiceClient(), 'employees', process.env.FTM_HR_SUPABASE_URL, process.env.FTM_HR_SUPABASE_SERVICE_ROLE_KEY],
    ];
    for (const [client, table, url, key] of projects) {
      if (!client) process.exit(1);
      const read = await client.from(table).select('id').limit(1);
      const write = await client.from(table).insert({ id: 'fixture' }).select('id').single();
      if (read.error || write.error) process.exit(1);
      for (const method of ['GET', 'POST']) {
        const request = requests.find(item => item.url.includes('/rest/v1/' + table) && item.method === method);
        if (!request || !request.url.startsWith(url + '/rest/v1/') || request.key !== key) process.exit(1);
      }
    }
    if (requests.length !== 6) process.exit(1);
  `;
  const result = spawnSync(process.execPath, [
    '--conditions=react-server',
    '--experimental-strip-types',
    '--input-type=module',
    '-e',
    script,
  ], {
    encoding: 'utf8',
    env: isolatedFtmEnv({
      FTM_SUPABASE_URL: 'https://ftm.example.test',
      FTM_SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_ftm_test',
      FTM_SUPABASE_ANON_KEY: 'sb_publishable_ftm_test',
      FTM_PARCELS_SUPABASE_URL: 'https://separate-parcels.example.test',
      FTM_PARCELS_SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_parcels_test',
      FTM_PARCELS_SUPABASE_ANON_KEY: 'sb_publishable_parcels_test',
      FTM_HR_SUPABASE_URL: 'https://separate-hr.example.test',
      FTM_HR_SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_hr_test',
      FTM_HR_SUPABASE_ANON_KEY: 'sb_publishable_hr_test',
    }),
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test('pickup router preserves dynamic URL matching', async () => {
  const { findPickupHandler } = await import(pathToFileURL(path.join(backend, 'routes/pickupRoutes.mjs')).href);
  const match = findPickupHandler('POST', '/route-plans/route-123/assign-driver');
  assert.ok(match);
  assert.equal(match.params.id, 'route-123');
  assert.equal(typeof match.handler, 'function');
  assert.equal(findPickupHandler('GET', '/not-a-route'), null);
});

test('standalone Node adapter executes Python and keeps the legacy response contract', async () => {
  const { runOptimizer } = await import(pathToFileURL(path.join(backend, 'services/routeOptimizer.mjs')).href);
  const result = await runOptimizer(
    { name: 'Depot', lat: 14.59, lng: 120.98 },
    [{ name: 'A', lat: 14.60, lng: 120.99 }, { name: 'B', lat: 14.61, lng: 121.00 }],
    { useRoadDistance: false, timeLimitSecs: 1 },
  );
  assert.equal(result.used_ortools, true);
  assert.deepEqual([...result.order].sort(), ['A', 'B']);
  assert.equal(result.routes.length, 1);
  assert.ok(result.distance_km > 0);
  assert.match(result.distance_source, /haversine/);
});

test('standalone Node adapter rejects invalid requests before launching Python', async () => {
  const { runOptimizer } = await import(pathToFileURL(path.join(backend, 'services/routeOptimizer.mjs')).href);
  await assert.rejects(runOptimizer({ name: 'Depot', lat: 14.59, lng: 120.98 }, [], { useRoadDistance: false }), /At least one stop and a depot are required/);
});
