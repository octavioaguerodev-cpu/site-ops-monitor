// HTML del panel. Identidad visual neutral para publicación como proyecto personal.
// navy #060d2f, azul #0f61db, acento #66a3ff, paper #c7c9d3; Poppins, Plus Jakarta Sans (eyebrows), Instrument Serif (énfasis).

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function ago(iso) {
  if (!iso) return 'nunca';
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return 'recién';
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  return `hace ${Math.round(s / 86400)} d`;
}

const CSS = `
:root{--navy:#060d2f;--navy-2:#0c1442;--blue:#0f61db;--accent:#66a3ff;--paper:#c7c9d3;--white:#fff;
--line:rgba(255,255,255,.08);--glass:rgba(255,255,255,.035);--ok:#4ade80;--warn:#fcd34d;--crit:#f87171;--radius:18px}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:var(--navy);color:var(--paper);font:400 14px/1.55 Poppins,system-ui,sans-serif;-webkit-font-smoothing:antialiased;
background-image:radial-gradient(900px 500px at 15% -10%,rgba(15,97,219,.35),transparent 60%),radial-gradient(700px 400px at 100% 0,rgba(102,163,255,.12),transparent 60%);background-attachment:fixed}
a{color:var(--accent);text-decoration:none}
.wrap{max-width:1240px;margin:0 auto;padding:0 32px 64px}
header{display:flex;align-items:center;gap:24px;padding:22px 0;border-bottom:1px solid var(--line);margin-bottom:40px}
header .brand{font-weight:600;font-size:15px;color:var(--white);letter-spacing:.02em}
header .product{font:italic 400 22px/1 "Instrument Serif",Georgia,serif;color:var(--white);padding-left:20px;border-left:1px solid var(--line)}
nav{margin-left:auto;display:flex;gap:6px;padding:5px;border:1px solid var(--line);border-radius:999px;background:var(--glass)}
nav a{padding:8px 18px;border-radius:999px;color:var(--paper);font-weight:500;font-size:13px}
nav a.on{background:linear-gradient(180deg,#2a7bf0,var(--blue));color:var(--white);box-shadow:0 6px 24px rgba(15,97,219,.45)}
.eyebrow{font:600 11px/1 "Plus Jakarta Sans",system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:var(--accent)}
h1{font:600 38px/1.15 Poppins,sans-serif;color:var(--white);margin:12px 0 8px;letter-spacing:-.01em}
h1 em,h2 em{font:italic 400 1.08em "Instrument Serif",Georgia,serif;color:var(--accent)}
h2{font:600 20px/1.3 Poppins,sans-serif;color:var(--white);margin:0}
.lead{margin:0 0 32px;max-width:760px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:14px;margin-bottom:28px}
.card{background:var(--glass);border:1px solid var(--line);border-radius:var(--radius);backdrop-filter:blur(8px)}
.stat{padding:18px 20px}
.stat b{display:block;font:600 30px/1.1 Poppins,sans-serif;color:var(--white);margin-top:10px}
.stat.crit b{color:var(--crit)}.stat.warn b{color:var(--warn)}.stat.ok b{color:var(--ok)}
table{width:100%;border-collapse:collapse}
th{text-align:left;font:600 11px/1 "Plus Jakarta Sans",sans-serif;letter-spacing:.12em;text-transform:uppercase;color:rgba(199,201,211,.6);padding:16px 18px;border-bottom:1px solid var(--line)}
td{padding:16px 18px;border-bottom:1px solid var(--line);vertical-align:top}
tr:last-child td{border-bottom:0}
.site b{color:var(--white);font-weight:600}
.site small,.muted{color:rgba(199,201,211,.6);font-size:12px}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;color:var(--white)}
.pill{display:inline-flex;align-items:center;gap:7px;padding:4px 11px;border-radius:999px;font:600 11px/1.4 "Plus Jakarta Sans",sans-serif;letter-spacing:.06em;text-transform:uppercase;border:1px solid currentColor;white-space:nowrap}
.pill::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
.pill{color:var(--accent);background:rgba(102,163,255,.08)}
.pill.ok{color:var(--ok);background:rgba(74,222,128,.08)}
.pill.crit{color:var(--crit);background:rgba(248,113,113,.08)}
.pill.warn{color:var(--warn);background:rgba(252,211,77,.08)}
.pill.muted{color:rgba(199,201,211,.55);background:transparent}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chip{padding:3px 10px;border-radius:8px;font-size:12px;border:1px solid var(--line);background:rgba(255,255,255,.03)}
.chip.crit{color:#fecaca;border-color:rgba(248,113,113,.35);background:rgba(248,113,113,.08)}
.chip.warn{color:#fde68a;border-color:rgba(252,211,77,.3);background:rgba(252,211,77,.06)}
.chip.info{color:#cfe0ff;border-color:rgba(102,163,255,.3);background:rgba(102,163,255,.07)}
.batch{padding:26px 28px;margin-bottom:20px}
.batch-head{display:flex;align-items:flex-start;gap:16px;flex-wrap:wrap}
.batch-head .meta{margin-top:6px}
.batch-head .pill{margin-left:auto}
.approve{margin:20px 0 4px;padding:16px 18px;border-radius:14px;border:1px solid rgba(102,163,255,.35);background:linear-gradient(180deg,rgba(15,97,219,.18),rgba(15,97,219,.06));display:flex;align-items:center;gap:16px;flex-wrap:wrap}
.approve.canary{border-color:rgba(252,211,77,.45);background:linear-gradient(180deg,rgba(252,211,77,.14),rgba(252,211,77,.04))}
.approve p{margin:0;color:var(--white);flex:1;min-width:260px}
code.cmd{display:block;padding:12px 14px;border-radius:10px;background:rgba(0,0,0,.35);border:1px solid var(--line);user-select:all;overflow-x:auto;white-space:pre}
.btn{display:inline-flex;align-items:center;gap:8px;padding:11px 22px;border-radius:999px;border:0;cursor:pointer;font:600 13px Poppins,sans-serif;color:var(--white);background:linear-gradient(180deg,#2a7bf0,var(--blue));box-shadow:0 8px 28px rgba(15,97,219,.45)}
.btn:hover{filter:brightness(1.1)}
.btn.ghost{background:transparent;border:1px solid var(--line);box-shadow:none;color:var(--paper)}
.btn.ghost:hover{border-color:rgba(248,113,113,.5);color:#fecaca}
.btn[disabled]{opacity:.5;cursor:wait}
.btn.small{padding:7px 14px;font-size:12px}
.inline{display:inline}
.banner{padding:14px 18px;border-radius:14px;margin-bottom:22px;border:1px solid}
.banner.err{color:#fecaca;border-color:rgba(248,113,113,.4);background:rgba(248,113,113,.08)}
.banner.ok{color:#bbf7d0;border-color:rgba(74,222,128,.35);background:rgba(74,222,128,.07)}
.panel-form{margin-bottom:28px}
.panel-form>summary{list-style:none;cursor:pointer;padding:20px 24px;display:flex;align-items:center;gap:12px;color:var(--white);font-weight:600}
.panel-form>summary::-webkit-details-marker{display:none}
.panel-form>summary::before{content:"+";display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:var(--blue);color:#fff}
.panel-form[open]>summary::before{content:"–"}
.form{padding:0 24px 24px;display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px 20px}
.form .full{grid-column:1/-1}
label.field{display:flex;flex-direction:column;gap:7px;font:600 11px/1 "Plus Jakarta Sans",sans-serif;letter-spacing:.1em;text-transform:uppercase;color:rgba(199,201,211,.7)}
input[type=text],input[type=url],input[type=password],select{font:400 14px Poppins,sans-serif;color:var(--white);background:rgba(0,0,0,.25);border:1px solid var(--line);border-radius:10px;padding:11px 13px;outline:none}
input:focus,select:focus{border-color:var(--accent);box-shadow:0 0 0 3px rgba(102,163,255,.18)}
select option{background:var(--navy)}
.checks{display:flex;flex-wrap:wrap;gap:8px}
.check{display:inline-flex;align-items:center;gap:8px;padding:8px 12px;border:1px solid var(--line);border-radius:10px;cursor:pointer;font-size:13px;color:var(--paper);text-transform:none;letter-spacing:0;font-weight:400}
.check:has(input:checked){border-color:var(--accent);background:rgba(102,163,255,.1);color:var(--white)}
.check input{accent-color:var(--blue)}
.hint{font-size:12px;color:rgba(199,201,211,.55);text-transform:none;letter-spacing:0;font-weight:400}
.batch.new{border-color:rgba(102,163,255,.6);box-shadow:0 0 0 1px rgba(102,163,255,.25),0 20px 60px rgba(15,97,219,.25)}
.excluded{margin:18px 0 0}
.excluded .eyebrow{color:rgba(199,201,211,.6);display:block;margin-bottom:8px}
.steps{margin-top:22px;border-top:1px solid var(--line)}
.site-group{padding:14px 0 4px;color:var(--white);font-weight:600}
.step{display:grid;grid-template-columns:34px minmax(170px,1.1fr) 80px 120px 2fr;gap:14px;align-items:start;padding:10px 0;border-bottom:1px dashed var(--line)}
.step:last-child{border-bottom:0}
.num{width:26px;height:26px;border-radius:50%;display:grid;place-items:center;font:600 11px "Plus Jakarta Sans",sans-serif;border:1px solid var(--line);color:var(--paper)}
.step.ok .num{border-color:rgba(74,222,128,.5);color:var(--ok)}
.step.failed .num{border-color:rgba(248,113,113,.6);color:var(--crit)}
.step.running .num,.step.released .num{border-color:var(--accent);color:var(--accent);box-shadow:0 0 0 4px rgba(102,163,255,.12)}
.by{font-size:12px;color:rgba(199,201,211,.6)}
.result.err{color:#fecaca}
details summary{cursor:pointer;color:rgba(199,201,211,.55);font-size:12px;margin-top:4px}
details pre{white-space:pre-wrap;word-break:break-all;font:12px/1.5 ui-monospace,monospace;background:rgba(0,0,0,.3);padding:10px;border-radius:8px;margin:6px 0 0;color:var(--paper)}
.empty{padding:48px;text-align:center}
footer{margin-top:40px;color:rgba(199,201,211,.4);font-size:12px}
@media (max-width:900px){.step{grid-template-columns:34px 1fr;}.step>*:nth-child(n+3){grid-column:2}}
`;

