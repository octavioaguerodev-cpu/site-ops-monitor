// Check de punta a punta. Espera un lab recién creado (npm run lab:test lo resetea antes).
// Las tandas se proponen con el mismo formulario de la web y se aprueban por el mismo endpoint que el botón de passkey.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PANEL, approveBatch, docker, ensurePasskey, panelFetch, panelJson, proposeBatch, sleep, wp } from './lib.mjs';

const started = Date.now();
let sections = 0;
const api = panelJson;
const sites = () => api('/api/sites');
const bySvc = (list, svc) => list.find((s) => s.siteurl === `http://${svc}`);
const lastResult = (svc) => JSON.parse(wp(svc, 'eval', 'echo wp_json_encode(get_option("site_ops_monitor_last"));').split('\n').pop()).result;
const heartbeat = (svc) => {
  wp(svc, 'eval', 'site_ops_monitor_send();');
  return lastResult(svc);
};
const step = (title) => {
  sections++;
  console.log(`\n▶ ${title}`);
};
const dump = (b) => JSON.stringify(b.steps.map((s) => [s.type, s.status, s.result]), null, 1);

async function waitBatch(id, timeoutS = 300) {
  for (let i = 0; i < timeoutS / 2; i++) {
    const b = await api(`/api/batches/${id}`);
    if (['done', 'failed', 'cancelled'].includes(b.status)) return b;
    await sleep(2000);
  }
  throw new Error(`la tanda ${id} no terminó en ${timeoutS}s`);
}

// ---------------------------------------------------------------- inventory and heartbeat

step('el panel exige sesión');
const anonymousApi = await fetch(`${PANEL}/api/sites`);
assert.equal(anonymousApi.status, 401, 'la API sin sesión tiene que dar 401');
assert.match(anonymousApi.headers.get('content-security-policy') ?? '', /default-src 'self'/);
const anonymousPage = await fetch(`${PANEL}/`, { redirect: 'manual' });
assert.equal(anonymousPage.status, 303);
assert.match(anonymousPage.headers.get('location'), /^\/login/);

step('heartbeat de los sitios y del nodo Linux');
assert.equal(heartbeat('wp-a'), 200);
assert.equal(heartbeat('wp-b'), 200);
assert.equal(heartbeat('wp-c'), 409, 'el clon tiene que ser rechazado');
const linuxHb = JSON.parse(docker(['exec', '-T', 'linux-a', 'node', '/app/linux-agent.mjs', '--heartbeat']).trim());
assert.equal(linuxHb.status, 200);
// wp-d is registered by setup and has no plugin: it must remain unknown.
await sleep(2000); // upgrade probe runs after the heartbeat response

let list = await sites();
let a = bySvc(list, 'wp-a');
const b = bySvc(list, 'wp-b');
const linux = list.find((s) => s.siteurl === 'http://linux-a:8090');
assert.equal(a.status, 'reportando');
assert.equal(a.adapter, 'wordpress');
assert.equal(a.report.home, 'http://wp-a/', 'el clon no pisa el estado del sitio real');
assert.equal(a.report.wp.version, '6.9.4');
assert.ok(a.report.wp.updates.some((v) => v.startsWith('6.9.')), 'wp-a tiene que tener un update de la rama 6.9');
assert.deepEqual(a.clones.map((c) => c.siteurl), ['http://wp-c/']);
assert.notEqual(a.upgrade_probe, 403, 'sin bloqueo, /upgrade/ no puede dar 403');
assert.equal(b.report.flags.disallow_file_mods, true);
assert.match(b.report.php.version, /^8\.1\./);
assert.equal(linux.status, 'reportando');
assert.equal(linux.adapter, 'linux');
assert.equal(linux.report.packages.pending_security.length, 2);
assert.equal(linux.report.disk.tmp_files, 3);
assert.equal(bySvc(list, 'wp-d').status, 'desconocido');

