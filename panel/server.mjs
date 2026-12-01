import http from 'node:http';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { assetSummary, assetWarnings, parseChannels } from './adapters.mjs';
import { checkPassword, checkSession, clearSessionCookie, makeSession, sessionCookie, sessionFrom } from './auth.mjs';
import { allow } from './limit.mjs';
import { log } from './log.mjs';
import { auditEvent, createSite, db, migrateSecrets, now, sameSite } from './store.mjs';
import { STALE_MS, approve, approverKeys, batchView, cancel, expandCanary, listBatches, probeUpgrade, propose, siteResult, sweep, takeJobs } from './jobs.mjs';
import { approversPage, auditPage, batchesPage, loginPage, siteCreatedPage, sitesPage } from './views.mjs';


let PASSWORD = process.env.PANEL_PASSWORD?.trim() ?? '';
if (!PASSWORD) {
  if (process.env.NODE_ENV === 'production') {
    console.error('PANEL_PASSWORD es obligatoria en producción.');
    process.exit(1);
  }
  PASSWORD = randomBytes(18).toString('base64url');
  console.log(`[panel] PANEL_PASSWORD no definida; contraseña temporal: ${PASSWORD}`);
}
// Let the credential cipher and any other module derive from the same effective password.
process.env.PANEL_PASSWORD = PASSWORD;
const migrated = migrateSecrets();
if (migrated) log('info', 'secrets.migrated', { count: migrated });
const PORT = Number(process.env.PORT ?? 8080);
const MAX_SKEW_S = 300;
const MAX_BODY = 1 << 20;
const PUBLIC = new Set(['/health', '/metrics', '/login', '/api/heartbeat', '/api/jobs/result']);
const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
const isApi = (pathname) => pathname.startsWith('/api/');
const clientIp = (req) => req.socket.remoteAddress ?? 'unknown';
// Trust the proxy header, a direct TLS socket, or an explicit PANEL_HTTPS=1 for a TLS terminator that sets neither.
const isSecure = (req) =>
  process.env.PANEL_HTTPS === '1' || req.headers['x-forwarded-proto'] === 'https' || Boolean(req.socket.encrypted);

const getSite = db.prepare('SELECT * FROM sites WHERE id = ?');
const putState = db.prepare(
  `INSERT INTO site_state (site_id, received_at, report) VALUES (?, ?, ?)
   ON CONFLICT(site_id) DO UPDATE SET received_at = excluded.received_at, report = excluded.report`,
);
const putProbe = db.prepare('UPDATE site_state SET upgrade_probe = ?, probed_at = ? WHERE site_id = ?');
const putClone = db.prepare(
  `INSERT INTO clones (site_id, siteurl, first_seen, last_seen, report) VALUES (?, ?, ?, ?, ?)
   ON CONFLICT(site_id, siteurl) DO UPDATE SET last_seen = excluded.last_seen, report = excluded.report`,
);
const listSites = db.prepare(
  `SELECT s.id, s.label, s.siteurl, s.environment, s.hosting, s.channels, s.siblings,
          st.received_at, st.report, st.upgrade_probe, st.probed_at
   FROM sites s LEFT JOIN site_state st ON st.site_id = s.id ORDER BY s.label`,
);
const listClones = db.prepare('SELECT site_id, siteurl, first_seen, last_seen FROM clones');

class HttpError extends Error {
  constructor(status) {
    super(String(status));
    this.status = status;
  }
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Asset → panel requests: HMAC over "<timestamp>.<body>" with the asset's own secret. */
async function siteRequest(req) {
  const body = await readBody(req);
  const site = getSite.get(String(req.headers['x-siteops-site'] ?? ''));
  const ts = Number(req.headers['x-siteops-timestamp']);
  if (!site || !Number.isInteger(ts) || Math.abs(Date.now() / 1000 - ts) > MAX_SKEW_S) return null;
  const expected = createHmac('sha256', site.secret).update(`${ts}.${body}`).digest();
  const given = Buffer.from(String(req.headers['x-siteops-signature'] ?? ''), 'hex');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    return { site, data: JSON.parse(body), body };
  } catch {
    throw new HttpError(400);
  }
}

async function heartbeat(req, res) {
  const auth = await siteRequest(req);
  if (!auth) return send(res, 401, { error: 'unauthorized' });
  const { site, data: report, body } = auth;
  // A clone (staging copied from prod) carries the same id and secret. Keep it apart, never overwrite the real asset, never give it jobs.
  if (!sameSite(report.home, site.siteurl)) {
    putClone.run(site.id, String(report.home), now(), now(), body);
    return send(res, 409, { error: 'siteurl_mismatch' });
  }
  putState.run(site.id, now(), body);
  send(res, 200, { ok: true, jobs: takeJobs(site.id) });
  // After responding: on hosts with one PHP worker the site can't answer the probe while it waits for us.
  if (parseChannels(site.channels).includes('wp')) {
    putProbe.run(await probeUpgrade(site.siteurl), now(), site.id);
  }
}

