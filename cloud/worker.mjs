// Cloudflare Workers live portfolio demo.
// Reuses panel/adapters.mjs (planning, rule exclusions, capabilities, warnings) and panel/views.mjs (HTML UI)
// directly, while simulating the WordPress, cPanel and Linux agents in memory at the edge so reviewers can
// explore the full control plane 24/7 without installing Docker.
import { assetSummary, assetWarnings, planAsset } from './adapters.mjs';
import { approversPage, auditPage, batchesPage, loginPage, siteCreatedPage, sitesPage } from './views.mjs';

const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
const PUBLIC = new Set(['/health', '/metrics', '/login']);

function initialState() {
  const now = new Date().toISOString();
  const sites = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      label: 'Lab A (rama 6.9 con update)',
      siteurl: 'http://wp-a',
      environment: 'production',
      hosting: 'docker-lab',
      channels: 'wp',
      siblings: '',
      received_at: now,
      upgrade_probe: 404,
      clones: [{ site_id: '11111111-1111-4111-8111-111111111111', siteurl: 'http://wp-c/', first_seen: now, last_seen: now }],
      report: {
        home: 'http://wp-a/',
        environment: 'production',
        wp: { version: '6.9.4', updates: ['7.1.5', '7.0.9', '6.9.12'] },
        php: { version: '8.3.36', sapi: 'apache2handler' },
        flags: { disallow_file_mods: false, auto_updater_disabled: false, fs_method: 'direct' },
        plugins: [{ file: 'akismet/akismet.php', version: '5.6', update: '5.7.2' }],
        admins: [{ user_login: 'admin' }],
      },
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      label: 'Lab B (rama vieja, updates apagados)',
      siteurl: 'http://wp-b',
      environment: 'production',
      hosting: 'docker-lab',
      channels: 'wp,cpanel',
      siblings: '',
      cpanel_url: 'http://fakes:9000',
      cpanel_vhost: 'wp-b',
      cpanel_php: 'ea-php81',
      received_at: now,
      upgrade_probe: 404,
      clones: [],
      report: {
        home: 'http://wp-b/',
        environment: 'production',
        wp: { version: '6.8.3', updates: ['7.1.5', '7.0.9', '6.9.12', '6.8.13'] },
        php: { version: '8.1.34', sapi: 'apache2handler' },
        flags: { disallow_file_mods: true, auto_updater_disabled: true, fs_method: 'direct' },
        plugins: [{ file: 'akismet/akismet.php', version: '5.6', update: '5.7.2' }],
        admins: [{ user_login: 'admin' }],
      },
    },
    {
      id: '33333333-3333-4333-8333-333333333333',
      label: 'Lab Linux A (nodo alpine)',
      siteurl: 'http://linux-a:8090',
      environment: 'production',
      hosting: 'docker-lab',
      channels: 'linux',
      siblings: '',
      received_at: now,
      upgrade_probe: null,
      clones: [],
      report: {
        adapter: 'linux',
        home: 'http://linux-a:8090/',
        environment: 'production',
        host: { hostname: 'linux-a', distro: 'Alpine Linux v3.21', kernel: '6.6.62-lts', arch: 'x64' },
        runtime: { name: 'node', version: '24.22.3' },
        packages: {
          pending_security: [
            { name: 'openssl', from: '3.3.2-r0', to: '3.3.3-r0' },
            { name: 'curl', from: '8.11.0-r0', to: '8.11.1-r0' },
          ],
        },
        services: [
          { name: 'nginx', active: true, reloads: 0 },
          { name: 'sshd', active: true, reloads: 0 },
        ],
        disk: { tmp_files: 3, free_mb: 1840 },
        flags: { maintenance_lock: false, read_only_root: false },
      },
    },
    {
      id: '44444444-4444-4444-8444-444444444444',
      label: 'Lab D (sin plugin)',
      siteurl: 'http://wp-d',
      environment: 'production',
      hosting: 'externo',
      channels: '',
      siblings: '',
      received_at: null,
      upgrade_probe: null,
      clones: [],
      report: null,
    },
  ];
  return {
    startedAt: Date.now(),
    sites,
    batches: [],
    audit: [
      {
        at: now,
        actor: 'system',
        action: 'demo.initialized',
        subject: 'cloudflare-edge',
        detail: JSON.stringify({ assets: 4, adapters: ['wp', 'cpanel', 'linux'] }),
      },
    ],
  };
}