function layout({ title, active, refresh, body, script = '', nav = true }) {
  const link = (href, key, text) => `<a href="${href}"${active === key ? ' class="on"' : ''}>${text}</a>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Site Ops Monitor</title>${refresh ? `<meta http-equiv="refresh" content="${refresh}">` : ''}
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600&family=Plus+Jakarta+Sans:wght@500;600&family=Instrument+Serif:ital@1&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body><div class="wrap">
<header><span class="brand">Site Ops</span><span class="product">Monitor</span>
${nav ? `<nav>${link('/', 'sites', 'Sitios')}${link('/batches', 'batches', 'Tandas')}${link('/approvers', 'approvers', 'Aprobadores')}${link('/audit', 'audit', 'Auditoría')}</nav>
<form class="inline" method="post" action="/logout"><button class="btn ghost small" type="submit">Salir</button></form>` : ''}</header>
${body}
<footer>Site Ops Monitor · plano de control y parcheo con aprobación humana${refresh ? ' · se actualiza solo cada ' + refresh + ' s' : ''}</footer>
</div>${script ? `<script>${script}</script>` : ''}</body></html>`;
}

const banner = (error) => (error ? `<div class="banner err">${esc(error)}</div>` : '');

/** Browser-side base64 of an ArrayBuffer, shared by the passkey scripts. */
const B64 = 'const b64=(buf)=>btoa(String.fromCharCode(...new Uint8Array(buf)));';

