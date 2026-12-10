import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { encodeCBOR } from '@levischuck/tiny-cbor';
import { makeProvider } from '../../src/provider.ts';
import { active, admin, inert, member, plan, recoveryFixture } from '../operations/fixtures.mjs';
import { createPrivateCeremony } from './ceremony.mjs';
import { createFreeStageOperator } from './d1-operator.mjs';
import { migrationPreparation, newStageBindings, packagingArguments, reviewFreeConfiguration, validateStageBindings } from './preparation.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const now = Math.floor(Date.now() / 1000) * 1000;
const owner = 'synthetic-owner';
const googleIssuer = 'https://accounts.google.com';
const origin = plan().origin;
const ownerPath = '/_r7c/owner';
const clientId = 'synthetic-client.apps.googleusercontent.com';
const fakeSecret = 'synthetic-secret-only-for-tests';
const targetIdentity = { issuer: googleIssuer, subject: owner, origin };

const migrations = await Promise.all([
  '0001_commercial.sql', '0002_oidc.sql', '0003_staging_security.sql',
].map(file => readFile(join(root, 'commercial', 'migrations', file), 'utf8')));

function request(path, init) {
  return new Request(origin + path, init);
}

function launch(surface, init = {}) {
  return surface.handle(request(`${ownerPath}/start`, {
    method: 'POST', body: new URLSearchParams({ ticket: surface.launchTicket }),
    headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, ...init,
  }));
}

async function signedProvider({ wrongAudience = false } = {}) {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...await exportJWK(publicKey), kid: 'test-key', alg: 'RS256' };
  const endpoints = { authorization: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', jwks: 'https://www.googleapis.com/oauth2/v3/certs' };
  const observed = [];
  let authorization;
  const provider = makeProvider(endpoints, clientId, fakeSecret, async (url, init) => {
    observed.push(url);
    if (url === endpoints.jwks) return Response.json({ keys: [jwk] });
    assert.equal(url, endpoints.token);
    const body = new URLSearchParams(init.body);
    assert.equal(body.get('code'), 'synthetic-code');
    assert.equal(body.get('redirect_uri'), origin + '/auth/callback');
    assert.equal(body.get('client_secret'), fakeSecret);
    assert.equal(createHash('sha256').update(body.get('code_verifier')).digest('base64url'), authorization.get('code_challenge'));
    const jwt = await new SignJWT({ nonce: authorization.get('nonce'), email: 'ignored@example.invalid', email_verified: true })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' }).setIssuer('accounts.google.com')
      .setSubject(owner).setAudience(wrongAudience ? 'wrong-audience' : clientId)
      .setIssuedAt(now / 1000).setExpirationTime(now / 1000 + 180).sign(privateKey);
    return Response.json({ id_token: jwt });
  });
  return { provider, observed, update: url => { authorization = new URL(url).searchParams; } };
}

async function discoverOwner() {
  const fixture = await signedProvider();
  const surface = createPrivateCeremony({ origin, mode: 'discovery', provider: fixture.provider, clock: () => now });
  const first = await launch(surface);
  fixture.update(first.headers.get('location'));
  const state = new URL(first.headers.get('location')).searchParams.get('state');
  await surface.handle(request(`/auth/callback?code=synthetic-code&state=${state}`, {
    headers: { cookie: first.headers.get('set-cookie').split(';')[0] },
  }));
  const identity = surface.takeVerifiedSubject();
  surface.close();
  assert.deepEqual(identity, targetIdentity);
  return identity;
}

test('private Google discovery binds one signed exchange to the launch browser and returns only issuer, subject and origin', async () => {
  const fixture = await signedProvider();
  const surface = createPrivateCeremony({ origin, mode: 'discovery', provider: fixture.provider, clock: () => now });
  assert.equal((await surface.handle(request(ownerPath))).status, 200);
  assert.equal((await launch(surface, { headers: { origin: 'https://wrong.invalid' } })).status, 403);
  const first = await launch(surface);
  assert.equal(first.status, 303);
  const location = first.headers.get('location');
  fixture.update(location);
  const url = new URL(location);
  assert.equal(url.searchParams.get('scope'), 'openid email');
  assert.equal(url.searchParams.get('redirect_uri'), origin + '/auth/callback');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  const browserCookie = first.headers.get('set-cookie');
  assert.match(browserCookie, /Secure; HttpOnly; SameSite=Lax/);
  assert.equal(first.headers.get('referrer-policy'), 'no-referrer');
  assert.equal((await launch(surface)).status, 404);
  const callback = `/auth/callback?code=synthetic-code&state=${url.searchParams.get('state')}`;
  assert.equal((await surface.handle(request(callback))).status, 404);
  const headers = { cookie: browserCookie.split(';')[0] };
  await surface.handle(request('/auth/callback?code=synthetic-code&state=incorrect', { headers }));
  assert.equal(fixture.observed.length, 0);
  const results = await Promise.all([surface.handle(request(callback, { headers })), surface.handle(request(callback, { headers }))]);
  for (const response of results) {
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), `${ownerPath}/done`);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(await response.text(), '');
  }
  assert.equal(fixture.observed.length, 2);
  assert.deepEqual(surface.takeVerifiedSubject(), targetIdentity);
  assert.equal(surface.takeVerifiedSubject(), undefined);
  surface.close();
  assert.equal((await surface.handle(request(`${ownerPath}/done`, { headers }))).status, 404);
});

