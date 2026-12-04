import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

function load(file, dependencies, globals = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.resolve(file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: name => {
    if (name in dependencies) return dependencies[name];
    throw new Error(`Unexpected import ${name}`);
  }, console, setTimeout, clearTimeout, Date, Headers, Event, ...globals });
  return exports;
}
const jsx = { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }), Fragment: 'fragment' };
const flush = () => new Promise(resolve => setImmediate(resolve));

test('an admin tab redirects without signing out another account still completing MFA', async () => {
  const effects = [];
  const redirects = [];
  let signouts = 0;
  const provider = load('app/(ftm)/components/providers/FtmSecurityProvider.tsx', {
    react: { useEffect: callback => effects.push(callback), useRef: current => ({ current }), useState: value => [value, () => {}], startTransition: callback => callback() },
    'react/jsx-runtime': jsx,
    'next/navigation': { usePathname: () => '/account/settings', useRouter: () => ({ replace: value => redirects.push(value) }) },
    'framer-motion': { AnimatePresence: 'presence', motion: {} },
    '../../lib/supabase/supabaseClient': { supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: 'invited-user' } } }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } } },
    '../../lib/auth': { hasPasskeyVerified: user => user === 'admin', signOut: async () => { signouts++; } },
    '../../lib/roleAccess': { getCurrentRole: () => 'admin', hasPathAccess: () => true, normalizeRole: value => value },
  });
  provider.default({ children: 'dashboard' });
  const cleanup = effects[1]();
  await flush();
  assert.equal(signouts, 0);
  assert.equal(redirects[0], '/ftmAuth?next=%2Faccount%2Fsettings');
  cleanup();
});

test('successful passkey verification navigates even without a loading-event listener', async () => {
  let stateIndex = 0;
  const seeded = { 5: 'passkey', 7: 'dispatcher', 8: '/vrds/dashboard', 16: 'invited-user' };
  const order = [];
  const page = load('app/(auth)/ftmAuth/page.tsx', {
    react: { useEffect() {}, useRef: current => ({ current }), useState: initial => [seeded[stateIndex++] ?? initial, () => {}] },
    'react/jsx-runtime': jsx,
    'next/image': { default: 'image' },
    'framer-motion': { motion: {} },
    '../../../public/airship-logo.png': {},
    '../../(ftm)/components/modals/AuthVerificationModals': { OtpVerificationModal: 'otp', PasskeyVerificationModal: 'passkey' },
    '../../(ftm)/lib/auth': { markPasskeyVerified: id => order.push(['verified', id]) },
    '../../(ftm)/lib/roleAccess': {},
    '../../(ftm)/lib/supabase/supabaseClient': { supabase: { auth: { signInWithPasskey: async () => ({ error: null }), getUser: async () => ({ data: { user: { id: 'invited-user' } } }) } } },
  }, { window: { location: { replace: destination => order.push(['navigate', destination]) } } });
  const tree = page.default();
  const modal = tree.props.children.find(child => child.type === 'passkey');
  modal.props.onVerify();
  await flush();
  assert.deepEqual(order, [['verified', 'invited-user'], ['navigate', '/vrds/dashboard']]);
});

test('a late 401 from the previous account retries the current token instead of returning to login', async () => {
  const tokens = ['old-token', 'new-token'];
  const requests = [];
  const redirects = [];
  const api = load('app/(ftm)/lib/api.ts', {
    './supabase/supabaseClient': { supabase: { auth: { getSession: async () => ({ data: { session: { access_token: tokens.shift(), refresh_token: 'refresh' } } }) } } },
    './apiBase': { getFtmApiUrl: value => value },
  }, {
    window: { setTimeout: () => 1, clearTimeout() {}, dispatchEvent() {}, location: { pathname: '/dashboard', assign: value => redirects.push(value) } },
    fetch: async (_url, opts) => {
      requests.push(opts.headers.get('Authorization'));
      return requests.length === 1 ? { status: 401, ok: false } : { status: 200, ok: true, json: async () => ({ id: 'invited-user' }) };
    },
  });
  assert.equal((await api.fetchJson('/api/profile')).id, 'invited-user');
  assert.deepEqual(requests, ['Bearer old-token', 'Bearer new-token']);
  assert.deepEqual(redirects, []);
});