// ---------------------------------------------------------------- auth

export function loginPage(error, next = '') {
  const body = `<div class="card batch" style="max-width:440px;margin:8vh auto">
<section>
<span class="eyebrow">Acceso</span>
<h1>Entrar al <em>Monitor</em></h1>
<p class="lead">Contraseña del panel. Los sitios y las passkeys no pasan por acá.</p>
${banner(error)}
<form class="form" method="post" action="/login" style="padding:0;grid-template-columns:1fr">
  <input type="hidden" name="next" value="${esc(next)}">
  <label class="field">Contraseña<input type="password" name="password" required autofocus autocomplete="current-password"></label>
  <div><button class="btn" type="submit">Entrar</button></div>
</form>
</section></div>`;
  return layout({ title: 'Entrar', active: null, nav: false, body });
}

// ---------------------------------------------------------------- audit

export function auditPage(rows) {
  const body = rows
    .map((r) => `<tr>
  <td class="mono">${esc(r.at)}</td>
  <td><b>${esc(r.actor)}</b></td>
  <td class="mono">${esc(r.action)}</td>
  <td class="mono">${esc(r.subject)}</td>
  <td><pre style="margin:0;white-space:pre-wrap;word-break:break-word">${esc(r.detail)}</pre></td>
</tr>`)
    .join('');
  const content = `<span class="eyebrow">Trazabilidad</span>
<h1>Historial de <em>auditoría</em></h1>
<p class="lead">Quién propuso, aprobó, expandió o canceló cada tanda, y cómo terminó. Sin payloads ni secretos.</p>
<div class="card">${rows.length ? `<table><tr><th>Fecha</th><th>Actor</th><th>Acción</th><th>Sujeto</th><th>Detalle</th></tr>${body}</table>` : '<div class="empty">Todavía no hay eventos.</div>'}</div>`;
  return layout({ title: 'Auditoría', active: 'audit', body: content });
}

