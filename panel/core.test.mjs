import assert from 'node:assert/strict';
import { createHash, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { assetCapabilities, assetSummary, assetWarnings, planAsset } from './adapters.mjs';
import { checkPassword, checkSession, makeSession } from './auth.mjs';
import { allow } from './limit.mjs';
import { buildReport, ensureHostState, runJob } from '../agent/linux-agent.mjs';

function makeWebAuthnKey() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const spki = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  return { privateKey, spki, line: `Tester:${spki}` };
}

function signManifest(manifest, privateKey, { userVerified = true } = {}) {
  const auth = Buffer.alloc(37);
  auth[32] = 0x01 | (userVerified ? 0x04 : 0x00);
  const client = Buffer.from(JSON.stringify({
    type: 'webauthn.get',
    challenge: createHash('sha256').update(manifest).digest('base64url'),
    origin: 'http://localhost:8080',
  }));
  const data = Buffer.concat([auth, createHash('sha256').update(client).digest()]);
  const signature = sign('sha256', data, privateKey);
  return {
    manifest,
    authenticator_data: auth.toString('base64'),
    client_data: client.toString('base64'),
    signature: signature.toString('base64'),
  };
}

test('auth: session token and password verification', () => {
  const pw = 'super-secret-password';
  assert.equal(checkPassword(pw, pw), true);
  assert.equal(checkPassword('wrong', pw), false);
  assert.equal(checkPassword('', pw), false);

  const token = makeSession(pw);
  assert.equal(checkSession(token, pw), true);
  assert.equal(checkSession(token, 'other-password'), false);
  assert.equal(checkSession(`${token}x`, pw), false);
  assert.equal(checkSession('100.invalid', pw), false);
});

test('limit: fixed-window limiter isolates keys and windows', () => {
  const k = `unit:${Date.now()}`;
  assert.equal(allow(k, 2, 60_000), true);
  assert.equal(allow(k, 2, 60_000), true);
  assert.equal(allow(k, 2, 60_000), false);
  assert.equal(allow(`${k}:other`, 2, 300_000), true);
});

test('adapters: WordPress, cPanel and Linux planning + rule exclusions', () => {
  const fresh = new Date().toISOString();
  const wpSite = { siteurl: 'http://wp-a', environment: 'production', channels: 'wp', received_at: fresh };
  const wpReport = {
    environment: 'production',
    wp: { version: '6.9.4', updates: ['7.0.1', '6.9.12'] },
    php: { version: '8.3.36', sapi: 'apache2handler' },
    flags: { disallow_file_mods: false, auto_updater_disabled: false, fs_method: 'direct' },
    plugins: [{ file: 'akismet/akismet.php', version: '5.6', update: '5.7.2' }],
    admins: [{ user_login: 'admin' }],
  };

  const coreSteps = planAsset('core-minor', wpSite, wpReport);
  assert.equal(Array.isArray(coreSteps), true);
  assert.deepEqual(coreSteps.map((s) => s.type), ['backup_db', 'block_upgrade', 'probe_upgrade', 'core_update_minor', 'verify', 'http_check']);
  assert.equal(coreSteps[3].params.version, '6.9.12', 'must stay on 6.9 branch');

  // Exclusions by rule
  assert.equal(
    planAsset('core-minor', wpSite, { ...wpReport, flags: { ...wpReport.flags, disallow_file_mods: true } }),
    'DISALLOW_FILE_MODS activo',
  );
  assert.equal(planAsset('core-minor', { ...wpSite, received_at: null }, wpReport), 'desconocido: sin heartbeat reciente');

  // Input validation rejects traversal or bad PHP versions
  assert.throws(() => planAsset('plugin:../../wp-config.php', wpSite, wpReport), /archivo de plugin inválido/);
  assert.throws(() => planAsset('php:8.3;rm -rf', { ...wpSite, channels: 'wp,cpanel', cpanel_url: 'http://cpanel' }, wpReport), /versión de PHP inválida/);

  // Linux adapter planning
  const linuxSite = { siteurl: 'http://linux-a:8090', environment: 'production', channels: 'linux', received_at: fresh };
  const linuxReport = {
    adapter: 'linux',
    environment: 'production',
    host: { hostname: 'linux-a', distro: 'Alpine Linux 3.21', kernel: '6.6.0', arch: 'x64' },
    runtime: { name: 'node', version: '24.0.0' },
    packages: { pending_security: [{ name: 'openssl', from: '3.3.2-r0', to: '3.3.3-r0' }] },
    services: [{ name: 'nginx', active: true }],
    disk: { tmp_files: 3 },
    flags: { maintenance_lock: false, read_only_root: false },
  };

  const patchSteps = planAsset('linux-patch', linuxSite, linuxReport);
  assert.deepEqual(patchSteps.map((s) => s.type), ['linux_clean_tmp', 'linux_security_patch', 'linux_verify', 'agent_health_check']);
  assert.equal(
    planAsset('linux-patch', linuxSite, { ...linuxReport, flags: { maintenance_lock: true } }),
    'MAINTENANCE_LOCK activo',
  );
  assert.throws(() => planAsset('linux-service:nginx;id', linuxSite, linuxReport), /nombre de servicio inválido/);

  // Cross-adapter health-audit works on both WordPress and Linux
  assert.deepEqual(planAsset('health-audit', wpSite, wpReport).map((s) => s.type), ['verify', 'http_check']);
  assert.deepEqual(planAsset('health-audit', linuxSite, linuxReport).map((s) => s.type), ['linux_verify', 'agent_health_check']);

  // Summaries and warnings
  assert.equal(assetSummary(linuxSite, linuxReport).adapter, 'linux');
  assert.equal(assetCapabilities(linuxSite, linuxReport).includes('linux.security.patch'), true);
  assert.equal(assetWarnings(linuxSite, linuxReport, null).some((w) => w.text.includes('openssl')), true);
});

