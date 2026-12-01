// Batches: propose → approve (passkey on the approver's device, not the panel) → run step by step → one ClickUp comment.
import { createHash, randomUUID, verify } from 'node:crypto';
import { decryptSecret } from './crypto.mjs';
import { auditEvent, db, now, siteUrl } from './store.mjs';
import { log } from './log.mjs';

const JOB_TTL_S = 24 * 3600;
const SITE_STEP_TIMEOUT_MS = 30 * 60_000;
// A released step waits for the site's next heartbeat (hourly). 90 min leaves room for one missed kick.
const RELEASED_TIMEOUT_MS = 90 * 60_000;
export const STALE_MS = 3 * 3600_000; // heartbeat is hourly: 3 missed = unknown

/**
 * Approver passkeys: comma-separated "Name:<SPKI base64 of the P-256 public key>", as /approvers prints them.
 * The same line goes in each site's EON_MONITOR_APPROVER_KEYS.
 */
export const approverKeys = () =>
  (process.env.APPROVER_KEYS ?? '').split(',').map((k) => k.trim()).filter(Boolean).map((entry) => {
    const i = entry.lastIndexOf(':');
    return { name: i > 0 ? entry.slice(0, i) : 'sin nombre', key: entry.slice(i + 1) };
  });

/** What one passkey touch covers: the sha256 of each signed payload of the batch, one per line. */
export const manifestOf = (payloads) => payloads.map((p) => createHash('sha256').update(p).digest('hex')).join('\n');

/**
 * WebAuthn assertion check (ES256): clientData challenge = sha256(manifest), user verified (fingerprint/PIN),
 * signature over authenticatorData || sha256(clientDataJSON). Returns the approver's name or null.
 * No rpId/origin check: a passkey only signs for the domain it was created on.
 */