async function jobResult(req, res) {
  const auth = await siteRequest(req);
  if (!auth) return send(res, 401, { error: 'unauthorized' });
  const { site, data } = auth;
  if (!sameSite(data.home, site.siteurl)) return send(res, 409, { error: 'siteurl_mismatch' });
  if (!siteResult(site.id, data.job_id, data.ok === true, data.result)) return send(res, 409, { error: 'job no esperado' });
  send(res, 200, { ok: true });
}

function sitesView() {
  const clones = listClones.all();
  return listSites.all().map((r) => {
    const report = r.report ? JSON.parse(r.report) : null;
    const age = r.received_at ? Date.now() - Date.parse(r.received_at) : null;
    // Never reported = unknown; reported before but missed the window = late; fresh = reporting.
    const status = age === null ? 'desconocido' : age < STALE_MS ? 'reportando' : 'atrasado';
    const fresh = status === 'reportando';
    const siteClones = clones.filter((c) => c.site_id === r.id);
    const summary = assetSummary(r, fresh ? report : null);
    return {
      id: r.id,
      label: r.label,
      siteurl: r.siteurl,
      environment: r.environment,
      hosting: r.hosting,
      channels: r.channels,
      siblings: r.siblings,
      adapter: summary.adapter,
      capabilities: summary.capabilities,
      summary,
      // An asset we can't read is unknown, never healthy.
      status,
      received_at: r.received_at,
      upgrade_probe: r.upgrade_probe,
      warnings: [
        ...siteClones.map((c) => ({ level: 'crit', text: `Clon con la misma clave: ${c.siteurl}` })),
        ...(fresh ? assetWarnings(r, report, r.upgrade_probe) : []),
      ],
      clones: siteClones,
      report,
    };
  });
}

/** Prometheus text exposition. Counts only: no site names, URLs, tokens or payloads. */
function metricsText() {
  const states = { reportando: 0, atrasado: 0, desconocido: 0 };
  const byAdapter = { wordpress: 0, linux: 0 };
  for (const site of sitesView()) {
    states[site.status]++;
    byAdapter[site.adapter] = (byAdapter[site.adapter] ?? 0) + 1;
  }
  const group = (table) => db.prepare(`SELECT status, COUNT(*) AS c FROM ${table} GROUP BY status`).all()
    .sort((a, b) => a.status.localeCompare(b.status));
  const lines = [
    '# HELP siteops_up 1 when the panel process is serving.',
    '# TYPE siteops_up gauge',
    'siteops_up 1',
    '# HELP siteops_sites Registered sites by heartbeat state.',
    '# TYPE siteops_sites gauge',
    ...Object.entries(states).map(([state, n]) => `siteops_sites{state="${state}"} ${n}`),
    '# HELP siteops_assets_by_adapter Registered assets by primary adapter.',
    '# TYPE siteops_assets_by_adapter gauge',
    ...Object.entries(byAdapter).map(([adapter, n]) => `siteops_assets_by_adapter{adapter="${adapter}"} ${n}`),
  ];
  for (const [metric, table] of [['siteops_batches', 'batches'], ['siteops_steps', 'steps']]) {
    lines.push(`# HELP ${metric} Rows by status.`, `# TYPE ${metric} gauge`);
    for (const row of group(table)) lines.push(`${metric}{status="${row.status}"} ${row.c}`);
  }
  lines.push(
    '# HELP siteops_audit_events Append-only audit rows.',
    '# TYPE siteops_audit_events counter',
    `siteops_audit_events ${db.prepare('SELECT COUNT(*) AS c FROM audit').get().c}`,
    '# HELP siteops_uptime_seconds Seconds since the panel process started.',
    '# TYPE siteops_uptime_seconds gauge',
    `siteops_uptime_seconds ${Math.floor(process.uptime())}`,
  );
  return `${lines.join('\n')}\n`;
}

// ---------------------------------------------------------------- routing

function send(res, status, data, type = 'application/json') {
  res.writeHead(status, { 'content-type': `${type}; charset=utf-8` });
  res.end(type === 'application/json' ? JSON.stringify(data) : data);
}

const redirect = (res, location) => {
  res.writeHead(303, { location });
  res.end();
};

async function readForm(req) {
  return new URLSearchParams(await readBody(req));
}