test('correct-state callback with a signed wrong-audience token consumes the attempt and yields no identity', async () => {
  const fixture = await signedProvider({ wrongAudience: true });
  const surface = createPrivateCeremony({ origin, mode: 'discovery', provider: fixture.provider, clock: () => now });
  const first = await launch(surface);
  fixture.update(first.headers.get('location'));
  const state = new URL(first.headers.get('location')).searchParams.get('state');
  const path = `/auth/callback?code=synthetic-code&state=${state}`;
  const headers = { cookie: first.headers.get('set-cookie').split(';')[0] };
  assert.equal((await surface.handle(request(path, { headers }))).status, 303);
  assert.equal((await surface.handle(request(path, { headers }))).status, 303);
  assert.equal(fixture.observed.length, 2);
  assert.equal(surface.takeVerifiedSubject(), undefined);
});

test('registration capture files require the exact origin, one-time cookie, and unexpired ceremony', async () => {
  let t = now;
  const surface = createPrivateCeremony({ origin, mode: 'registration', clock: () => t });
  const path = `${ownerPath}/owner-capture.html`;
  assert.equal((await surface.handle(request(path))).status, 404);
  const first = await launch(surface);
  assert.equal(first.headers.get('location'), path);
  const cookie = first.headers.get('set-cookie').split(';')[0];
  const headers = { cookie };
  const html = await surface.handle(request(path, { headers }));
  assert.equal(html.status, 200);
  assert.match(html.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(html.headers.get('content-security-policy'), /form-action 'none'/);
  assert.match(await html.text(), /owner-capture\.js/);
  assert.match(await (await surface.handle(request(`${ownerPath}/owner-capture.js`, { headers }))).text(), /navigator.credentials.create/);
  for (const bad of [new Request('https://other.invalid' + path, { headers }), request(path + '?mode=override', { headers }),
    request(path, { headers, method: 'POST' }), request('/auth/callback', { headers }),
    request(path, { headers: { cookie: `${cookie}; ${cookie}` } })]) {
    assert.equal((await surface.handle(bad)).status, 404);
  }
  t += 5 * 60 * 1000;
  assert.equal((await surface.handle(request(path, { headers }))).status, 404);
});

function operatorFixture() {
  const p = plan();
  const stage = new DatabaseSync(':memory:');
  const disposable = new DatabaseSync(':memory:');
  for (const db of [stage, disposable]) for (const sql of migrations) db.exec(sql);
  const databaseNames = new Map([[p.databaseId, [p.database, stage]], [p.restoreDatabaseId, [p.restoreDatabase, disposable]]]);
  const calls = [];
  let controlOverride = {};
  let providerOverride;
  const operator = createFreeStageOperator(p, {
    token: 'synthetic-api-token-only', clock: () => now,
    readControl: async ({ targetId }) => ({ accountId: p.accountId, targetId, targetName: databaseNames.get(targetId)[0],
      origin: p.origin, schemaVerified: true, isolated: true, replicationDisabled: true, detached: true, sourceQuiesced: true, observedAt: now, plan: 'free',
      usage: { observedAt: now, requests: 0, rowsRead: 0, rowsWritten: 0, storageBytes: 0, cpuMaxMs: 0,
        extraSpendCents: 0, providerBlocked: false, authOrPrivacyFailure: false }, ...controlOverride }),
    transport: async (url, options) => {
      const u = new URL(url);
      const id = u.pathname.split('/')[7];
      const target = databaseNames.get(id);
      assert.equal(u.origin, 'https://api.cloudflare.com');
      assert.ok(u.pathname.startsWith(`/client/v4/accounts/${p.accountId}/d1/database/`));
      assert.ok(target);
      assert.equal(options.redirect, 'error');
      assert.equal(options.headers.authorization, 'Bearer synthetic-api-token-only');
      calls.push({ id, method: options.method });
      if (providerOverride) return providerOverride(options);
      if (options.method === 'GET') return Response.json({ success: true, errors: [], result: { uuid: id, name: target[0], version: 'production', read_replication: { mode: 'disabled' } } });
      const query = JSON.parse(options.body);
      assert.ok(query.params.every(v => typeof v === 'string'));
      const results = target[1].prepare(query.sql).all(...query.params);
      return Response.json({ success: true, errors: [], result: [{ success: true, meta: { served_by_primary: true }, results }] });
    },
  });
  function review(action, targetId = p.databaseId) {
    return { action, targetId, ownerSubject: owner, reviewRef: 'SYNTHETIC-action-review', planSha256: operator.planSha256, issuedAt: now, expiresAt: now + 60000 };
  }
  return { p, operator, review, calls, stage, disposable,
    setControl: value => { controlOverride = value; }, setProvider: value => { providerOverride = value; },
    close() { stage.close(); disposable.close(); } };
}

// Synthetic none-attestation data. The accepted verifier still parses the
// real ES256 COSE public key, challenge, origin, RP hash, UP and UV flags.
function registration(options, marker) {
  const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const point = publicKey.export({ format: 'jwk' });
  const cose = new Map([[1, 2], [3, -7], [-1, 1],
    [-2, Buffer.from(point.x, 'base64url')], [-3, Buffer.from(point.y, 'base64url')]]);
  const id = Buffer.alloc(32, marker);
  const authData = Buffer.concat([
    createHash('sha256').update(options.rp.id).digest(),
    Buffer.from([0x45]), Buffer.alloc(4), Buffer.alloc(16), Buffer.from([0, id.length]), id, encodeCBOR(cose),
  ]);
  const attestation = new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]);
  return { id: id.toString('base64url'), rawId: id.toString('base64url'), type: 'public-key', clientExtensionResults: {},
    response: {
      clientDataJSON: Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin })).toString('base64url'),
      attestationObject: Buffer.from(encodeCBOR(attestation)).toString('base64url'),
    },
  };
}