// ---------------------------------------------------------------- sites

const STATUS_PILL = { reportando: 'ok', atrasado: 'warn', desconocido: 'crit' };

export function sitesPage(sites, { error } = {}) {
  const count = (fn) => sites.filter(fn).length;
  const stale = count((s) => s.status === 'atrasado');
  const unknown = count((s) => s.status === 'desconocido');
  const reporting = sites.length - stale - unknown;
  const crit = count((s) => s.warnings.some((w) => w.level === 'crit'));
  const updates = count((s) => s.warnings.some((w) => w.level === 'info'));
  const stats = `<div class="stats">
  <div class="card stat"><span class="eyebrow">Activos</span><b>${sites.length}</b></div>
  <div class="card stat ok"><span class="eyebrow">Reportando</span><b>${reporting}</b></div>
  <div class="card stat ${stale ? 'warn' : ''}"><span class="eyebrow">Atrasados</span><b>${stale}</b></div>
  <div class="card stat ${unknown ? 'crit' : ''}"><span class="eyebrow">Desconocidos</span><b>${unknown}</b></div>
  <div class="card stat ${crit ? 'crit' : ''}"><span class="eyebrow">Con alertas</span><b>${crit}</b></div>
  <div class="card stat ${updates ? 'warn' : ''}"><span class="eyebrow">Con updates</span><b>${updates}</b></div>
</div>`;
  const rows = sites
    .map((s) => {
      const sum = s.summary ?? { primary: s.report?.wp?.version ?? '—', runtime: s.report?.php?.version ?? '—', runtimeSub: s.report?.php?.sapi ?? '' };
      return `<tr>
  <td class="site"><b>${esc(s.label)}</b><br><span class="mono">${esc(s.siteurl)}</span><br>
    <small>${esc(s.environment)} · ${esc(s.hosting || 'sin hosting')} · canales: ${esc(s.channels || '—')}</small>
    ${s.siblings ? `<br><small>Hermanas: ${esc(s.siblings)}</small>` : ''}</td>
  <td><span class="pill ${STATUS_PILL[s.status] ?? 'crit'}">${esc(s.status)}</span><br><small class="muted">${esc(ago(s.received_at))}</small></td>
  <td class="mono">${esc(sum.primary)}</td>
  <td><span class="mono">${esc(sum.runtime)}</span>${sum.runtimeSub ? `<br><small class="muted">${esc(sum.runtimeSub)}</small>` : ''}</td>
  <td><div class="chips">${s.warnings.map((w) => `<span class="chip ${w.level}">${esc(w.text)}</span>`).join('') || '<span class="muted">Sin avisos</span>'}</div></td>
</tr>`;
    })
    .join('');
  const body = `<span class="eyebrow">Inventario multi-adaptador</span>
<h1>Estado de los <em>sitios y nodos</em></h1>
<p class="lead">Cada activo informa su estado real desde adentro (plugin WordPress o agente Linux). Un activo que no reporta queda como desconocido, nunca como sano.</p>
${banner(error)}
${stats}
<details class="card panel-form"${error ? ' open' : ''}><summary>Agregar un sitio o nodo</summary>
<form class="form" method="post" action="/sites">
  <label class="field">Nombre<input type="text" name="label" required placeholder="Mi activo (producción)"></label>
  <label class="field">URL del activo<input type="url" name="siteurl" required placeholder="https://www.ejemplo.com.ar"></label>
  <label class="field">Entorno<select name="environment"><option value="production">Producción</option><option value="staging">Staging</option><option value="development">Desarrollo</option></select></label>
  <label class="field">Hosting / Infra<input type="text" name="hosting" placeholder="Banahosting, VPS, Docker, AWS…"></label>
  <div class="field full"><label class="field">Adaptadores / Canales</label><div class="checks">
    <label class="check"><input type="checkbox" name="channels" value="wp" checked> WordPress (plugin)</label>
    <label class="check"><input type="checkbox" name="channels" value="cpanel"> cPanel (para cambiar PHP)</label>
    <label class="check"><input type="checkbox" name="channels" value="linux"> Linux (agente de nodo)</label>
  </div></div>
  <label class="field full">Otras instalaciones en la misma cuenta<input type="text" name="siblings" placeholder="public_html/old, otro-servicio…"><span class="hint">Las que el agente no ve: quedan anotadas para no olvidarlas.</span></label>
  <label class="field">cPanel: URL<input type="url" name="cpanel_url" placeholder="https://servidor:2083"></label>
  <label class="field">cPanel: usuario<input type="text" name="cpanel_user"></label>
  <label class="field">cPanel: token<input type="password" name="cpanel_token" autocomplete="off"></label>
  <label class="field">cPanel: dominio (vhost)<input type="text" name="cpanel_vhost" placeholder="ejemplo.com.ar"></label>
  <div class="full"><button class="btn" type="submit">Agregar activo</button></div>
</form></details>
<div class="card">${sites.length ? `<table><tr><th>Sitio</th><th>Estado</th><th>WordPress / OS</th><th>PHP / Runtime</th><th>Avisos</th></tr>${rows}</table>` : '<div class="empty">No hay sitios cargados.</div>'}</div>`;
  return layout({ title: 'Sitios', active: 'sites', body });
}