export function approvalSigner(manifest, a) {
  try {
    const client = Buffer.from(a.client_data, 'base64');
    const auth = Buffer.from(a.authenticator_data, 'base64');
    const cd = JSON.parse(client.toString('utf8'));
    if (cd.type !== 'webauthn.get' || cd.challenge !== createHash('sha256').update(manifest).digest('base64url')) return null;
    if (auth.length < 37 || !(auth[32] & 0x04)) return null;
    const data = Buffer.concat([auth, createHash('sha256').update(client).digest()]);
    const sig = Buffer.from(a.signature, 'base64');
    const signer = approverKeys().find(({ key }) => {
      try {
        return verify('sha256', data, { key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' }, sig);
      } catch {
        return false;
      }
    });
    return signer?.name ?? null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- proposals

const q = {
  site: db.prepare('SELECT * FROM sites WHERE id = ?'),
  sites: db.prepare('SELECT s.*, st.received_at, st.report FROM sites s LEFT JOIN site_state st ON st.site_id = s.id ORDER BY s.label'),
  activeSites: db.prepare(
    `SELECT DISTINCT st.site_id FROM steps st JOIN batches b ON b.id = st.batch_id WHERE b.status IN ('proposed', 'running')`,
  ),
  insertBatch: db.prepare(
    'INSERT INTO batches (id, title, plan, clickup_task, status, exclusions, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ),
  insertStep: db.prepare(
    `INSERT INTO steps (id, batch_id, seq, site_id, executor, type, payload, status, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
  ),
  batch: db.prepare('SELECT * FROM batches WHERE id = ?'),
  batches: db.prepare('SELECT * FROM batches ORDER BY created_at DESC LIMIT 50'),
  steps: db.prepare('SELECT * FROM steps WHERE batch_id = ? ORDER BY seq'),
  step: db.prepare('SELECT * FROM steps WHERE id = ?'),
  setStep: db.prepare('UPDATE steps SET status = ?, result = ?, updated_at = ? WHERE id = ?'),
  setBatch: db.prepare('UPDATE batches SET status = ?, finished_at = ? WHERE id = ?'),
  approveBatch: db.prepare(`UPDATE batches SET status = 'running', approval = ?, approved_by = ?, approved_at = ? WHERE id = ? AND status = 'proposed'`),
  setReport: db.prepare('UPDATE batches SET report_status = ? WHERE id = ?'),
  cancelSteps: db.prepare(`UPDATE steps SET status = 'cancelled', updated_at = ? WHERE batch_id = ? AND status IN ('pending', 'released')`),
  releasedFor: db.prepare(
    `SELECT st.* FROM steps st JOIN batches b ON b.id = st.batch_id
     WHERE st.site_id = ? AND st.status = 'released' AND st.executor = 'site' AND b.status = 'running' ORDER BY b.created_at, st.seq`,
  ),
  runningSite: db.prepare(`SELECT * FROM steps WHERE status = 'running' AND executor = 'site'`),
  releasedSite: db.prepare(`SELECT * FROM steps WHERE status = 'released' AND executor = 'site'`),
  runningPanel: db.prepare(`SELECT * FROM steps WHERE status = 'running' AND executor = 'panel'`),
};

const branch = (v) => v.split('.').slice(0, 2).join('.');
const cmpVersion = (a, b) => {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
};

/** Steps for one site, or a string saying why the site is left out. Exceptions stop by rule, not by opinion. */
function planSite(plan, site, report) {
  const fresh = site.received_at && Date.now() - Date.parse(site.received_at) < STALE_MS;
  if (!fresh) return 'desconocido: sin heartbeat reciente';
  const channels = site.channels.split(',').map((c) => c.trim());
  const admins = (report.admins ?? []).map((a) => a.user_login);

  if (plan.startsWith('php:')) {
    if (!channels.includes('cpanel') || !site.cpanel_url) return 'sin canal cpanel';
    return [
      { executor: 'panel', type: 'set_php', params: { version: plan.slice(4) } },
      { executor: 'panel', type: 'http_check' },
    ];
  }

  if (!channels.includes('wp')) return 'sin canal wp';
  const f = report.flags ?? {};
  if (f.disallow_file_mods) return 'DISALLOW_FILE_MODS activo';
  if (f.automatic_updater_disabled || f.auto_updater_disabled) return 'auto-update apagado a propósito';
  if (f.fs_method !== 'direct') return `fs_method=${f.fs_method}: el upgrader pediría credenciales`;

  if (plan === 'block-upgrade') {
    return [
      { executor: 'site', type: 'block_upgrade' },
      { executor: 'panel', type: 'probe_upgrade' },
    ];
  }
  if (plan === 'core-minor') {
    const current = report.wp.version;
    const target = (report.wp.updates ?? [])
      .filter((v) => branch(v) === branch(current) && cmpVersion(v, current) > 0)
      .sort(cmpVersion)
      .pop();
    if (!target) return `sin update en la rama ${branch(current)} (no se salta de rama)`;
    return [
      { executor: 'site', type: 'backup_db' },
      { executor: 'site', type: 'block_upgrade' },
      { executor: 'panel', type: 'probe_upgrade' },
      { executor: 'site', type: 'core_update_minor', params: { from: current, version: target } },
      { executor: 'site', type: 'verify', params: { admins } },
      { executor: 'panel', type: 'http_check' },
    ];
  }
  if (plan.startsWith('plugin:')) {
    const file = plan.slice(7);
    const plugin = (report.plugins ?? []).find((p) => p.file === file);
    if (!plugin) return `plugin ${file} no instalado`;
    if (!plugin.update) return `plugin ${file} sin update`;
    return [
      { executor: 'site', type: 'backup_db' },
      { executor: 'site', type: 'plugin_update', params: { file, from: plugin.version, version: plugin.update } },
      { executor: 'site', type: 'verify', params: { admins } },
      { executor: 'panel', type: 'http_check' },
    ];
  }
  throw new Error(`plan desconocido: ${plan}`);
}

const SIGNED = new Set(['backup_db', 'block_upgrade', 'core_update_minor', 'plugin_update', 'verify', 'set_php']);

/** Creates a proposed batch. `siteUrls` = list of registered siteurls, or ['all']. */
export function propose({ plan, siteUrls, title, clickupTask }) {
  const all = q.sites.all();
  const chosen = siteUrls.includes('all') ? all : siteUrls.map((u) => {
    const s = all.find((x) => x.siteurl === u);
    if (!s) throw new Error(`sitio no registrado: ${u}`);
    return s;
  });
  const busy = new Set(q.activeSites.all().map((r) => r.site_id));
  const batchId = randomUUID();
  const expiresAt = Math.floor(Date.now() / 1000) + JOB_TTL_S;
  const exclusions = [];
  const steps = [];
  for (const site of chosen) {
    const planned = busy.has(site.id) ? 'ya tiene un batch activo' : planSite(plan, site, site.report ? JSON.parse(site.report) : {});
    if (typeof planned === 'string') {
      exclusions.push({ site: site.siteurl, reason: planned });
      continue;
    }
    for (const s of planned) {
      const id = randomUUID();
      const payload = SIGNED.has(s.type)
        ? JSON.stringify({ v: 1, id, batch_id: batchId, site_id: site.id, home: site.siteurl, type: s.type, params: s.params ?? {}, expires_at: expiresAt })
        : null;
      steps.push({ id, site, ...s, payload });
    }
  }
  if (!steps.length) return { batch: null, exclusions };
  db.exec('BEGIN');
  try {
    q.insertBatch.run(batchId, title ?? plan, plan, clickupTask ?? null, 'proposed', JSON.stringify(exclusions), now());
    steps.forEach((s, i) => q.insertStep.run(s.id, batchId, i, s.site.id, s.executor, s.type, s.payload, now()));
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  auditEvent('admin', 'batch.proposed', batchId, { plan, steps: steps.length, excluded: exclusions.length });
  log('info', 'batch.proposed', { batch_id: batchId, plan, steps: steps.length, excluded: exclusions.length });
  return { batch: batchId, exclusions, steps: steps.length };
}

// ---------------------------------------------------------------- views

const signedPayloads = (batchId) => q.steps.all(batchId).filter((s) => s.payload).map((s) => s.payload);

export function batchView(id) {
  const b = q.batch.get(id);
  if (!b) return null;
  const sites = Object.fromEntries(q.sites.all().map((s) => [s.id, s.siteurl]));
  return {
    ...b,
    exclusions: JSON.parse(b.exclusions),
    approval: b.approval ? JSON.parse(b.approval) : null,
    manifest: manifestOf(signedPayloads(id)),
    steps: q.steps.all(id).map((s) => ({
      id: s.id,
      seq: s.seq,
      site: sites[s.site_id],
      executor: s.executor,
      type: s.type,
      payload: s.payload,
      status: s.status,
      result: s.result ? JSON.parse(s.result) : null,
      updated_at: s.updated_at,
    })),
  };
}

export const listBatches = () => q.batches.all().map((b) => batchView(b.id));

// ---------------------------------------------------------------- approval

/** `assertion`: {authenticator_data, client_data, signature} in base64, from navigator.credentials.get(). */
export function approve(batchId, assertion) {
  const b = q.batch.get(batchId);
  if (!b) return { status: 404, error: 'la tanda no existe' };
  if (b.status !== 'proposed') return { status: 409, error: `la tanda está en estado ${b.status}` };
  const payloads = signedPayloads(batchId);
  if (payloads.some((p) => JSON.parse(p).expires_at < Date.now() / 1000)) return { status: 409, error: 'los jobs vencieron: proponé la tanda de nuevo' };
  const approval = {
    manifest: manifestOf(payloads),
    authenticator_data: String(assertion?.authenticator_data ?? ''),
    client_data: String(assertion?.client_data ?? ''),
    signature: String(assertion?.signature ?? ''),
  };
  const signer = approvalSigner(approval.manifest, approval);
  if (!signer) return { status: 403, error: 'la passkey no es de un aprobador registrado o no verificó al usuario' };
  const changed = q.approveBatch.run(JSON.stringify(approval), signer, now(), batchId);
  if (changed.changes !== 1) return { status: 409, error: 'la tanda ya fue aprobada o cambió de estado' };
  auditEvent(signer, 'batch.approved', batchId, { plan: b.plan });
  log('info', 'batch.approved', { batch_id: batchId, by: signer, plan: b.plan });
  advance(batchId);
  return { status: 200 };
}

export function cancel(batchId) {
  const b = q.batch.get(batchId);
  if (!b || !['proposed', 'running'].includes(b.status)) return false;
  auditEvent('admin', 'batch.cancelled', batchId, { previous: b.status });
  log('info', 'batch.cancelled', { batch_id: batchId, previous: b.status });
  finish(batchId, 'cancelled');
  return true;
}

// ---------------------------------------------------------------- execution

/** Jobs the site takes on its heartbeat. Marked running: delivered once, the plugin never runs an id twice. */
export function takeJobs(siteId) {
  return q.releasedFor.all(siteId).map((s) => {
    q.setStep.run('running', null, now(), s.id);
    return { id: s.id, payload: s.payload, approval: JSON.parse(q.batch.get(s.batch_id).approval) };
  });
}

export function siteResult(siteId, stepId, ok, result) {
  const s = q.step.get(String(stepId));
  if (!s || s.site_id !== siteId || s.status !== 'running') return false;
  q.setStep.run(ok ? 'ok' : 'failed', JSON.stringify(result ?? null), now(), s.id);
  advance(s.batch_id);
  return true;
}

export function advance(batchId) {
  const b = q.batch.get(batchId);
  if (b?.status !== 'running') return;
  const steps = q.steps.all(batchId);
  if (steps.some((s) => s.status === 'failed')) return finish(batchId, 'failed');
  const next = steps.find((s) => s.status !== 'ok');
  if (!next) return finish(batchId, 'done');
  if (next.status !== 'pending') return; // released or running: waiting
  const site = q.site.get(next.site_id);
  if (next.executor === 'site') {
    q.setStep.run('released', null, now(), next.id);
    kick(site);
    return;
  }
  q.setStep.run('running', null, now(), next.id);
  runPanelStep(next, site)
    .catch((err) => ({ ok: false, error: err.message }))
    .then((r) => {
      q.setStep.run(r.ok ? 'ok' : 'failed', JSON.stringify(r), now(), next.id);
      advance(batchId);
    });
}

function finish(batchId, status) {
  q.cancelSteps.run(now(), batchId);
  q.setBatch.run(status, now(), batchId);
  if (status === 'cancelled') return;
  const failed = q.steps.all(batchId).find((s) => s.status === 'failed');
  auditEvent('system', `batch.${status}`, batchId, { failed: failed?.type ?? null });
  log('info', `batch.${status}`, { batch_id: batchId, failed: failed?.type ?? null });
  reportToClickUp(batchId).then((r) => {
    q.setReport.run(r, batchId);
    log('info', 'batch.clickup', { batch_id: batchId, result: r });
  });
}

/** Asks the site to heartbeat now. Carries no data; if it fails the hourly heartbeat picks the job up. */
function kick(site) {
  fetch(siteUrl(site.siteurl, '?rest_route=/eon-monitor/v1/kick'), { method: 'POST', signal: AbortSignal.timeout(5000) })
    .catch(() => {}); // the site keeps working after we hang up (ignore_user_abort)
}

/** Fails what can't finish: site jobs without a result, released jobs the site never picked up, and panel jobs cut by a restart. */
export function sweep({ startup = false } = {}) {
  const stuck = [
    ...q.runningSite.all().filter((s) => Date.now() - Date.parse(s.updated_at) > SITE_STEP_TIMEOUT_MS),
    ...q.releasedSite.all().filter((s) => Date.now() - Date.parse(s.updated_at) > RELEASED_TIMEOUT_MS),
    ...(startup ? q.runningPanel.all() : []),
  ];
  for (const s of stuck) {
    const error = startup && s.executor === 'panel' ? 'reinicio del panel' : s.status === 'released' ? 'el sitio no tomó el job a tiempo' : 'sin resultado del sitio';
    q.setStep.run('failed', JSON.stringify({ ok: false, error }), now(), s.id);
    advance(s.batch_id);
  }
}

// ---------------------------------------------------------------- panel-side steps

async function status(url, opts = {}) {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(15_000), ...opts })).status;
  } catch {
    return null;
  }
}

/**
 * Probes from outside, against the registered URL. Only 403 counts as blocked.
 * Asks for a file that doesn't exist: the bare directory gives 403 on any server with directory listing off.
 */
// ponytail: assumes wp-content lives at <siteurl>/wp-content; sites with a custom WP_CONTENT_URL need a per-site path.
export const probeUpgrade = (siteurl) => status(siteUrl(siteurl, 'wp-content/upgrade/eon-probe.zip'), { redirect: 'manual' });

async function httpCheck(siteurl) {
  const [home, login] = await Promise.all([status(siteUrl(siteurl, '')), status(siteUrl(siteurl, 'wp-login.php'))]);
  return { ok: home === 200 && login === 200, home, login };
}

async function cpanel(site, fn, params = {}) {
  const url = new URL(`execute/LangPHP/${fn}`, site.cpanel_url.endsWith('/') ? site.cpanel_url : `${site.cpanel_url}/`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, {
    headers: { Authorization: `cpanel ${site.cpanel_user}:${decryptSecret(site.cpanel_token)}` },
    signal: AbortSignal.timeout(30_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.status !== 1) throw new Error(`cPanel ${fn}: ${body.errors?.join('; ') ?? `HTTP ${res.status}`}`);
  return body.data;
}

/** Changes PHP and checks the site; if it doesn't answer 200 it goes back to the previous version. */
async function setPhp(site, version) {
  const vhost = (await cpanel(site, 'php_get_vhost_versions')).find((v) => v.vhost === site.cpanel_vhost);
  if (!vhost) throw new Error(`cPanel no lista el vhost ${site.cpanel_vhost}`);
  const from = vhost.version;
  if (from === version) return { ok: true, from, to: version, unchanged: true };
  await cpanel(site, 'php_set_vhost_versions', { vhost: site.cpanel_vhost, version });
  await new Promise((r) => setTimeout(r, 2000));
  const check = await httpCheck(site.siteurl);
  if (check.ok) return { ok: true, from, to: version, check };
  await cpanel(site, 'php_set_vhost_versions', { vhost: site.cpanel_vhost, version: from });
  const after = await httpCheck(site.siteurl);
  return { ok: false, error: `con ${version} el sitio no respondió 200; se volvió a ${from}`, from, to: version, check, rolled_back: true, after };
}

async function runPanelStep(step, site) {
  if (step.payload) {
    // Signed panel jobs (set_php) are re-checked here: the panel holds the hosting token, the approval comes from the passkey.
    const approval = JSON.parse(q.batch.get(step.batch_id).approval ?? 'null');
    const covered = approval && approval.manifest.split('\n').includes(createHash('sha256').update(step.payload).digest('hex'));
    if (!covered || !approvalSigner(approval.manifest, approval)) return { ok: false, error: 'aprobación inválida' };
  }
  switch (step.type) {
    case 'probe_upgrade': {
      const code = await probeUpgrade(site.siteurl);
      return { ok: code === 403, status: code, ...(code === 403 ? {} : { error: `/wp-content/upgrade/ responde ${code ?? 'sin respuesta'}` }) };
    }
    case 'http_check':
      return httpCheck(site.siteurl);
    case 'set_php':
      return setPhp(site, JSON.parse(step.payload).params.version);
    default:
      return { ok: false, error: `paso de panel desconocido: ${step.type}` };
  }
}

// ---------------------------------------------------------------- ClickUp

/** One comment per batch, at the end. Mentions CLICKUP_MENTION_USER_ID (support), not whoever ran the panel. */
async function reportToClickUp(batchId) {
  const b = batchView(batchId);
  const key = process.env.CLICKUP_API_KEY;
  if (!b.clickup_task) return 'sin tarea de ClickUp';
  if (!key) return 'sin CLICKUP_API_KEY';
  const bySite = new Map();
  for (const s of b.steps) {
    if (!bySite.has(s.site)) bySite.set(s.site, []);
    bySite.get(s.site).push(s);
  }
  const lines = [`Tanda "${b.title}" (${b.plan}): ${b.status === 'done' ? 'terminada' : 'cortada por un fallo'}.`];
  for (const [site, steps] of bySite) {
    const failed = steps.find((s) => s.status === 'failed');
    const allOk = steps.every((s) => s.status === 'ok');
    lines.push(`- ${site}: ${allOk ? 'ok' : failed ? `falló en ${failed.type}: ${failed.result?.error ?? ''}` : 'no se ejecutó'}`);
  }
  for (const e of b.exclusions) lines.push(`- ${e.site}: excluido (${e.reason})`);
  const comment = [];
  if (process.env.CLICKUP_MENTION_USER_ID) comment.push({ type: 'tag', user: { id: Number(process.env.CLICKUP_MENTION_USER_ID) } }, { text: ' ' });
  comment.push({ text: lines.join('\n') });
  const base = process.env.CLICKUP_API_URL ?? 'https://api.clickup.com/api/v2';
  try {
    const res = await fetch(`${base}/task/${encodeURIComponent(b.clickup_task)}/comment`, {
      method: 'POST',
      headers: { Authorization: key, 'content-type': 'application/json' },
      body: JSON.stringify({ comment, notify_all: false }),
      signal: AbortSignal.timeout(15_000),
    });
    return res.ok ? 'comentado' : `ClickUp HTTP ${res.status}`;
  } catch (err) {
    return `ClickUp: ${err.message}`;
  }
}