test('D1 operator rejects wrong scope, live target, expiry, provider identity and redirected data before bootstrap', async t => {
  const f = operatorFixture();
  t.after(f.close);
  const approval = f.review('initialize-owner');
  await assert.rejects(f.operator.initializeOwner({ ...approval, targetId: f.p.restoreDatabaseId }, targetIdentity), /operator_review/);
  await assert.rejects(f.operator.initializeOwner({ ...approval, expiresAt: now }, targetIdentity), /operator_review_expired/);
  f.setControl({ detached: false });
  await assert.rejects(f.operator.initializeOwner(approval, targetIdentity), /operator_target_attached/);
  f.setControl({ usage: { observedAt: now, requests: 0, rowsRead: 0, rowsWritten: 0, storageBytes: 0, cpuMaxMs: 0,
    extraSpendCents: 1, providerBlocked: false, authOrPrivacyFailure: false } });
  await assert.rejects(f.operator.initializeOwner(approval, targetIdentity), /operator_budget_stop/);
  assert.equal(f.calls.length, 0);
  f.setControl({});
  f.setProvider(() => Response.json({ success: true, errors: [], result: { uuid: f.p.restoreDatabaseId, name: f.p.database } }));
  await assert.rejects(f.operator.initializeOwner(approval, targetIdentity), /d1_target_mismatch/);
  f.setProvider(() => new Response('synthetic private provider content', { status: 302 }));
  await assert.rejects(f.operator.initializeOwner(approval, targetIdentity), /^Error: d1_result_unknown_reconcile$/);
  assert.ok(f.calls.every(c => c.method === 'GET'));
});

