// Outbound-only Linux host agent. Same security contract as the WordPress plugin:
// - Signs heartbeats and results with its per-asset HMAC secret (X-SiteOps-Site / X-SiteOps-Timestamp / X-SiteOps-Signature).
// - Verifies the approver's WebAuthn passkey assertion (ES256, UV=1) against SITE_OPS_MONITOR_APPROVER_KEYS on the edge.
// - Checks payload binding (site_id, home URL, expiry, closed allowlist) and records each job id before running.
// - Never evaluates shell commands or arbitrary parameters from the panel.
import http from 'node:http';
import os from 'node:os';
import { createHash, createHmac, timingSafeEqual, verify } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LINUX_JOBS = ['linux_security_patch', 'linux_clean_tmp', 'linux_service_reload', 'linux_verify'];

const fail = (error, extra = {}) => ({ ok: false, error, ...extra });

/** Host + path, lowercase, no trailing slash: identical comparison to the panel and WordPress plugin. */
export function urlKey(raw) {
  try {
    const u = new URL(raw);
    return (u.host + u.pathname).replace(/\/+$/, '').toLowerCase();
  } catch {
    return '';
  }
}

function readDistro() {
  try {
    if (existsSync('/etc/os-release')) {
      const m = readFileSync('/etc/os-release', 'utf8').match(/^PRETTY_NAME="?([^"\n]+)"?/m);
      if (m?.[1]) return m[1];
    }
  } catch {}
  return `${os.type()} ${os.release()}`;
}

export function loadConfig(env = process.env) {
  const stateDir = env.SITE_OPS_AGENT_STATE_DIR ?? '/state/linux-a';
  let fileCfg = {};
  const cfgPath = join(stateDir, 'agent-config.json');
  if (existsSync(cfgPath)) {
    try {
      fileCfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
    } catch {}
  }
  return {
    stateDir,
    panelUrl: fileCfg.panelUrl ?? env.SITE_OPS_MONITOR_URL ?? 'http://panel:8080',
    siteId: fileCfg.siteId ?? env.SITE_OPS_MONITOR_SITE_ID ?? '',
    secret: fileCfg.secret ?? env.SITE_OPS_MONITOR_SECRET ?? '',
    approverKeys: fileCfg.approverKeys ?? env.SITE_OPS_MONITOR_APPROVER_KEYS ?? '',
    agentUrl: fileCfg.agentUrl ?? env.SITE_OPS_AGENT_URL ?? 'http://linux-a:8090',
    environment: fileCfg.environment ?? env.SITE_OPS_AGENT_ENV ?? 'production',
    port: Number(fileCfg.port ?? env.SITE_OPS_AGENT_PORT ?? 8090),
    maintenanceLock: (fileCfg.maintenanceLock ?? env.SITE_OPS_AGENT_MAINTENANCE_LOCK) === '1',
    readOnlyRoot: (fileCfg.readOnlyRoot ?? env.SITE_OPS_AGENT_READ_ONLY_ROOT) === '1',
  };
}

export function ensureHostState(stateDir) {
  mkdirSync(stateDir, { recursive: true });
  const tmpDir = join(stateDir, 'tmp');
  mkdirSync(tmpDir, { recursive: true });
  const stateFile = join(stateDir, 'host-state.json');
  if (!existsSync(stateFile)) {
    for (const name of ['stale-1.tmp', 'stale-2.tmp', 'stale-3.tmp']) {
      writeFileSync(join(tmpDir, name), `temp-${name}\n`);
    }
    const initial = {
      distro: readDistro(),
      packages: {
        pending_security: [
          { name: 'openssl', from: '3.3.2-r0', to: '3.3.3-r0' },
          { name: 'curl', from: '8.11.0-r0', to: '8.11.1-r0' },
        ],
        installed_patches: [],
      },
      services: [
        { name: 'nginx', active: true, reloads: 0 },
        { name: 'sshd', active: true, reloads: 0 },
      ],
    };
    writeFileSync(stateFile, JSON.stringify(initial, null, 2));
  }
  return JSON.parse(readFileSync(stateFile, 'utf8'));
}

function saveHostState(stateDir, state) {
  writeFileSync(join(stateDir, 'host-state.json'), JSON.stringify(state, null, 2));
}

function readExecuted(stateDir) {
  const f = join(stateDir, 'executed.json');
  if (!existsSync(f)) return {};
  try {
    return JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    return {};
  }
}

function recordExecuted(stateDir, jobId) {
  const done = readExecuted(stateDir);
  const keys = Object.keys(done);
  if (keys.length >= 200) {
    for (const k of keys.slice(0, keys.length - 199)) delete done[k];
  }
  done[jobId] = Math.floor(Date.now() / 1000);
  writeFileSync(join(stateDir, 'executed.json'), JSON.stringify(done));
}