test('linux-agent: verifies WebAuthn passkey, enforces allowlist and idempotency', () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'siteops-linux-agent-'));
  ensureHostState(stateDir);
  const approver = makeWebAuthnKey();
  const stranger = makeWebAuthnKey();
  const cfg = {
    stateDir,
    panelUrl: 'http://panel:8080',
    siteId: 'site-linux-1',
    secret: 'secret-1',
    approverKeys: approver.line,
    agentUrl: 'http://linux-a:8090',
    environment: 'production',
  };

  const initialReport = buildReport(cfg);
  assert.equal(initialReport.disk.tmp_files, 3);
  assert.equal(initialReport.packages.pending_security.length, 2);

  const makeSignedJob = (type, params = {}, overrides = {}) => {
    const id = overrides.id ?? `job-${type}`;
    const payload = JSON.stringify({
      v: 1,
      id,
      batch_id: 'batch-1',
      site_id: overrides.site_id ?? cfg.siteId,
      home: overrides.home ?? cfg.agentUrl,
      type,
      params,
      expires_at: overrides.expires_at ?? Math.floor(Date.now() / 1000) + 3600,
    });
    const manifest = createHash('sha256').update(payload).digest('hex');
    const approval = signManifest(manifest, overrides.privateKey ?? approver.privateKey, {
      userVerified: overrides.userVerified ?? true,
    });
    return { id, payload, approval };
  };

  // Stranger passkey rejected
  assert.equal(runJob(makeSignedJob('linux_verify', {}, { privateKey: stranger.privateKey }), cfg).error, 'la passkey no es de un aprobador de este sitio');
  // Unverified user (UV=0) rejected
  assert.equal(runJob(makeSignedJob('linux_verify', {}, { userVerified: false }), cfg).error, 'la passkey no verificó al usuario');
  // Wrong target URL rejected
  assert.equal(runJob(makeSignedJob('linux_verify', {}, { home: 'http://clone-linux:8090' }), cfg).error, 'el job es para otra URL (¿clon?)');
  // Unknown job type rejected
  assert.equal(runJob(makeSignedJob('shell_exec'), cfg).error, 'job fuera de la lista');

  // Valid clean_tmp + security_patch + service_reload + verify
  const cleanJob = makeSignedJob('linux_clean_tmp');
  const cleanRes = runJob(cleanJob, cfg);
  assert.equal(cleanRes.ok, true);
  assert.equal(cleanRes.removed, 3);
  // Replay of same job id rejected
  assert.equal(runJob(cleanJob, cfg).error, 'job ya ejecutado');
  // Tampered payload rejected
  assert.equal(
    runJob({ ...cleanJob, payload: cleanJob.payload.replace('linux_clean_tmp', 'linux_verify') }, cfg).error,
    'el job no está en la tanda aprobada',
  );

  const patchRes = runJob(makeSignedJob('linux_security_patch'), cfg);
  assert.equal(patchRes.ok, true);
  assert.equal(patchRes.count, 2);

  const reloadRes = runJob(makeSignedJob('linux_service_reload', { service: 'nginx' }), cfg);
  assert.equal(reloadRes.ok, true);
  assert.equal(reloadRes.reloads, 1);

  const afterReport = buildReport(cfg);
  assert.equal(afterReport.disk.tmp_files, 0);
  assert.equal(afterReport.packages.pending_security.length, 0);
});
