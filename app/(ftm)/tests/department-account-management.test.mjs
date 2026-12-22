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

function transpileLoad(relPath, customMocks = {}, cache = new Map()) {
  const fullPath = path.resolve(ftmRoot, relPath);
  if (cache.has(fullPath)) return cache.get(fullPath).exports;
  const source = fs.readFileSync(fullPath, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  cache.set(fullPath, mod);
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
        return transpileLoad(path.relative(ftmRoot, `${resolved}.ts`), customMocks, cache);
      }
      if (fs.existsSync(resolved)) {
        return transpileLoad(path.relative(ftmRoot, resolved), customMocks, cache);
      }
    }
    return cjsRequire(specifier);
  };
  fn(mod.exports, localRequire, mod);
  return mod.exports;
}

const deptLib = transpileLoad('lib/departmentAccounts.ts');
const deptServer = transpileLoad('lib/server/ftmDepartmentAccounts.ts', {
  'server-only': {},
  './ftmOtp': { sendFtmEmail: async () => {} },
});

test('isValidGmailAddress and validateDepartmentPassword enforce official Gmail and strong password rules', () => {
  assert.equal(deptLib.isValidGmailAddress('ops.dept@gmail.com'), true);
  assert.equal(deptLib.isValidGmailAddress('HR.Team@googlemail.com'), true);
  assert.equal(deptLib.isValidGmailAddress('user@yahoo.com'), false);
  assert.equal(deptLib.isValidGmailAddress('user@airship-express.com'), false);
  assert.equal(deptLib.isValidGmailAddress('not-an-email'), false);

  assert.equal(deptLib.validateDepartmentPassword('short').valid, false);
  assert.equal(deptLib.validateDepartmentPassword('alllowercase123!').valid, false);
  assert.equal(deptLib.validateDepartmentPassword('NoSpecialChar123').valid, false);
  assert.equal(deptLib.validateDepartmentPassword('ValidPass#2026').valid, true);
  assert.equal(deptLib.validateDepartmentPassword(' ValidPass#2026 ').valid, false);
});

test('generateSecureTemporaryPassword creates unique CSPRNG passwords passing policy checks', () => {
  const seen = new Set();
  for (let i = 0; i < 20; i += 1) {
    const pw = deptServer.generateSecureTemporaryPassword(14);
    assert.equal(pw.length, 14);
    assert.equal(deptLib.validateDepartmentPassword(pw).valid, true, `Generated weak password: ${pw}`);
    seen.add(pw);
  }
  assert.equal(seen.size, 20);
});