export function buildReport(cfg = loadConfig()) {
  const state = ensureHostState(cfg.stateDir);
  const tmpDir = join(cfg.stateDir, 'tmp');
  const tmpFiles = existsSync(tmpDir) ? readdirSync(tmpDir).length : 0;
  return {
    v: 1,
    adapter: 'linux',
    generated_at: new Date().toISOString(),
    home: cfg.agentUrl.endsWith('/') ? cfg.agentUrl : `${cfg.agentUrl}/`,
    environment: cfg.environment,
    host: {
      hostname: os.hostname(),
      distro: state.distro,
      kernel: os.release(),
      arch: os.arch(),
      uptime_s: Math.floor(os.uptime()),
    },
    runtime: {
      name: 'node',
      version: process.version.replace(/^v/, ''),
    },
    packages: state.packages,
    services: state.services,
    disk: {
      tmp_files: tmpFiles,
      free_mb: Math.round(os.freemem() / (1024 * 1024)),
    },
    flags: {
      maintenance_lock: Boolean(cfg.maintenanceLock),
      read_only_root: Boolean(cfg.readOnlyRoot),
    },
  };
}

/** Verifies the WebAuthn ES256 batch approval over sha256(manifest). Returns true or a Spanish error string. */
export function verifyApproval(payload, approval, approverKeysStr) {
  const a = approval && typeof approval === 'object' ? approval : {};
  for (const field of ['manifest', 'authenticator_data', 'client_data', 'signature']) {
    if (typeof a[field] !== 'string') return 'aprobación incompleta';
  }
  const payloadHash = createHash('sha256').update(payload).digest('hex');
  if (!a.manifest.split('\n').includes(payloadHash)) {
    return 'el job no está en la tanda aprobada';
  }
  let client;
  let auth;
  let sig;
  let cd;
  try {
    client = Buffer.from(a.client_data, 'base64');
    auth = Buffer.from(a.authenticator_data, 'base64');
    sig = Buffer.from(a.signature, 'base64');
    cd = JSON.parse(client.toString('utf8'));
  } catch {
    return 'la aprobación no corresponde a esta tanda';
  }
  const expectedChallenge = createHash('sha256').update(a.manifest).digest('base64url');
  const givenChallenge = String(cd?.challenge ?? '');
  if (
    cd?.type !== 'webauthn.get' ||
    Buffer.byteLength(givenChallenge) !== Buffer.byteLength(expectedChallenge) ||
    !timingSafeEqual(Buffer.from(givenChallenge), Buffer.from(expectedChallenge))
  ) {
    return 'la aprobación no corresponde a esta tanda';
  }
  if (auth.length < 37 || !(auth[32] & 0x04)) {
    return 'la passkey no verificó al usuario';
  }
  const signed = Buffer.concat([auth, createHash('sha256').update(client).digest()]);
  const entries = String(approverKeysStr ?? '').split(',').map((e) => e.trim()).filter(Boolean);
  for (const entry of entries) {
    const idx = entry.lastIndexOf(':');
    const keyB64 = idx >= 0 ? entry.slice(idx + 1).trim() : entry;
    try {
      const ok = verify('sha256', signed, { key: Buffer.from(keyB64, 'base64'), format: 'der', type: 'spki' }, sig);
      if (ok) return true;
    } catch {}
  }
  return 'la passkey no es de un aprobador de este sitio';
}

/** Validates a job envelope and returns `{ ok: true, payload }` or `{ ok: false, error }`. */
export function verifyJob(job, cfg = loadConfig()) {
  if (!String(cfg.approverKeys ?? '').trim()) {
    return fail('el sitio no tiene aprobadores configurados');
  }
  if (!job || typeof job !== 'object' || !job.id || typeof job.payload !== 'string' || !job.approval) {
    return fail('job mal formado');
  }
  const approved = verifyApproval(job.payload, job.approval, cfg.approverKeys);
  if (approved !== true) return fail(approved);
  let p;
  try {
    p = JSON.parse(job.payload);
  } catch {
    return fail('payload ilegible');
  }
  if (!p || p.v !== 1) return fail('payload ilegible');
  if (p.id !== job.id || p.site_id !== cfg.siteId) return fail('el job es para otro sitio');
  if (urlKey(p.home) !== urlKey(cfg.agentUrl)) return fail('el job es para otra URL (¿clon?)');
  if (Number(p.expires_at) < Date.now() / 1000) return fail('job vencido');
  if (!LINUX_JOBS.includes(p.type)) return fail('job fuera de la lista');
  return { ok: true, payload: p };
}