/** Plan string from the "Nueva tanda" form. */
function planFromForm(f) {
  const type = f.get('plan_type');
  if (type === 'plugin') return `plugin:${(f.get('plugin_file') ?? '').trim()}`;
  if (type === 'php') return `php:${(f.get('php_version') ?? '').trim()}`;
  if (type === 'linux-service') return `linux-service:${(f.get('service_name') ?? '').trim()}`;
  return type;
}

async function login(req, res) {
  if (!allow(`login:${clientIp(req)}`, 10, 5 * 60_000)) {
    log('warn', 'auth.login_rate_limited', { ip: clientIp(req) });
    return send(res, 429, loginPage('Demasiados intentos. Probá de nuevo en unos minutos.'), 'text/html');
  }
  const f = await readForm(req);
  if (!checkPassword(f.get('password'), PASSWORD)) {
    log('warn', 'auth.login_failed', { ip: clientIp(req) });
    return send(res, 401, loginPage('Contraseña incorrecta.', f.get('next') ?? ''), 'text/html');
  }
  const next = f.get('next') ?? '';
  const safe = next.startsWith('/') && !next.startsWith('//') ? next : '/';
  res.setHeader('set-cookie', sessionCookie(makeSession(PASSWORD), { secure: isSecure(req) }));
  log('info', 'auth.login', { ip: clientIp(req) });
  return redirect(res, safe);
}