step('métricas y credenciales en reposo');
const metrics = await fetch(`${PANEL}/metrics`);
assert.equal(metrics.status, 200, 'las métricas son públicas');
const metricsText = await metrics.text();
assert.match(metricsText, /^siteops_up 1$/m);
assert.match(metricsText, /siteops_sites\{state="reportando"\} 3/);
assert.match(metricsText, /siteops_sites\{state="desconocido"\} 1/);
assert.match(metricsText, /siteops_assets_by_adapter\{adapter="wordpress"\} 3/);
assert.match(metricsText, /siteops_assets_by_adapter\{adapter="linux"\} 1/);
const storedToken = docker(['exec', '-T', 'panel', 'node', '-e',
  "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('/data/panel.db');const r=d.prepare('SELECT cpanel_token FROM sites WHERE cpanel_token IS NOT NULL LIMIT 1').get();console.log(r?.cpanel_token??'')"]);
assert.match(storedToken, /^enc:v1:/, 'el token de cPanel tiene que estar cifrado en SQLite');
assert.doesNotMatch(storedToken, /labtoken/, 'el token no puede quedar en claro');

const forged = await fetch(`${PANEL}/api/heartbeat`, {
  method: 'POST',
  headers: { 'x-siteops-site': a.id, 'x-siteops-timestamp': String(Math.floor(Date.now() / 1000)), 'x-siteops-signature': '00'.repeat(32) },
  body: JSON.stringify({ home: 'http://wp-a/' }),
});
assert.equal(forged.status, 401, 'heartbeat con firma inválida');

const secret = wp('wp-a', 'config', 'get', 'SITE_OPS_MONITOR_SECRET');
const oldBody = JSON.stringify({ home: 'http://wp-a/' });
const oldTs = Math.floor(Date.now() / 1000) - 3600;
const stale = await fetch(`${PANEL}/api/heartbeat`, {
  method: 'POST',
  headers: { 'x-siteops-site': a.id, 'x-siteops-timestamp': String(oldTs), 'x-siteops-signature': createHmac('sha256', secret).update(`${oldTs}.${oldBody}`).digest('hex') },
  body: oldBody,
});
assert.equal(stale.status, 401, 'un timestamp fuera de la ventana no puede entrar');

const crossSite = await panelFetch('/batches', { method: 'POST', headers: { origin: 'https://evil.example' }, body: 'plan_type=core-minor&sites=all' });
assert.equal(crossSite.status, 403, 'un formulario de otro origen no puede crear tandas');

const opaqueOrigin = await fetch(`${PANEL}/login`, {
  method: 'POST',
  headers: { origin: 'null', 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ password: 'lab' }),
  redirect: 'manual',
});
assert.equal(opaqueOrigin.status, 403, 'un Origin opaco no puede iniciar sesión');

// ---------------------------------------------------------------- cancel

step('tanda cancelada desde la web');
const toCancel = await proposeBatch({ plan_type: 'block-upgrade', sites: 'http://wp-a' });
await panelFetch(`/batches/${toCancel}/cancel`, { method: 'POST', redirect: 'manual' });
const cancelled = await api(`/api/batches/${toCancel}`);
assert.equal(cancelled.status, 'cancelled');
assert.deepEqual(cancelled.steps.map((s) => s.status), ['cancelled', 'cancelled'], 'los pasos pendientes quedan cancelados');

// ---------------------------------------------------------------- core-minor batch

step('tanda core-minor sobre todos los sitios');
const coreId = await proposeBatch({ plan_type: 'core-minor', sites: 'all', title: 'CVE lab', task: 'LAB-1' });
let batch = await api(`/api/batches/${coreId}`);
const reasons = Object.fromEntries(batch.exclusions.map((e) => [e.site, e.reason]));
assert.equal(reasons['http://wp-b'], 'DISALLOW_FILE_MODS activo');
assert.match(reasons['http://wp-d'], /^desconocido/);
assert.deepEqual(batch.steps.map((s) => s.type), ['backup_db', 'block_upgrade', 'probe_upgrade', 'core_update_minor', 'verify', 'http_check']);
const target = JSON.parse(batch.steps[3].payload).params.version;