/** Shown once after creating an asset: the secret is not stored anywhere the UI can show it again. */
export function siteCreatedPage(s) {
  const isLinux = String(s.channels ?? '').split(',').includes('linux');
  const php = (k, v) => `define( '${k}', '${String(v).replace(/'/g, "\\'")}' );`;
  const config = isLinux
    ? [
        `EON_MONITOR_URL=${s.panelUrl}`,
        `EON_MONITOR_SITE_ID=${s.id}`,
        `EON_MONITOR_SECRET=${s.secret}`,
        `EON_MONITOR_APPROVER_KEYS=${s.approverKeys}`,
        `EON_AGENT_URL=${s.siteurl}`,
      ].join('\n')
    : [
        php('EON_MONITOR_URL', s.panelUrl),
        php('EON_MONITOR_SITE_ID', s.id),
        php('EON_MONITOR_SECRET', s.secret),
        php('EON_MONITOR_APPROVER_KEYS', s.approverKeys),
      ].join('\n');
  const instructions = isLinux
    ? `<ol class="lead">
  <li>Copiá <span class="mono">agent/linux-agent.mjs</span> al nodo Linux (Node.js &ge; 22).</li>
  <li>Exportá estas variables de entorno y levantá el agente:</li>
</ol>`
    : `<ol class="lead">
  <li>Subí el plugin <span class="mono">site-ops-monitor</span> a <span class="mono">wp-content/plugins/</span> (o a <span class="mono">mu-plugins/</span>) y activalo.</li>
  <li>Pegá estas líneas en <span class="mono">wp-config.php</span>, arriba de <span class="mono">/* That's all, stop editing! */</span>:</li>
</ol>`;
  const body = `<span class="eyebrow">Activo agregado</span>
<h1>${esc(s.label)} <em>listo</em></h1>
<div class="banner ok">El activo quedó cargado. Esta pantalla es la única vez que se muestra la clave secreta: copiala ahora.</div>
<section class="card batch">
<h2>Conectar el activo</h2>
${instructions}
<code class="cmd mono">${esc(config)}</code>
<p class="muted" style="margin-top:14px">En cuanto envíe su primer heartbeat aparece como "reportando". Si no aparece, sigue como desconocido.</p>
<p style="margin-top:22px"><a class="btn" href="/">Volver a sitios</a></p>
</section>`;
  return layout({ title: 'Sitio agregado', active: 'sites', body });
}

// ---------------------------------------------------------------- batches