test('SQLite-backed staging operator initializes only the owner, grants that account, revokes with a backup, and pauses sessions', async t => {
  const f = operatorFixture();
  t.after(f.close);
  const approval = f.review('initialize-owner');
  await assert.rejects(f.operator.initializeOwner(approval, { ...targetIdentity, subject: 'wrong' }), /owner_subject_mismatch/);
  await assert.rejects(f.operator.initializeOwner(approval, targetIdentity), /owner_subject_not_verified/);
  const verified = await discoverOwner();
  assert.deepEqual(await f.operator.initializeOwner(approval, verified), { initialized: true });
  assert.deepEqual(await f.operator.initializeOwner(approval, verified), { initialized: true });
  const row = f.stage.prepare('SELECT subject FROM staging_audience').all();
  assert.equal(row.length, 1);
  assert.equal(row[0].subject, owner);
  const insert = f.stage.prepare('INSERT INTO accounts(id,issuer,subject,created_at) VALUES(?,?,?,unixepoch())');
  insert.run(admin, googleIssuer, owner);
  insert.run(member, googleIssuer, 'another-account');
  await assert.rejects(f.operator.grantOwner(f.review('grant-owner'), member), /d1_write_not_reconciled/);
  await f.operator.grantOwner(f.review('grant-owner'), admin);
  await assert.rejects(f.operator.enrollOwner(f.review('enroll-owner'), admin, async () => [], async () => ({})), /registration_rejected/);
  assert.equal(f.stage.prepare('SELECT count(*) n FROM staging_credentials').get().n, 0);
  const primary = (await f.operator.enrollOwner(f.review('enroll-owner'), admin, async () => [],
    async ({ options }) => registration(options, 1))).credentialId;
  await assert.rejects(f.operator.revokeOwner(f.review('revoke-owner'), admin, primary, 'b'.repeat(43)), /d1_write_not_reconciled/);
  await assert.rejects(f.operator.enrollOwner(f.review('enroll-owner'), admin, async () => [],
    async ({ options }) => registration(options, 1)), /credential_reused/);
  const backup = (await f.operator.enrollOwner(f.review('enroll-owner'), admin, async () => [],
    async ({ options }) => registration(options, 2))).credentialId;
  await f.operator.revokeOwner(f.review('revoke-owner'), admin, primary, backup);
  assert.equal(f.stage.prepare('SELECT active FROM staging_credentials WHERE id=?').get(primary).active, 0);
  f.stage.prepare('INSERT INTO sessions(token_hash, account_id, generation, issued_at, expires_at, last_seen) VALUES(?,?,?,unixepoch(),unixepoch()+3600,unixepoch())')
    .run('0'.repeat(64), admin, 'synthetic-stage');
  assert.deepEqual(await f.operator.pauseOwner(f.review('pause-owner')), { audiencePaused: true, staticRouteDetached: false });
  assert.equal(f.stage.prepare('SELECT enabled FROM staging_audience').get().enabled, 0);
  assert.ok(f.stage.prepare('SELECT revoked_at FROM sessions').get().revoked_at);
  assert.ok(f.calls.every(c => c.id === f.p.databaseId));
});

test('detached recovery executes validated history only on a distinct empty database and never promotes it', async t => {
  const f = operatorFixture();
  const { snapshot, authority, approval } = recoveryFixture();
  t.after(f.close);
  f.setControl({ sourceQuiesced: false });
  const review = f.review('restore-disposable', f.p.restoreDatabaseId);
  await assert.rejects(f.operator.restoreDisposable(review, snapshot, authority, approval), /operator_source_live/);
  assert.equal(f.calls.length, 0);
  f.setControl({});
  const result = await f.operator.restoreDisposable(review, snapshot, authority, approval);
  assert.deepEqual(result, { verifiedLogicalState: true, eligibleForPromotion: false });
  assert.equal(f.disposable.prepare('SELECT email FROM accounts WHERE id=?').get(admin).email, null);
  assert.equal(f.stage.prepare('SELECT count(*) n FROM accounts').get().n, 0);
  assert.ok(f.calls.every(c => c.id === f.p.restoreDatabaseId));
  await assert.rejects(f.operator.restoreDisposable(review, snapshot, authority, approval), /d1_disposable_not_empty/);
});

test('Free configuration, exact migration bytes and private binding encodings are checked offline', async () => {
  const p = plan();
  assert.equal(reviewFreeConfiguration(p, active(p), inert).mode, 'offline-consistency-only');
  const paid = plan();
  Object.assign(paid.budget, { plan: 'paid', maxExtraSpendCents: 100, workerSpendLimitCents: 50, workerSpendLimitConfirmed: true });
  assert.throws(() => reviewFreeConfiguration(paid, active(paid), inert), /owner_free_only/);
  const stage = await migrationPreparation(root, p, 'staging');
  const detached = await migrationPreparation(root, p, 'disposable');
  assert.equal(stage.config.d1_databases[0].database_id, p.databaseId);
  assert.equal(detached.config.d1_databases[0].database_id, p.restoreDatabaseId);
  assert.equal(Object.keys(detached.migrations).length, 3);
  assert.equal(detached.config.routes, undefined);
  const bindings = newStageBindings(clientId, fakeSecret);
  validateStageBindings(bindings);
  assert.notEqual(bindings.CSRF_KEY, bindings.PKCE_KEY);
  assert.notEqual(bindings.AUTH_GENERATION, newStageBindings(clientId, fakeSecret).AUTH_GENERATION);
  assert.throws(() => validateStageBindings({ ...bindings, PKCE_KEY: bindings.CSRF_KEY }), /private_stage_generation_invalid/);
  assert.deepEqual(packagingArguments(join(root, 'candidate.json'), join(root, 'package')).slice(0, 3), ['versions', 'upload', '--dry-run']);
});