step('aprobación con una passkey ajena y con una que no verificó al usuario');
const stranger = ensurePasskey(join(mkdtempSync(join(tmpdir(), 'siteops-')), 'stranger.pem'));
assert.equal((await approveBatch(coreId, stranger)).status, 403);
assert.equal((await approveBatch(coreId, undefined, { userVerified: false })).status, 403);
assert.equal((await api(`/api/batches/${coreId}`)).status, 'proposed');

step(`aprobación válida; wp-a 6.9.4 → ${target}`);
assert.equal((await approveBatch(coreId)).status, 200);
batch = await waitBatch(coreId);
assert.equal(batch.status, 'done', dump(batch));
assert.equal(batch.approved_by, 'Lab');
assert.equal(batch.steps[2].result.status, 403, '/wp-content/upgrade/ tiene que dar 403 después de block_upgrade');
assert.equal(batch.steps[3].result.to, target);
assert.equal(wp('wp-a', 'core', 'version'), target);
assert.equal(batch.steps[4].result.ok, true);
assert.ok(batch.steps[0].result.bytes > 0);
await sleep(1000);
let clickup = await (await fetch('http://127.0.0.1:9000/_clickup')).json();
assert.equal(clickup.length, 1, 'un comentario por tanda (la cancelada no comenta)');
assert.equal(clickup[0].task, 'LAB-1');
assert.deepEqual(clickup[0].body.comment[0], { type: 'tag', user: { id: 42 } });
assert.match(clickup[0].body.comment.at(-1).text, /http:\/\/wp-a: ok/);
assert.match(clickup[0].body.comment.at(-1).text, /http:\/\/wp-b: excluido \(DISALLOW_FILE_MODS activo\)/);

step('el plugin rechaza replay, payload alterado y jobs para el clon');
const runJob = (svc, job) =>
  JSON.parse(
    wp(svc, 'eval', `echo wp_json_encode(site_ops_monitor_run_job(json_decode(base64_decode('${Buffer.from(JSON.stringify(job)).toString('base64')}'), true)));`)
      .split('\n')
      .pop(),
  );
const verifyStep = batch.steps.find((s) => s.type === 'verify');
const job = { id: verifyStep.id, payload: verifyStep.payload, approval: batch.approval };
assert.equal(runJob('wp-a', job).error, 'job ya ejecutado');
assert.equal(runJob('wp-a', { ...job, payload: job.payload.replace('"verify"', '"backup_db"') }).error, 'el job no está en la tanda aprobada');
assert.equal(runJob('wp-a', { ...job, approval: { ...job.approval, signature: batch.approval.signature.replace(/^.{8}/, 'AAAAAAAA') } }).error, 'la passkey no es de un aprobador de este sitio');
assert.equal(runJob('wp-c', job).error, 'el job es para otra URL (¿clon?)');

// ---------------------------------------------------------------- plugin batch

step('tanda plugin_update de akismet en wp-a');
heartbeat('wp-a');
a = bySvc(await sites(), 'wp-a');
const akismet = a.report.plugins.find((p) => p.file === 'akismet/akismet.php');
assert.ok(akismet.update, 'akismet tiene que tener update');
const plugId = await proposeBatch({ plan_type: 'plugin', plugin_file: 'akismet/akismet.php', sites: 'http://wp-a' });
assert.equal((await approveBatch(plugId)).status, 200);
batch = await waitBatch(plugId);
assert.equal(batch.status, 'done', dump(batch));
assert.equal(wp('wp-a', 'plugin', 'get', 'akismet', '--field=version'), akismet.update);

// ---------------------------------------------------------------- PHP via cPanel adapter

step('tanda php:ea-php99 en wp-b: rompe el sitio y vuelve solo');
const brokenId = await proposeBatch({ plan_type: 'php', php_version: 'ea-php99', sites: 'http://wp-b' });
assert.equal((await approveBatch(brokenId)).status, 200);
batch = await waitBatch(brokenId);
assert.equal(batch.status, 'failed');
assert.equal(batch.steps[0].result.rolled_back, true);
assert.equal(batch.steps[0].result.from, 'ea-php81');
assert.equal(batch.steps[0].result.after.ok, true, 'después del rollback el sitio responde 200');
assert.equal(batch.steps[1].status, 'cancelled');