let state = initialState();

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hmacSign(value, secret) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`v1:${value}`));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function makeSession(password) {
  const expires = Math.floor(Date.now() / 1000) + 8 * 3600;
  return `${expires}.${await hmacSign(expires, password)}`;
}

async function checkSession(token, password) {
  const [expires, sig] = String(token ?? '').split('.');
  const at = Number(expires);
  if (!sig || !Number.isInteger(at) || at < Date.now() / 1000) return false;
  return (await hmacSign(expires, password)) === sig;
}

function sessionFrom(req) {
  for (const part of String(req.headers.get('cookie') ?? '').split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === 'siteops_session') return rest.join('=');
  }
  return '';
}

function sitesView() {
  return state.sites.map((r) => {
    const status = r.received_at ? 'reportando' : 'desconocido';
    const fresh = status === 'reportando';
    const summary = assetSummary(r, fresh ? r.report : null);
    return {
      ...r,
      adapter: summary.adapter,
      capabilities: summary.capabilities,
      summary,
      status,
      warnings: [
        ...(r.clones ?? []).map((c) => ({ level: 'crit', text: `Clon con la misma clave: ${c.siteurl}` })),
        ...(fresh ? assetWarnings(r, r.report, r.upgrade_probe) : []),
      ],
    };
  });
}

function isCanaryPaused(b) {
  if (b.status !== 'running' || b.rollout !== 'canary' || b.canary_expanded || !b.steps.length) return false;
  const firstSite = b.steps[0].site;
  return b.steps.some((s) => s.site !== firstSite)
    && b.steps.filter((s) => s.site === firstSite).every((s) => s.status === 'ok');
}

function simulateStepResult(step, site) {
  const params = step.payload ? JSON.parse(step.payload).params : {};
  switch (step.type) {
    case 'backup_db':
      return { ok: true, bytes: 192512, tables: 12, rows: 348 };
    case 'block_upgrade':
      site.upgrade_probe = 403;
      return { ok: true };
    case 'probe_upgrade':
      return { ok: site.upgrade_probe === 403, status: site.upgrade_probe };
    case 'core_update_minor':
      site.report.wp.version = params.version;
      site.report.wp.updates = site.report.wp.updates.filter((v) => !v.startsWith('6.9.'));
      return { ok: true, from: params.from, to: params.version };
    case 'plugin_update': {
      const p = site.report.plugins.find((x) => x.file === params.file);
      if (p) {
        p.version = params.version;
        delete p.update;
      }
      return { ok: true, from: params.from, to: params.version };
    }
    case 'verify':
      return { ok: true, checksums: 'ok', admins: params.admins ?? ['admin'], uploads_php: 0 };
    case 'http_check':
      return { ok: true, home: 200, login: 200 };
    case 'set_php': {
      const from = site.cpanel_php ?? 'ea-php81';
      if (params.version === 'ea-php99') {
        return {
          ok: false,
          error: `con ${params.version} el sitio no respondió 200; se volvió a ${from}`,
          from,
          to: params.version,
          rolled_back: true,
          after: { ok: true, home: 200, login: 200 },
        };
      }
      site.cpanel_php = params.version;
      site.report.php.version = params.version === 'ea-php83' ? '8.3.36' : '8.2.28';
      return { ok: true, from, to: params.version };
    }
    case 'linux_clean_tmp': {
      const removed = site.report.disk.tmp_files ?? 0;
      site.report.disk.tmp_files = 0;
      return { ok: true, removed };
    }
    case 'linux_security_patch': {
      const pending = site.report.packages.pending_security ?? [];
      const updated = pending.map((p) => `${p.name} ${p.from} → ${p.to}`);
      site.report.packages.pending_security = [];
      return { ok: true, count: updated.length, updated };
    }
    case 'linux_service_reload': {
      const svc = site.report.services.find((s) => s.name === params.service);
      if (svc) svc.reloads = (svc.reloads ?? 0) + 1;
      return { ok: true, service: params.service, active: true, reloads: svc?.reloads ?? 1 };
    }
    case 'linux_verify':
      return { ok: true, hostname: site.report.host.hostname, kernel: site.report.host.kernel, services_ok: true };
    case 'agent_health_check':
      return { ok: true, status: 200 };
    default:
      return { ok: true };
  }
}