const BATCH_STATUS = {
  proposed: ['Pendiente de aprobación', 'warn'],
  running: ['En curso', ''],
  done: ['Terminada', 'ok'],
  failed: ['Cortada', 'crit'],
  cancelled: ['Cancelada', 'muted'],
};
const STEP_STATUS = {
  pending: ['En espera', 'muted'],
  released: ['Enviado', ''],
  running: ['Ejecutando', ''],
  ok: ['OK', 'ok'],
  failed: ['Falló', 'crit'],
  cancelled: ['Cancelado', 'muted'],
};
const JOB_LABEL = {
  backup_db: 'Backup de la base',
  block_upgrade: 'Bloquear /wp-content/upgrade/',
  probe_upgrade: 'Comprobar 403 desde afuera',
  core_update_minor: 'Update de core (misma rama)',
  plugin_update: 'Update de plugin',
  verify: 'Verificar checksums, admins y uploads',
  http_check: 'Home y login en 200',
  set_php: 'Cambiar PHP (cPanel)',
  linux_clean_tmp: 'Limpiar temporales (/tmp)',
  linux_security_patch: 'Aplicar parches de seguridad (Linux)',
  linux_service_reload: 'Recargar servicio (Linux)',
  linux_verify: 'Verificar servicios y salud del nodo',
  agent_health_check: 'Comprobar /health del agente en 200',
};

function summary(step) {
  const r = step.result;
  if (!r) return '';
  if (!r.ok) return r.error ?? 'falló';
  switch (step.type) {
    case 'backup_db': return `${Math.round(r.bytes / 1024)} KB · ${r.tables} tablas · ${r.rows} filas`;
    case 'block_upgrade': return 'Regla agregada al .htaccess';
    case 'probe_upgrade': return `Responde ${r.status}`;
    case 'core_update_minor':
    case 'plugin_update':
    case 'set_php': return r.unchanged ? `Ya estaba en ${r.to}` : `${r.from} → ${r.to}`;
    case 'verify': return 'Checksums, admins y uploads limpios';
    case 'http_check': return `Home ${r.home} · login ${r.login}`;
    case 'linux_clean_tmp': return `${r.removed ?? 0} archivos temporales eliminados`;
    case 'linux_security_patch': return (r.updated ?? []).join(', ') || 'Paquetes al día';
    case 'linux_service_reload': return `${r.service} activo (recargas: ${r.reloads})`;
    case 'linux_verify': return `Nodo ${r.hostname} · servicios OK · kernel ${r.kernel}`;
    case 'agent_health_check': return `/health responde ${r.status}`;
    default: return 'OK';
  }
}

function stepRow(s) {
  const [label, cls] = STEP_STATUS[s.status] ?? [s.status, ''];
  const params = s.payload ? JSON.parse(s.payload).params : {};
  const detail = s.type === 'plugin_update'
    ? params.file
    : s.type === 'core_update_minor' || s.type === 'set_php'
      ? `→ ${params.version}`
      : s.type === 'linux_service_reload'
        ? params.service
        : '';
  const sum = summary(s);
  return `<div class="step ${esc(s.status)}">
  <span class="num">${s.seq + 1}</span>
  <div><div style="color:var(--white)">${esc(JOB_LABEL[s.type] ?? s.type)}</div>${detail ? `<span class="mono">${esc(detail)}</span>` : ''}</div>
  <span class="by">${s.executor === 'site' ? 'Sitio' : 'Panel'}</span>
  <span><span class="pill ${cls}">${esc(label)}</span></span>
  <div>${sum ? `<div class="result ${s.result?.ok ? '' : 'err'}">${esc(sum)}</div>` : '<span class="muted">—</span>'}
    ${s.result ? `<details><summary>Ver detalle</summary><pre>${esc(JSON.stringify(s.result, null, 2))}</pre></details>` : ''}</div>
</div>`;
}