/** Executes one verified job at most once. */
export function runJob(job, cfg = loadConfig()) {
  const check = verifyJob(job, cfg);
  if (!check.ok) return check;
  const p = check.payload;
  const done = readExecuted(cfg.stateDir);
  if (done[p.id]) return fail('job ya ejecutado');
  recordExecuted(cfg.stateDir, p.id);

  const state = ensureHostState(cfg.stateDir);
  switch (p.type) {
    case 'linux_clean_tmp': {
      const tmpDir = join(cfg.stateDir, 'tmp');
      const files = existsSync(tmpDir) ? readdirSync(tmpDir) : [];
      for (const f of files) rmSync(join(tmpDir, f), { force: true });
      return { ok: true, removed: files.length };
    }
    case 'linux_security_patch': {
      const pending = state.packages.pending_security ?? [];
      const updated = pending.map((pkg) => `${pkg.name} ${pkg.from} → ${pkg.to}`);
      state.packages.installed_patches = [...(state.packages.installed_patches ?? []), ...updated];
      state.packages.pending_security = [];
      saveHostState(cfg.stateDir, state);
      return { ok: true, count: updated.length, updated };
    }
    case 'linux_service_reload': {
      const name = String(p.params?.service ?? '');
      const svc = (state.services ?? []).find((s) => s.name === name);
      if (!svc) return fail(`servicio no registrado: ${name}`);
      svc.reloads = (svc.reloads ?? 0) + 1;
      svc.active = true;
      saveHostState(cfg.stateDir, state);
      return { ok: true, service: name, active: true, reloads: svc.reloads };
    }
    case 'linux_verify': {
      const down = (state.services ?? []).filter((s) => !s.active).map((s) => s.name);
      if (down.length) return fail(`servicios caídos: ${down.join(', ')}`);
      return {
        ok: true,
        hostname: os.hostname(),
        kernel: os.release(),
        services_ok: true,
        pending_security: (state.packages.pending_security ?? []).length,
      };
    }
    default:
      return fail('job fuera de la lista');
  }
}

async function signedPost(cfg, path, payload) {
  const body = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = createHmac('sha256', cfg.secret).update(`${ts}.${body}`).digest('hex');
  const base = cfg.panelUrl.replace(/\/+$/, '');
  return fetch(`${base}/${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-siteops-site': cfg.siteId,
      'x-siteops-timestamp': ts,
      'x-siteops-signature': sig,
    },
    body,
    signal: AbortSignal.timeout(30_000),
  });
}

let inFlight = false;
let pendingKick = false;

export async function sendHeartbeat(cfg = loadConfig()) {
  if (!cfg.siteId || !cfg.secret) return { status: 0, error: 'unconfigured' };
  if (inFlight) {
    pendingKick = true;
    return { status: 202 };
  }
  inFlight = true;
  let lastStatus = 0;
  try {
    for (let round = 0; round < 10; round++) {
      pendingKick = false;
      const res = await signedPost(cfg, 'api/heartbeat', buildReport(cfg));
      lastStatus = res.status;
      if (!res.ok) break;
      const body = await res.json().catch(() => ({}));
      const jobs = Array.isArray(body.jobs) ? body.jobs : [];
      if (jobs.length) {
        pendingKick = true; // mirror the WordPress plugin: follow up with a fresh report after running jobs
        for (const job of jobs) {
          const result = runJob(job, cfg);
          await signedPost(cfg, 'api/jobs/result', {
            home: cfg.agentUrl.endsWith('/') ? cfg.agentUrl : `${cfg.agentUrl}/`,
            job_id: String(job.id ?? ''),
            ok: Boolean(result.ok),
            result,
          });
          if (!result.ok) break;
        }
      }
      if (!pendingKick) break;
    }
    writeFileSync(join(cfg.stateDir, 'last-heartbeat.json'), JSON.stringify({ at: new Date().toISOString(), result: lastStatus }));
    return { status: lastStatus };
  } finally {
    inFlight = false;
  }
}

export function startAgentServer(cfg = loadConfig()) {
  ensureHostState(cfg.stateDir);
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://agent');
    if (req.method === 'GET' && url.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, adapter: 'linux' }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/kick') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      sendHeartbeat(loadConfig()).catch(() => {});
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'not_found' }));
  });
  server.listen(cfg.port, () => {
    sendHeartbeat(loadConfig()).catch(() => {});
  });
  setInterval(() => sendHeartbeat(loadConfig()).catch(() => {}), 3600_000).unref();
  return server;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = process.argv[2];
  if (arg === '--heartbeat') {
    const r = await sendHeartbeat(loadConfig());
    console.log(JSON.stringify(r));
  } else if (arg === '--run-job') {
    const job = JSON.parse(Buffer.from(process.argv[3], 'base64').toString('utf8'));
    console.log(JSON.stringify(runJob(job, loadConfig())));
  } else {
    startAgentServer(loadConfig());
  }
}