function advanceDemoBatch(b) {
  if (b.status !== 'running') return;
  const firstSite = b.steps[0]?.site;
  for (const step of b.steps) {
    if (step.status === 'ok') continue;
    if (b.rollout === 'canary' && !b.canary_expanded && step.site !== firstSite) {
      b.canary_paused = true;
      return;
    }
    const site = state.sites.find((s) => s.siteurl === step.site);
    const res = simulateStepResult(step, site);
    step.result = res;
    step.updated_at = new Date().toISOString();
    if (!res.ok) {
      step.status = 'failed';
      for (const rest of b.steps) {
        if (rest.status === 'pending') rest.status = 'cancelled';
      }
      b.status = 'failed';
      b.finished_at = new Date().toISOString();
      b.report_status = b.clickup_task ? 'comentado (simulado)' : 'sin tarea de ClickUp';
      state.audit.unshift({
        at: b.finished_at,
        actor: 'system',
        action: 'batch.failed',
        subject: b.id,
        detail: JSON.stringify({ failed: step.type }),
      });
      return;
    }
    step.status = 'ok';
  }
  b.canary_paused = false;
  b.status = 'done';
  b.finished_at = new Date().toISOString();
  b.report_status = b.clickup_task ? 'comentado (simulado)' : 'sin tarea de ClickUp';
  state.audit.unshift({
    at: b.finished_at,
    actor: 'system',
    action: 'batch.done',
    subject: b.id,
    detail: JSON.stringify({ plan: b.plan, steps: b.steps.length }),
  });
}

function withDemoBar(html) {
  const bar = `<div class="banner ok" style="margin-top:18px;display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap">
  <div><b>Demo interactiva en Cloudflare Workers</b> · Contraseña: <span class="mono">lab</span> · Demo pública sin datos reales. Agentes WordPress/Linux <b>simulados</b> en el edge; el laboratorio Docker del repo ejecuta las operaciones reales.</div>
  <form class="inline" method="post" action="/demo/reset"><button class="btn ghost small" type="submit">Reiniciar demo</button></form>
</div>`;
  const withBar = html.replace('<div class="wrap">', `<div class="wrap">${bar}`);
  return withBar.replace(
    /(<button class="btn" type="button" data-approve="([0-9a-f-]{36})">Aprobar con passkey<\/button>)/g,
    '$1 <form class="inline" method="post" action="/batches/$2/approve-demo"><button class="btn ghost" type="submit">Simular passkey del lab (ES256)</button></form>',
  );
}

