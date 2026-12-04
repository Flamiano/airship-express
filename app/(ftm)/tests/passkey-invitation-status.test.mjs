import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

function load(file, dependencies = {}, globals = {}) {
  const source = fs.readFileSync(path.resolve('app/(ftm)', file), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: name => {
    if (name in dependencies) return dependencies[name];
    throw new Error(`Unexpected import ${name}`);
  }, Date, console: { error() {} }, ...globals });
  return exports;
}
const timing = load('lib/passkeyInvitationStatus.ts');
const now = Date.parse('2026-12-04T12:00:00Z');
const invite = { status: 'pending_registration', sent_at: '2026-12-04T11:00:00Z', expires_at: '2026-12-04T13:00:00Z', revoked_at: null };

test('active, expired, revoked, replaced, disabled and used invitations have distinct states', () => {
  assert.equal(timing.invitationUnavailable(invite, true, true, now), null);
  assert.equal(timing.invitationUnavailable(invite, true, true, Date.parse(invite.expires_at)).code, 'invitation_expired');
  const revoked = timing.invitationUnavailable({ ...invite, status: 'revoked', revoked_at: '2026-12-04T11:30:00Z' }, false, false, now);
  assert.equal(revoked.code, 'invitation_revoked');
  assert.equal(revoked.invitationRevokedAt, '2026-12-04T11:30:00Z');
  assert.equal(timing.invitationUnavailable(invite, true, false, now).code, 'invitation_replaced');
  assert.equal(timing.invitationUnavailable(invite, false, true, now).code, 'enrollment_disabled');
  assert.equal(timing.invitationUnavailable({ ...invite, status: 'registered' }, true, true, now).code, 'invitation_used');
  assert.equal(timing.invitationTiming(invite, now).serverNow, '2026-12-04T12:00:00.000Z');
});

test('challenge storage errors do not claim the invitation expired or was revoked', async () => {
  const activeInvite = { ...invite, id: 'invite', user_id: 'user', expires_at: new Date(Date.now() + 3600000).toISOString() };
  const service = { from: table => {
    let updating = false;
    const query = {
      select: () => query, eq: () => query, gt: () => query,
      update: () => { updating = true; return query; },
      maybeSingle: async () => updating ? { data: null, error: { message: 'database unavailable' } }
        : { data: table === 'ftm_passkey_enrollment_invites' ? activeInvite : { current_invite_id: 'invite', enrollment_enabled: true }, error: null },
    };
    return query;
  } };
  const route = load('api/auth/passkey-enrollment/start/route.ts', {
    'next/server': { NextResponse: { json: (body, opts = {}) => ({ body, status: opts.status || 200 }) } },
    '../../../../lib/passkeyInvitationStatus': timing,
    '../../../../lib/server/ftmSupabase': { createFtmServiceClient: () => service, createFtmAuthClient: () => ({}), getFtmAuthApiConfig: () => ({ url: 'https://example.test', anonKey: 'test' }) },
    '../../../../lib/server/ftmPasskeyInvites': { getVerifiedAuthUser: async () => ({ user: { id: 'user' } }), hashPasskeyInviteToken: () => 'hash' },
  }, { fetch: async () => ({ ok: true, json: async () => ({ challenge_id: 'challenge', options: {} }) }) });
  const response = await route.POST({ headers: { get: () => 'Bearer test' }, json: async () => ({ token: 'a'.repeat(50) }) });
  assert.equal(response.status, 503);
  assert.equal(response.body.code, 'challenge_storage_failed');
  assert.equal(response.body.invitationStatus, 'pending_registration');
  assert.equal(response.body.invitationExpiresAt, activeInvite.expires_at);
});