async function route(req, res) {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('x-frame-options', 'DENY');
  // NOT no-referrer: Chromium nulls the Origin header of form POSTs under no-referrer, which would
  // force us to accept "Origin: null". Same-origin keeps the header and still never leaks cross-site.
  res.setHeader('referrer-policy', 'same-origin');
  res.setHeader('content-security-policy', CSP);
  res.setHeader('x-robots-tag', 'noindex, nofollow');
  res.setHeader('cache-control', 'no-store');
  const url = new URL(req.url, 'http://panel');
  const { pathname } = url;

  // Browser POSTs must come from the Monitor itself. Sites post without Origin and are checked by HMAC.
  // An opaque "Origin: null" (sandboxed iframe, file://) is rejected too: SameSite=Strict alone would let
  // a same-site subdomain forge one. Same-origin form posts carry a real Origin because of the header above.
  if (req.method === 'POST' && req.headers.origin) {
    let sameOrigin = false;
    try {
      sameOrigin = new URL(req.headers.origin).host === req.headers.host;
    } catch {
      sameOrigin = false;
    }
    if (!sameOrigin) return send(res, 403, { error: 'origen no permitido' });
  }

  if (req.method === 'GET' && pathname === '/health') return send(res, 200, { ok: true });
  if (req.method === 'GET' && pathname === '/metrics') return send(res, 200, metricsText(), 'text/plain; version=0.0.4');
  if (req.method === 'GET' && pathname === '/login') return send(res, 200, loginPage(null, url.searchParams.get('next') ?? ''), 'text/html');
  if (req.method === 'POST' && pathname === '/login') return login(req, res);
  if (req.method === 'POST' && pathname === '/logout') {
    res.setHeader('set-cookie', clearSessionCookie());
    return redirect(res, '/login');
  }

  // Everything else needs the panel session. Site heartbeats keep using their HMAC instead.
  if (!PUBLIC.has(pathname) && !checkSession(sessionFrom(req), PASSWORD)) {
    if (isApi(pathname)) return send(res, 401, { error: 'unauthorized' });
    return redirect(res, `/login?next=${encodeURIComponent(`${pathname}${url.search}`)}`);
  }

  const apiBatch = pathname.match(/^\/api\/batches\/([0-9a-f-]{36})(\/approve|\/expand)?$/);
  const cancelMatch = pathname.match(/^\/batches\/([0-9a-f-]{36})\/cancel$/);
  const expandMatch = pathname.match(/^\/batches\/([0-9a-f-]{36})\/expand$/);

  // Sites & Agents
  if (req.method === 'POST' && pathname === '/api/heartbeat') return heartbeat(req, res);
  if (req.method === 'POST' && pathname === '/api/jobs/result') return jobResult(req, res);

  // Read API
  if (req.method === 'GET' && pathname === '/api/sites') return send(res, 200, sitesView());
  if (req.method === 'GET' && pathname === '/api/batches') return send(res, 200, listBatches());
  if (req.method === 'GET' && apiBatch && !apiBatch[2]) {
    const b = batchView(apiBatch[1]);
    return b ? send(res, 200, b) : send(res, 404, { error: 'not_found' });
  }

  // Actions
  if (req.method === 'POST' && apiBatch?.[2] === '/approve') {
    let assertion;
    try {
      assertion = JSON.parse(await readBody(req));
    } catch {
      throw new HttpError(400);
    }
    const r = approve(apiBatch[1], assertion);
    return send(res, r.status, r.status === 200 ? { ok: true } : { error: r.error });
  }
  if (req.method === 'POST' && apiBatch?.[2] === '/expand') {
    const r = expandCanary(apiBatch[1]);
    return send(res, r.status, r.status === 200 ? { ok: true } : { error: r.error });
  }
  if (req.method === 'POST' && pathname === '/batches') {
    if (!allow(`batches:${clientIp(req)}`, 30, 60_000)) {
      return redirect(res, '/batches?error=Demasiadas%20tandas%20seguidas.%20Esper%C3%A1%20un%20minuto.');
    }
    const f = await readForm(req);
    try {
      const r = propose({
        plan: planFromForm(f),
        siteUrls: f.getAll('sites'),
        title: f.get('title') || undefined,
        clickupTask: f.get('task') || undefined,
        rollout: f.get('rollout') || 'auto',
      });
      if (!r.batch) return redirect(res, `/batches?error=${encodeURIComponent(`Ningún sitio quedó en la tanda: ${r.exclusions.map((e) => `${e.site} (${e.reason})`).join(', ') || 'no elegiste sitios'}`)}`);
      return redirect(res, `/batches?nueva=${r.batch}`);
    } catch (err) {
      return redirect(res, `/batches?error=${encodeURIComponent(err.message)}`);
    }
  }
  if (req.method === 'POST' && expandMatch) {
    const r = expandCanary(expandMatch[1]);
    if (r.status !== 200) return redirect(res, `/batches?error=${encodeURIComponent(r.error)}`);
    return redirect(res, '/batches');
  }
  if (req.method === 'POST' && cancelMatch) {
    cancel(cancelMatch[1]);
    return redirect(res, '/batches');
  }
  if (req.method === 'POST' && pathname === '/sites') {
    const f = await readForm(req);
    const channels = f.getAll('channels');
    try {
      const input = {
        label: f.get('label')?.trim(),
        siteurl: f.get('siteurl')?.trim(),
        environment: f.get('environment') ?? 'production',
        hosting: f.get('hosting')?.trim() ?? '',
        channels: channels.join(','),
        siblings: f.get('siblings')?.trim() ?? '',
        cpanel: channels.includes('cpanel')
          ? { url: f.get('cpanel_url')?.trim(), user: f.get('cpanel_user')?.trim(), token: f.get('cpanel_token')?.trim(), vhost: f.get('cpanel_vhost')?.trim() }
          : null,
      };
      const site = createSite(input);
      auditEvent('admin', 'site.created', site.id, { label: input.label, siteurl: input.siteurl, channels: input.channels });
      return send(res, 201, siteCreatedPage({
        ...input,
        ...site,
        panelUrl: process.env.PANEL_PUBLIC_URL ?? `http://${req.headers.host}`,
        approverKeys: process.env.APPROVER_KEYS ?? '',
      }), 'text/html');
    } catch (err) {
      return send(res, 400, sitesPage(sitesView(), { error: err.message.includes('UNIQUE') ? 'Ese sitio ya está cargado.' : err.message }), 'text/html');
    }
  }

  // Pages
  if (req.method === 'GET' && pathname === '/') return send(res, 200, sitesPage(sitesView()), 'text/html');
  if (req.method === 'GET' && pathname === '/batches') {
    const q = url.searchParams;
    return send(res, 200, batchesPage(listBatches(), { sites: sitesView(), error: q.get('error'), highlight: q.get('nueva') }), 'text/html');
  }
  if (req.method === 'GET' && pathname === '/approvers') return send(res, 200, approversPage(approverKeys().map((k) => k.name)), 'text/html');
  if (req.method === 'GET' && pathname === '/audit') {
    const rows = db.prepare('SELECT at, actor, action, subject, detail FROM audit ORDER BY id DESC LIMIT 200').all();
    return send(res, 200, auditPage(rows), 'text/html');
  }
  send(res, 404, { error: 'not_found' });
}

sweep({ startup: true });
setInterval(sweep, 60_000).unref();

const server = http.createServer(async (req, res) => {
  try {
    await route(req, res);
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    log('error', 'request.error', { method: req.method, url: req.url, message: err.message });
    if (!res.headersSent) send(res, 500, { error: 'internal' });
  }
});
// Node's 5 s default races clients and proxies that reuse an idle socket just as the server closes it.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.listen(PORT, () => log('info', 'panel.listening', { port: PORT }));