function metricsText() {
  const states = { reportando: 0, atrasado: 0, desconocido: 0 };
  const byAdapter = { wordpress: 0, linux: 0 };
  for (const s of sitesView()) {
    states[s.status]++;
    byAdapter[s.adapter] = (byAdapter[s.adapter] ?? 0) + 1;
  }
  return [
    '# HELP siteops_up 1 when the panel process is serving.',
    '# TYPE siteops_up gauge',
    'siteops_up 1',
    '# HELP siteops_sites Registered sites by heartbeat state.',
    '# TYPE siteops_sites gauge',
    ...Object.entries(states).map(([k, v]) => `siteops_sites{state="${k}"} ${v}`),
    '# HELP siteops_assets_by_adapter Registered assets by primary adapter.',
    '# TYPE siteops_assets_by_adapter gauge',
    ...Object.entries(byAdapter).map(([k, v]) => `siteops_assets_by_adapter{adapter="${k}"} ${v}`),
    '# HELP siteops_audit_events Append-only audit rows.',
    '# TYPE siteops_audit_events counter',
    `siteops_audit_events ${state.audit.length}`,
    '',
  ].join('\n');
}

function send(status, data, type = 'application/json', extraHeaders = {}) {
  const headers = {
    'content-type': `${type}; charset=utf-8`,
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'x-robots-tag': 'noindex, nofollow',
    'referrer-policy': 'same-origin',
    'content-security-policy': CSP,
    'cache-control': 'no-store',
    ...extraHeaders,
  };
  const body = type === 'application/json' ? JSON.stringify(data) : type === 'text/html' ? withDemoBar(data) : data;
  return new Response(body, { status, headers });
}