test('resolveDepartmentPortalUser and authenticateDepartmentPortalRequest block deactivated, disabled, and temp-password users', async () => {
  let mockAuthUser = null;
  let mockProfile = { id: 'u1', email: 'ops@gmail.com', full_name: 'Ops User', role: 'department_requester', department_id: 'd1', is_active: true };
  const mockDept = { id: 'd1', name: 'Operations', is_active: true };

  const serviceClient = {
    from(table) {
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() {
          if (table === 'users') return { data: mockProfile, error: null };
          if (table === 'ftm_departments') return { data: mockDept, error: null };
          return { data: null, error: null };
        },
      };
    },
    async rpc() { return { data: false, error: null }; },
  };

  const authMod = transpileLoad('lib/server/ftmDepartmentPortalAuth.ts', {
    'server-only': {},
    './ftmSupabase': {
      createFtmServiceClient: () => serviceClient,
      createFtmAuthClient: () => ({ auth: { getUser: async () => ({ data: { user: mockAuthUser }, error: null }) } }),
    },
  });

  // 1. Deactivated (banned_until in future)
  mockAuthUser = { id: 'u1', email: 'ops@gmail.com', banned_until: '2099-01-01T00:00:00Z', app_metadata: { role: 'department_requester', department_id: 'd1' }, user_metadata: {} };
  const bannedRes = await authMod.resolveDepartmentPortalUser(serviceClient, mockAuthUser);
  assert.equal(bannedRes.ok, false);
  assert.equal(bannedRes.status, 403);
  assert.match(bannedRes.error, /deactivated/i);

  // 2. Portal access disabled
  mockAuthUser = { id: 'u1', email: 'ops@gmail.com', app_metadata: { role: 'department_requester', department_id: 'd1', portal_access_enabled: false }, user_metadata: {} };
  const disabledRes = await authMod.resolveDepartmentPortalUser(serviceClient, mockAuthUser);
  assert.equal(disabledRes.ok, false);
  assert.equal(disabledRes.status, 403);
  assert.match(disabledRes.error, /disabled/i);

  // 3. Must change temporary password: blocked on normal portal endpoints, allowed on change-password endpoint
  mockAuthUser = { id: 'u1', email: 'ops@gmail.com', app_metadata: { role: 'department_requester', department_id: 'd1', must_change_password: true, portal_access_enabled: true }, user_metadata: {} };
  const req = new Request('https://ftm.localhost/api/delivery-portal/requests', {
    headers: { Authorization: 'Bearer fake-token' },
  });
  const blocked = await authMod.authenticateDepartmentPortalRequest(req);
  assert.ok('response' in blocked);
  assert.equal(blocked.response.status, 403);
  const blockedJson = await blocked.response.json();
  assert.equal(blockedJson.code, 'PASSWORD_CHANGE_REQUIRED');

  const allowed = await authMod.authenticateDepartmentPortalRequest(req, { allowPasswordChangeRequired: true });
  assert.ok('context' in allowed);
  assert.equal(allowed.context.user.must_change_password, true);
});

test('Department account API routes never leak plaintext passwords in JSON responses or audit logs and wire Admin Settings UI', () => {
  const adminList = fs.readFileSync(path.resolve(ftmRoot, 'api/admin/department-accounts/route.ts'), 'utf8');
  const adminItem = fs.readFileSync(path.resolve(ftmRoot, 'api/admin/department-accounts/[id]/route.ts'), 'utf8');
  const settingsPage = fs.readFileSync(path.resolve(ftmRoot, '(pages)/account/settings/page.tsx'), 'utf8');
  const loginPage = fs.readFileSync(path.resolve(ftmRoot, '(pages)/ftm/request-login/page.tsx'), 'utf8');
  const portalPage = fs.readFileSync(path.resolve(ftmRoot, '(pages)/ftm/request-portal/page.tsx'), 'utf8');
  const incomingLib = fs.readFileSync(path.resolve(ftmRoot, 'lib/server/ftmIncomingTransport.ts'), 'utf8');

  // Verify neither route includes any password field inside NextResponse.json or audit payloads
  for (const [label, src] of [['POST', adminList], ['PATCH', adminItem]]) {
    const jsonCalls = [...src.matchAll(/NextResponse\.json\(([\s\S]*?)\);/g)].map((m) => m[1]);
    for (const block of jsonCalls) {
      assert.doesNotMatch(block, /\b(?:temp(?:orary)?_?password|password)\s*[:,}]/i, `${label} NextResponse.json must not include password`);
    }
    const auditCalls = [...src.matchAll(/writeDepartmentAccountAudit\(([\s\S]*?)\);/g)].map((m) => m[1]);
    for (const block of auditCalls) {
      assert.doesNotMatch(block, /\b(?:temp(?:orary)?_?password|password)\s*[:,}]/i, `${label} audit log must not include password`);
    }
  }
  assert.match(adminList, /isValidGmailAddress/);
  assert.match(adminList, /must_change_password:\s*true/);
  assert.match(settingsPage, /DepartmentAccountManagementPanel/);
  assert.match(settingsPage, /departmentAccounts/);
  assert.match(loginPage, /change-password/);
  assert.match(loginPage, /forgot-password/);
  assert.match(loginPage, /reset-password/);
  assert.match(portalPage, /PASSWORD_CHANGE_REQUIRED/);
  assert.match(incomingLib, /portalUser\.role === "admin" \|\| portalUser\.role === "fleet_manager"/);
});