function batchCard(b, highlight) {
  const [label, cls] = b.canary_paused
    ? ['Canary OK · en pausa', 'warn']
    : (BATCH_STATUS[b.status] ?? [b.status, '']);
  let lastSite = null;
  const steps = b.steps
    .map((s) => {
      const head = s.site !== lastSite ? `<div class="site-group mono">${esc(s.site)}</div>` : '';
      lastSite = s.site;
      return head + stepRow(s);
    })
    .join('');
  const meta = [
    `Plan <span class="mono">${esc(b.plan)}</span>`,
    b.rollout === 'canary' ? 'despliegue canary' : null,
    `creada ${esc(ago(b.created_at))}`,
    b.clickup_task ? `tarea ${esc(b.clickup_task)}` : null,
    b.approved_by ? `aprobada por ${esc(b.approved_by)} ${esc(ago(b.approved_at))}` : null,
    b.report_status ? `ClickUp: ${esc(b.report_status)}` : null,
  ].filter(Boolean).join(' · ');
  const cancelBtn = ['proposed', 'running'].includes(b.status)
    ? `<form class="inline" method="post" action="/batches/${esc(b.id)}/cancel" data-confirm="¿Cancelar la tanda? Lo que ya se ejecutó no se deshace."><button class="btn ghost" type="submit">Cancelar</button></form>`
    : '';
  const canaryGate = b.canary_paused
    ? `<div class="approve canary"><p>El primer activo (canary) completó todos sus pasos y verificaciones sin errores. Confirmá para liberar el resto de la tanda.</p>
<form class="inline" method="post" action="/batches/${esc(b.id)}/expand"><button class="btn" type="submit">Expandir al resto</button></form>${cancelBtn}</div>`
    : '';
  return `<section class="card batch${b.id === highlight ? ' new' : ''}" id="b-${esc(b.id)}">
<div class="batch-head"><div><h2>${esc(b.title)}</h2><div class="meta muted">${meta}</div></div><span class="pill ${cls}">${esc(label)}</span></div>
${b.status === 'proposed' ? `<div class="approve"><p>Revisá los pasos. Al aprobar, tu dispositivo te pide la huella, el PIN o Windows Hello.</p>
<button class="btn" type="button" data-approve="${esc(b.id)}">Aprobar con passkey</button>${cancelBtn}</div>` : canaryGate || (cancelBtn ? `<div style="margin-top:16px">${cancelBtn}</div>` : '')}
${b.exclusions.length ? `<div class="excluded"><span class="eyebrow">Excluidos por regla</span><div class="chips">${b.exclusions.map((e) => `<span class="chip warn">${esc(e.site)} · ${esc(e.reason)}</span>`).join('')}</div></div>` : ''}
<div class="steps">${steps}</div>
</section>`;
}

function newBatchForm(sites) {
  const plan = (value, text, checked = false) =>
    `<label class="check"><input type="radio" name="plan_type" value="${value}"${checked ? ' checked' : ''}> ${text}</label>`;
  return `<details class="card panel-form"><summary>Nueva tanda</summary>
<form class="form" method="post" action="/batches">
  <div class="field full"><label class="field">Qué hacer</label><div class="checks">
    ${plan('core-minor', 'Actualizar WordPress (misma rama)', true)}
    ${plan('block-upgrade', 'Solo bloquear /wp-content/upgrade/')}
    ${plan('plugin', 'Actualizar un plugin (WP)')}
    ${plan('php', 'Cambiar PHP (cPanel)')}
    ${plan('linux-patch', 'Parches de seguridad (Linux)')}
    ${plan('linux-service', 'Recargar servicio (Linux)')}
    ${plan('health-audit', 'Auditoría de integridad (WP + Linux)')}
  </div></div>
  <label class="field">Plugin<input type="text" name="plugin_file" placeholder="akismet/akismet.php"><span class="hint">Solo si elegiste "Actualizar un plugin".</span></label>
  <label class="field">Versión de PHP<input type="text" name="php_version" placeholder="ea-php83"><span class="hint">Solo si elegiste "Cambiar PHP".</span></label>
  <label class="field">Servicio Linux<input type="text" name="service_name" placeholder="nginx"><span class="hint">Solo si elegiste "Recargar servicio".</span></label>
  <div class="field full"><label class="field">Estrategia de despliegue</label><div class="checks">
    <label class="check"><input type="radio" name="rollout" value="auto" checked> Continuo (frena ante el primer fallo)</label>
    <label class="check"><input type="radio" name="rollout" value="canary"> Canary con pausa (valida el primer activo antes de expandir)</label>
  </div></div>
  <div class="field full"><label class="field">En qué sitios / nodos</label><div class="checks">
    <label class="check"><input type="checkbox" name="sites" value="all"> Todos</label>
    ${sites.map((s) => `<label class="check"><input type="checkbox" name="sites" value="${esc(s.siteurl)}"> ${esc(s.label)}</label>`).join('')}
  </div><span class="hint">Los que no soportan la capacidad o tienen restricciones quedan afuera solos y la tanda dice por qué.</span></div>
  <label class="field">Título<input type="text" name="title" placeholder="CVE-2026-119977"></label>
  <label class="field">Tarea de ClickUp<input type="text" name="task" placeholder="86b1abcde"><span class="hint">Al terminar se deja un comentario ahí.</span></label>
  <div class="full"><button class="btn" type="submit">Armar tanda</button></div>
</form></details>`;
}