const redirect = (location, extraHeaders = {}) =>
  new Response(null, {
    status: 303,
    headers: {
      location,
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'x-robots-tag': 'noindex, nofollow',
      'referrer-policy': 'same-origin',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  });

// Best-effort per-isolate limiter. It is not a global rate limit (Cloudflare isolates are ephemeral),
// but it stops a single client from hammering the public demo.
const rate = new Map();
function allow(key, max, windowMs) {
  const now = Date.now();
  const slot = now - (now % windowMs);
  const bucket = `${key}:${slot}`;
  const count = (rate.get(bucket) ?? 0) + 1;
  rate.set(bucket, count);
  if (rate.size > 2000) {
    for (const [k] of rate) if (!k.endsWith(`:${slot}`)) rate.delete(k);
    while (rate.size > 2000) rate.delete(rate.keys().next().value);
  }
  return count <= max;
}

function trimState() {
  if (state.batches.length > 40) state.batches.length = 40;
  if (state.audit.length > 200) state.audit.length = 200;
}

function planFromForm(f) {
  const type = f.get('plan_type');
  if (type === 'plugin') return `plugin:${(f.get('plugin_file') ?? '').trim()}`;
  if (type === 'php') return `php:${(f.get('php_version') ?? '').trim()}`;
  if (type === 'linux-service') return `linux-service:${(f.get('service_name') ?? '').trim()}`;
  return type;
}

export default {
  async fetch(req, env) {
    const PASSWORD = env?.PANEL_PASSWORD ?? 'lab';
    const url = new URL(req.url);
    const { pathname } = url;
    const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';

    if (req.method === 'POST' && req.headers.get('origin')) {
      let same = false;
      try {
        same = new URL(req.headers.get('origin')).host === url.host;
      } catch {}
      if (!same) return send(403, { error: 'origen no permitido' });
    }

    if (req.method === 'GET' && pathname === '/robots.txt') return send(200, 'User-agent: *\nDisallow: /\n', 'text/plain');
    if (req.method === 'GET' && pathname === '/health') return send(200, { ok: true, mode: 'cloudflare-demo' });
    if (req.method === 'GET' && pathname === '/metrics') return send(200, metricsText(), 'text/plain; version=0.0.4');
    if (req.method === 'GET' && pathname === '/login') return send(200, loginPage(null, url.searchParams.get('next') ?? ''), 'text/html');
    if (req.method === 'POST' && pathname === '/login') {
      if (!allow(`login:${ip}`, 10, 5 * 60_000)) {
        return send(429, loginPage('Demasiados intentos. Probá de nuevo en unos minutos.', url.searchParams.get('next') ?? ''), 'text/html');
      }
      const f = new URLSearchParams(await req.text());
      if (f.get('password') !== PASSWORD) {
        return send(401, loginPage('Contraseña incorrecta (usá "lab").', f.get('next') ?? ''), 'text/html');
      }
      const next = f.get('next') ?? '';
      const safe = next.startsWith('/') && !next.startsWith('//') ? next : '/';
      const token = await makeSession(PASSWORD);
      return redirect(safe, { 'set-cookie': `siteops_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800; Secure` });
    }
    if (req.method === 'POST' && pathname === '/logout') {
      return redirect('/login', { 'set-cookie': 'siteops_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0; Secure' });
    }
    if (req.method === 'POST' && pathname === '/demo/reset') {
      state = initialState();
      return redirect('/');
    }

    if (!PUBLIC.has(pathname) && !(await checkSession(sessionFrom(req), PASSWORD))) {
      if (pathname.startsWith('/api/')) return send(401, { error: 'unauthorized' });
      return redirect(`/login?next=${encodeURIComponent(`${pathname}${url.search}`)}`);
    }

    if (req.method === 'GET' && pathname === '/api/sites') return send(200, sitesView());
    if (req.method === 'GET' && pathname === '/api/batches') return send(200, state.batches);
    const apiBatch = pathname.match(/^\/api\/batches\/([0-9a-f-]{36})(\/approve|\/expand)?$/);
    if (req.method === 'GET' && apiBatch && !apiBatch[2]) {
      const b = state.batches.find((x) => x.id === apiBatch[1]);
      return b ? send(200, b) : send(404, { error: 'not_found' });
    }

    if (req.method === 'POST' && pathname === '/batches') {
      if (!allow(`batches:${ip}`, 30, 60_000)) {
        return redirect('/batches?error=Demasiadas%20tandas%20seguidas.%20Esper%C3%A1%20un%20minuto.');
      }
      const f = new URLSearchParams(await req.text());
      try {
        const plan = planFromForm(f);
        const rollout = f.get('rollout') === 'canary' ? 'canary' : 'auto';
        const siteUrls = f.getAll('sites');
        const chosen = siteUrls.includes('all') ? state.sites : state.sites.filter((s) => siteUrls.includes(s.siteurl));
        const batchId = crypto.randomUUID();
        const expiresAt = Math.floor(Date.now() / 1000) + 86400;
        const exclusions = [];
        const steps = [];
        for (const site of chosen) {
          const planned = planAsset(plan, site, site.report ?? {});
          if (typeof planned === 'string') {
            exclusions.push({ site: site.siteurl, reason: planned });
            continue;
          }
          for (const s of planned) {
            const id = crypto.randomUUID();
            const payload = JSON.stringify({
              v: 1,
              id,
              batch_id: batchId,
              site_id: site.id,
              home: site.siteurl,
              type: s.type,
              params: s.params ?? {},
              expires_at: expiresAt,
            });
            steps.push({
              id,
              seq: steps.length,
              site: site.siteurl,
              executor: s.executor,
              type: s.type,
              payload,
              status: 'pending',
              result: null,
              updated_at: new Date().toISOString(),
            });
          }
        }
        if (!steps.length) {
          return redirect(`/batches?error=${encodeURIComponent(`Ningún activo quedó en la tanda: ${exclusions.map((e) => `${e.site} (${e.reason})`).join(', ') || 'no elegiste activos'}`)}`);
        }
        const hashes = await Promise.all(steps.map((s) => sha256Hex(s.payload)));
        const batch = {
          id: batchId,
          title: f.get('title') || plan,
          plan,
          rollout,
          canary_expanded: 0,
          canary_paused: false,
          clickup_task: f.get('task') || null,
          status: 'proposed',
          exclusions,
          manifest: hashes.join('\n'),
          approval: null,
          approved_by: null,
          approved_at: null,
          finished_at: null,
          report_status: null,
          created_at: new Date().toISOString(),
          steps,
        };
        state.batches.unshift(batch);
        state.audit.unshift({
          at: batch.created_at,
          actor: 'admin',
          action: 'batch.proposed',
          subject: batchId,
          detail: JSON.stringify({ plan, rollout, steps: steps.length, excluded: exclusions.length }),
        });
        trimState();
        return redirect(`/batches?nueva=${batchId}`);
      } catch (err) {
        return redirect(`/batches?error=${encodeURIComponent(err.message)}`);
      }
    }

    const demoApproveMatch = pathname.match(/^\/batches\/([0-9a-f-]{36})\/approve-demo$/);
    if (req.method === 'POST' && (demoApproveMatch || apiBatch?.[2] === '/approve')) {
      const id = demoApproveMatch ? demoApproveMatch[1] : apiBatch[1];
      const b = state.batches.find((x) => x.id === id);
      if (!b || b.status !== 'proposed') return demoApproveMatch ? redirect('/batches') : send(409, { error: 'estado inválido' });
      b.status = 'running';
      b.approved_by = 'Lab (Passkey ES256)';
      b.approved_at = new Date().toISOString();
      state.audit.unshift({
        at: b.approved_at,
        actor: b.approved_by,
        action: 'batch.approved',
        subject: b.id,
        detail: JSON.stringify({ plan: b.plan, rollout: b.rollout }),
      });
      advanceDemoBatch(b);
      trimState();
      return demoApproveMatch ? redirect('/batches') : send(200, { ok: true });
    }

    const expandMatch = pathname.match(/^\/batches\/([0-9a-f-]{36})\/expand$/);
    if (req.method === 'POST' && (expandMatch || apiBatch?.[2] === '/expand')) {
      const id = expandMatch ? expandMatch[1] : apiBatch[1];
      const b = state.batches.find((x) => x.id === id);
      if (!b || !isCanaryPaused(b)) return expandMatch ? redirect('/batches') : send(409, { error: 'no está en pausa de canary' });
      b.canary_expanded = 1;
      b.canary_paused = false;
      state.audit.unshift({
        at: new Date().toISOString(),
        actor: 'admin',
        action: 'batch.canary_expanded',
        subject: b.id,
        detail: JSON.stringify({ canary: b.steps[0]?.site }),
      });
      advanceDemoBatch(b);
      trimState();
      return expandMatch ? redirect('/batches') : send(200, { ok: true });
    }

    const cancelMatch = pathname.match(/^\/batches\/([0-9a-f-]{36})\/cancel$/);
    if (req.method === 'POST' && cancelMatch) {
      const b = state.batches.find((x) => x.id === cancelMatch[1]);
      if (b && ['proposed', 'running'].includes(b.status)) {
        b.status = 'cancelled';
        b.canary_paused = false;
        for (const s of b.steps) {
          if (['pending', 'released'].includes(s.status)) s.status = 'cancelled';
        }
        state.audit.unshift({
          at: new Date().toISOString(),
          actor: 'admin',
          action: 'batch.cancelled',
          subject: b.id,
          detail: JSON.stringify({ plan: b.plan }),
        });
        trimState();
      }
      return redirect('/batches');
    }

    if (req.method === 'GET' && pathname === '/') return send(200, sitesPage(sitesView()), 'text/html');
    if (req.method === 'GET' && pathname === '/batches') {
      return send(200, batchesPage(state.batches, { sites: sitesView(), error: url.searchParams.get('error'), highlight: url.searchParams.get('nueva') }), 'text/html');
    }
    if (req.method === 'GET' && pathname === '/approvers') return send(200, approversPage(['Lab (Passkey ES256)']), 'text/html');
    if (req.method === 'GET' && pathname === '/audit') return send(200, auditPage(state.audit), 'text/html');
    return send(404, { error: 'not_found' });
  },
};