step('tanda php:ea-php83 en wp-b');
const phpId = await proposeBatch({ plan_type: 'php', php_version: 'ea-php83', sites: 'http://wp-b' });
assert.equal((await approveBatch(phpId)).status, 200);
batch = await waitBatch(phpId);
assert.equal(batch.status, 'done', dump(batch));
assert.equal(batch.steps[0].result.to, 'ea-php83');

// ---------------------------------------------------------------- Linux host adapter

step('tanda linux-patch en linux-a y rechazo de replay/clon en el agente Linux');
const linuxBatchId = await proposeBatch({ plan_type: 'linux-patch', sites: 'http://linux-a:8090' });
assert.equal((await approveBatch(linuxBatchId)).status, 200);
batch = await waitBatch(linuxBatchId);
assert.equal(batch.status, 'done', dump(batch));
assert.deepEqual(batch.steps.map((s) => s.type), ['linux_clean_tmp', 'linux_security_patch', 'linux_verify', 'agent_health_check']);
assert.equal(batch.steps[0].result.removed, 3);
assert.equal(batch.steps[1].result.count, 2);
assert.equal(batch.steps[3].result.status, 200);

const runLinuxJob = (j) =>
  JSON.parse(
    docker(['exec', '-T', 'linux-a', 'node', '/app/linux-agent.mjs', '--run-job', Buffer.from(JSON.stringify(j)).toString('base64')]).trim(),
  );
const linuxVerifyStep = batch.steps.find((s) => s.type === 'linux_verify');
const linuxJob = { id: linuxVerifyStep.id, payload: linuxVerifyStep.payload, approval: batch.approval };
assert.equal(runLinuxJob(linuxJob).error, 'job ya ejecutado');
assert.equal(runLinuxJob({ ...linuxJob, payload: linuxJob.payload.replace('"linux_verify"', '"linux_clean_tmp"') }).error, 'el job no está en la tanda aprobada');
assert.equal(runLinuxJob({ ...linuxJob, approval: { ...linuxJob.approval, signature: batch.approval.signature.replace(/^.{8}/, 'AAAAAAAA') } }).error, 'la passkey no es de un aprobador de este sitio');

// ---------------------------------------------------------------- Canary multi-adapter rollout

step('despliegue canary multi-adaptador (wp-a + linux-a) con pausa y expansión');
const canaryId = await proposeBatch({ plan_type: 'health-audit', rollout: 'canary', sites: 'all', title: 'Auditoría canary' });
batch = await api(`/api/batches/${canaryId}`);
assert.equal(batch.rollout, 'canary');
assert.deepEqual(batch.steps.map((s) => [s.site, s.type]), [
  ['http://wp-a', 'verify'],
  ['http://wp-a', 'http_check'],
  ['http://linux-a:8090', 'linux_verify'],
  ['http://linux-a:8090', 'agent_health_check'],
]);
assert.equal((await approveBatch(canaryId)).status, 200);

// Wait until canary asset (wp-a) finishes and the batch pauses before releasing linux-a
for (let i = 0; i < 60; i++) {
  batch = await api(`/api/batches/${canaryId}`);
  if (batch.canary_paused) break;
  await sleep(1000);
}
assert.equal(batch.canary_paused, true, 'la tanda canary tiene que pausar después del primer activo');
assert.deepEqual(batch.steps.map((s) => s.status), ['ok', 'ok', 'pending', 'pending']);

const expandRes = await panelFetch(`/api/batches/${canaryId}/expand`, { method: 'POST' });
assert.equal(expandRes.status, 200);
batch = await waitBatch(canaryId);
assert.equal(batch.status, 'done', dump(batch));
assert.deepEqual(batch.steps.map((s) => s.status), ['ok', 'ok', 'ok', 'ok']);

clickup = await (await fetch('http://127.0.0.1:9000/_clickup')).json();
assert.equal(clickup.length, 1, 'sin tarea de ClickUp no se comenta');

console.log(`\nOK — ${sections} secciones en ${((Date.now() - started) / 1000).toFixed(1)}s`);