const APPROVE_JS = `${B64}
document.querySelectorAll('form[data-confirm]').forEach((f) => f.addEventListener('submit', (ev) => {
  if (!confirm(f.dataset.confirm)) ev.preventDefault();
}));
document.querySelectorAll('[data-approve]').forEach((btn) => btn.addEventListener('click', async () => {
  btn.disabled = true;
  const id = btn.dataset.approve;
  try {
    const b = await (await fetch('/api/batches/' + id)).json();
    const challenge = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(b.manifest));
    const cred = await navigator.credentials.get({ publicKey: { challenge, userVerification: 'required', timeout: 120000 } });
    const r = await fetch('/api/batches/' + id + '/approve', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ authenticator_data: b64(cred.response.authenticatorData), client_data: b64(cred.response.clientDataJSON), signature: b64(cred.response.signature) }) });
    if (!r.ok) throw new Error((await r.json()).error);
    location.reload();
  } catch (e) {
    alert('No se aprobó: ' + e.message);
    btn.disabled = false;
  }
}));`;

export function batchesPage(batches, { sites = [], error, highlight } = {}) {
  const live = batches.some((b) => b.status === 'running' && !b.canary_paused);
  const body = `<span class="eyebrow">Operaciones</span>
<h1>Tandas de <em>trabajo</em></h1>
<p class="lead">Cada tanda corre paso a paso sobre los adaptadores compatibles. Si un paso falla, la tanda se corta y no sigue con el próximo activo.</p>
${banner(error)}
${newBatchForm(sites)}
${batches.length ? batches.map((b) => batchCard(b, highlight)).join('') : '<div class="card empty">Todavía no hay tandas.</div>'}`;
  return layout({ title: 'Tandas', active: 'batches', refresh: live ? 5 : 0, body, script: APPROVE_JS });
}

// ---------------------------------------------------------------- approvers

const REGISTER_JS = `${B64}
document.getElementById('reg').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const name = document.getElementById('approver-name').value.trim().replace(/[:,]/g, '');
  try {
    const cred = await navigator.credentials.create({ publicKey: {
      rp: { name: 'Site Ops Monitor' },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name, displayName: name },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    } });
    if (cred.response.getPublicKeyAlgorithm() !== -7) throw new Error('el dispositivo no usa ES256');
    document.getElementById('line').textContent = name + ':' + b64(cred.response.getPublicKey());
    document.getElementById('out').hidden = false;
  } catch (e) {
    alert('No se pudo crear la passkey: ' + e.message);
  }
});`;

export function approversPage(names) {
  const body = `<span class="eyebrow">Seguridad</span>
<h1>Quién <em>aprueba</em></h1>
<p class="lead">Ninguna tanda corre sin la passkey de un aprobador: huella, PIN o Windows Hello. La clave privada queda en el dispositivo; ni el Monitor ni los agentes la tienen.</p>
<section class="card batch">
<h2>Aprobadores activos</h2>
<div class="chips" style="margin-top:14px">${names.map((n) => `<span class="chip info">${esc(n)}</span>`).join('') || '<span class="muted">Ninguno: nadie puede aprobar todavía.</span>'}</div>
</section>
<section class="card batch">
<h2>Registrar mi passkey</h2>
<form id="reg" class="form" style="padding:18px 0 0">
  <label class="field">Tu nombre<input type="text" id="approver-name" required placeholder="Tu nombre"></label>
  <div class="full"><button class="btn" type="submit">Crear passkey</button></div>
</form>
<div id="out" hidden style="margin-top:18px">
  <p style="color:var(--white)">Listo. Para que esta passkey pueda aprobar, agregá esta línea (separada por coma de las que ya haya):</p>
  <code class="cmd mono" id="line"></code>
  <ol class="muted" style="margin-top:14px">
    <li>En el Monitor: variable <span class="mono">APPROVER_KEYS</span>, y reiniciarlo.</li>
    <li>En cada sitio WordPress: <span class="mono">EON_MONITOR_APPROVER_KEYS</span> en <span class="mono">wp-config.php</span>.</li>
    <li>En cada nodo Linux: variable <span class="mono">EON_MONITOR_APPROVER_KEYS</span> del agente.</li>
  </ol>
  <p class="hint">Se pide a mano a propósito: si alguien entra al Monitor no puede sumarse como aprobador de los activos.</p>
</div>
</section>`;
  return layout({ title: 'Aprobadores', active: 'approvers', body, script: REGISTER_JS });
}
