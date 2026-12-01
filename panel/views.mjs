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
:root,[data-theme="dark"]{color-scheme:dark;--bg:#111315;--surface:#191c1e;--surface-2:#202427;--ink:#ecebe6;--ink-2:#c9c7c1;--muted:#94979a;--line:#2b2f32;--line-strong:#3a4044;--accent:#e0a458;--accent-ink:#f2c98a;--accent-soft:#2a2318;--accent-line:#5a4528;--ok:#7fc99a;--ok-soft:#16261c;--ok-line:#2f5c40;--warn:#e3b566;--warn-soft:#2a2317;--warn-line:#5c4726;--crit:#e08585;--crit-soft:#2a1a1a;--crit-line:#5c2e2e;--btn-bg:#ecebe6;--btn-ink:#141618;--btn-hover:#d8d6cf;--input-bg:#141719;--code-bg:#141719;--focus:rgba(224,164,88,.18);--radius:12px;--shadow:0 1px 2px rgba(0,0,0,.25),0 1px 3px rgba(0,0,0,.3)}
[data-theme="light"]{color-scheme:light;--bg:#f5f3ee;--surface:#fffdf8;--surface-2:#f0ede6;--ink:#1d1c19;--ink-2:#4a4843;--muted:#77746d;--line:#e2ddd2;--line-strong:#d2cbbd;--accent:#9a651f;--accent-ink:#7a4f17;--accent-soft:#f7efe1;--accent-line:#e6d3b0;--ok:#2f7a4d;--ok-soft:#edf7f0;--ok-line:#bfe3cc;--warn:#a8681c;--warn-soft:#fbf1df;--warn-line:#ecd3a8;--crit:#b04a4a;--crit-soft:#fbeeee;--crit-line:#e8c4c4;--btn-bg:#1d1c19;--btn-ink:#fffdf8;--btn-hover:#34312b;--input-bg:#fffdf8;--code-bg:#f0ede6;--focus:rgba(154,101,31,.15);--shadow:0 1px 2px rgba(16,24,40,.04),0 1px 3px rgba(16,24,40,.06)}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:var(--bg);color:var(--ink-2);font:400 14px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline}
.wrap{max-width:1180px;margin:0 auto;padding:0 28px 64px}
header{display:flex;align-items:center;gap:8px;padding:20px 0;border-bottom:1px solid var(--line);margin-bottom:36px}
header .brand{font-weight:650;font-size:15px;color:var(--ink);letter-spacing:-.01em}
header .product{font-weight:400;font-size:15px;color:var(--muted)}
.header-actions{margin-left:auto;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
nav{display:flex;gap:4px}
nav a{padding:8px 12px;border-radius:8px;color:var(--muted);font-weight:500;font-size:13px}
nav a:hover{background:var(--surface-2);color:var(--ink);text-decoration:none}
nav a.on{background:var(--surface);color:var(--accent);box-shadow:var(--shadow)}
.theme-switch{background:none;border:0;padding:0;cursor:pointer;display:inline-flex;align-items:center;line-height:0;border-radius:999px}
.theme-switch-track{width:44px;height:24px;border-radius:999px;background:var(--surface-2);border:1px solid var(--line-strong);position:relative;display:block;transition:background .2s,border-color .2s}
.theme-switch-knob{position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:var(--ink);transition:transform .2s,background .2s}
[data-theme="light"] .theme-switch-track{background:var(--accent-soft);border-color:var(--accent-line)}
[data-theme="light"] .theme-switch-knob{transform:translateX(20px);background:var(--accent)}
.theme-switch:hover .theme-switch-track{border-color:var(--accent)}
.theme-switch:focus-visible{outline:none}
.theme-switch:focus-visible .theme-switch-track{box-shadow:0 0 0 3px var(--focus)}
.eyebrow{font-size:11px;font-weight:650;letter-spacing:.12em;text-transform:uppercase;color:var(--accent)}
h1{font-size:32px;line-height:1.2;color:var(--ink);margin:10px 0 8px;letter-spacing:-.02em;font-weight:650}
h1 em,h2 em{font-style:normal;color:var(--accent);font-weight:650}
h2{font-size:18px;line-height:1.35;color:var(--ink);margin:0;font-weight:600}
.lead{margin:0 0 30px;max-width:740px;color:var(--ink-2)}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:24px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow)}
.stat{padding:16px 18px}
.stat b{display:block;font-size:28px;line-height:1.1;color:var(--ink);margin-top:8px;font-weight:650}
.stat.crit b{color:var(--crit)}.stat.warn b{color:var(--warn)}.stat.ok b{color:var(--ok)}
table{width:100%;border-collapse:collapse}
th{text-align:left;font-size:11px;font-weight:650;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);padding:14px 16px;border-bottom:1px solid var(--line)}
td{padding:14px 16px;border-bottom:1px solid var(--line);vertical-align:top}
tr:last-child td{border-bottom:0}
.site b{color:var(--ink);font-weight:600}
.site small,.muted{color:var(--muted);font-size:12px}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;color:var(--ink)}
.pill{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;font-size:11px;font-weight:600;letter-spacing:.03em;text-transform:uppercase;border:1px solid var(--line-strong);background:var(--surface-2);color:var(--ink-2);white-space:nowrap}
.pill::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
.pill.ok{color:var(--ok);background:var(--ok-soft);border-color:var(--ok-line)}
.pill.crit{color:var(--crit);background:var(--crit-soft);border-color:var(--crit-line)}
.pill.warn{color:var(--warn);background:var(--warn-soft);border-color:var(--warn-line)}
.pill.muted{color:var(--muted);background:var(--surface-2)}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chip{padding:3px 9px;border-radius:6px;font-size:12px;border:1px solid var(--line);background:var(--surface-2);color:var(--ink-2)}
.chip.crit{color:var(--crit);border-color:var(--crit-line);background:var(--crit-soft)}
.chip.warn{color:var(--warn);border-color:var(--warn-line);background:var(--warn-soft)}
.chip.info{color:var(--accent-ink);border-color:var(--accent-line);background:var(--accent-soft)}
.batch{padding:22px 24px;margin-bottom:18px}
.batch-head{display:flex;align-items:flex-start;gap:14px;flex-wrap:wrap}
.batch-head .meta{margin-top:5px}
.batch-head .pill{margin-left:auto}
.approve{margin:18px 0 2px;padding:14px 16px;border-radius:10px;border:1px solid var(--accent-line);background:var(--accent-soft);display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.approve.canary{border-color:var(--warn-line);background:var(--warn-soft)}
.approve p{margin:0;color:var(--ink);flex:1;min-width:240px}
code.cmd{display:block;padding:12px 14px;border-radius:8px;background:var(--code-bg);border:1px solid var(--line);color:var(--ink);user-select:all;overflow-x:auto;white-space:pre}
.btn{display:inline-flex;align-items:center;gap:8px;padding:10px 18px;border-radius:8px;border:1px solid var(--btn-bg);cursor:pointer;font-family:inherit;font-size:13px;font-weight:600;color:var(--btn-ink);background:var(--btn-bg)}
.btn:hover{background:var(--btn-hover);border-color:var(--btn-hover)}
.btn.ghost{background:transparent;border:1px solid var(--line-strong);color:var(--ink-2)}
.btn.ghost:hover{border-color:var(--crit);color:var(--crit);background:var(--crit-soft)}
.theme-toggle:hover{border-color:var(--accent);color:var(--accent);background:var(--accent-soft)}
.btn[disabled]{opacity:.55;cursor:wait}
.btn.small{padding:6px 12px;font-size:12px}
.inline{display:inline}
.banner{padding:12px 16px;border-radius:10px;margin-bottom:20px;border:1px solid}
.banner.err{color:var(--crit);border-color:var(--crit-line);background:var(--crit-soft)}
.banner.ok{color:var(--ok);border-color:var(--ok-line);background:var(--ok-soft)}
.panel-form{margin-bottom:24px}
.panel-form>summary{list-style:none;cursor:pointer;padding:16px 20px;display:flex;align-items:center;gap:10px;color:var(--ink);font-weight:600}
.panel-form>summary::-webkit-details-marker{display:none}
.panel-form>summary::before{content:"+";display:grid;place-items:center;width:22px;height:22px;border-radius:50%;background:var(--accent-soft);color:var(--accent);font-weight:600}
.panel-form[open]>summary::before{content:"–"}
.form{padding:0 20px 20px;display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:14px 18px}
.form .full{grid-column:1/-1}
.field-group{display:flex;flex-direction:column;gap:8px}
.field-label{font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
label.field{display:flex;flex-direction:column;gap:6px;font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
input[type=text],input[type=url],input[type=password],select{font-family:inherit;font-size:14px;color:var(--ink);background:var(--input-bg);border:1px solid var(--line-strong);border-radius:8px;padding:10px 12px;outline:none}
input:focus,select:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--focus)}
select option{background:var(--surface)}
.checks{display:flex;flex-wrap:wrap;gap:8px}
.check{display:inline-flex;align-items:center;gap:8px;padding:7px 11px;border:1px solid var(--line);border-radius:8px;cursor:pointer;font-size:13px;color:var(--ink-2);text-transform:none;letter-spacing:0;font-weight:400;background:var(--surface)}
.check:has(input:checked){border-color:var(--accent-line);background:var(--accent-soft);color:var(--accent-ink)}
.check input{accent-color:var(--accent)}
.hint{font-size:12px;color:var(--muted);text-transform:none;letter-spacing:0;font-weight:400}
.batch.new{border-color:var(--accent-line);box-shadow:0 0 0 3px var(--focus),var(--shadow)}
.excluded{margin:16px 0 0}
.excluded .eyebrow{color:var(--muted);display:block;margin-bottom:6px}
.steps{margin-top:18px;border-top:1px solid var(--line)}
.site-group{padding:12px 0 4px;color:var(--ink);font-weight:600}
.step{display:grid;grid-template-columns:30px minmax(170px,1.1fr) 70px 110px 2fr;gap:12px;align-items:start;padding:9px 0;border-bottom:1px dashed var(--line)}
.step:last-child{border-bottom:0}
.num{width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font-size:11px;font-weight:600;border:1px solid var(--line-strong);color:var(--muted);background:var(--surface)}
.step.ok .num{border-color:var(--ok-line);color:var(--ok);background:var(--ok-soft)}
.step.failed .num{border-color:var(--crit-line);color:var(--crit);background:var(--crit-soft)}
.step.running .num,.step.released .num{border-color:var(--accent-line);color:var(--accent);background:var(--accent-soft)}
.by{font-size:12px;color:var(--muted)}
.result.err{color:var(--crit)}
details summary{cursor:pointer;color:var(--muted);font-size:12px;margin-top:4px}
details pre{white-space:pre-wrap;word-break:break-all;font:12px/1.5 ui-monospace,monospace;background:var(--code-bg);border:1px solid var(--line);padding:10px;border-radius:8px;margin:6px 0 0;color:var(--ink)}
.empty{padding:44px;text-align:center;color:var(--muted)}
footer{margin-top:36px;color:var(--muted);font-size:12px}
@media (max-width:900px){header{flex-wrap:wrap}.header-actions{width:100%;order:3;justify-content:flex-start}nav{overflow-x:auto}.step{grid-template-columns:30px 1fr}.step>*:nth-child(n+3){grid-column:2}}
`;

const THEME_JS = `(() => {
  const btn = document.querySelector('[data-theme-toggle]');
  if (!btn) return;
  const root = document.documentElement;
  const sync = () => {
    const light = root.dataset.theme === 'light';
    btn.setAttribute('aria-checked', String(light));
    btn.setAttribute('aria-label', light ? 'Cambiar a tema oscuro' : 'Cambiar a tema claro');
    btn.title = light ? 'Cambiar a tema oscuro' : 'Cambiar a tema claro';
  };
  sync();
  btn.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
    try { localStorage.setItem('siteops-theme', root.dataset.theme); } catch {}
    sync();
  });
})();`;

function layout({ title, active, refresh, body, script = '', nav = true }) {
  const link = (href, key, text) => `<a href="${href}"${active === key ? ' class="on"' : ''}>${text}</a>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Site Ops Monitor</title>${refresh ? `<meta http-equiv="refresh" content="${refresh}">` : ''}
<script>try{const t=localStorage.getItem('siteops-theme');document.documentElement.dataset.theme=t==='light'?'light':'dark';}catch{}</script>
<style>${CSS}</style></head><body><div class="wrap">
<header><span class="brand">Site Ops</span><span class="product">Monitor</span>
<div class="header-actions">
${nav ? `<nav>${link('/', 'sites', 'Sitios')}${link('/batches', 'batches', 'Tandas')}${link('/approvers', 'approvers', 'Aprobadores')}${link('/audit', 'audit', 'Auditoría')}</nav>` : ''}
<button class="theme-switch" type="button" data-theme-toggle role="switch" aria-checked="false" aria-label="Cambiar a tema claro" title="Cambiar tema"><span class="theme-switch-track" aria-hidden="true"><span class="theme-switch-knob"></span></span></button>
${nav ? `<form class="inline" method="post" action="/logout"><button class="btn ghost small" type="submit">Salir</button></form>` : ''}
</div></header>
${body}
<footer>Site Ops Monitor · plano de control y parcheo con aprobación humana${refresh ? ' · se actualiza solo cada ' + refresh + ' s' : ''}</footer>
</div><script>${THEME_JS}</script>${script ? `<script>${script}</script>` : ''}</body></html>`;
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
  <div class="field-group full"><span class="field-label">Adaptadores / Canales</span><div class="checks">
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
        `SITE_OPS_MONITOR_URL=${s.panelUrl}`,
        `SITE_OPS_MONITOR_SITE_ID=${s.id}`,
        `SITE_OPS_MONITOR_SECRET=${s.secret}`,
        `SITE_OPS_MONITOR_APPROVER_KEYS=${s.approverKeys}`,
        `SITE_OPS_AGENT_URL=${s.siteurl}`,
      ].join('\n')
    : [
        php('SITE_OPS_MONITOR_URL', s.panelUrl),
        php('SITE_OPS_MONITOR_SITE_ID', s.id),
        php('SITE_OPS_MONITOR_SECRET', s.secret),
        php('SITE_OPS_MONITOR_APPROVER_KEYS', s.approverKeys),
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
  <div class="field-group full"><span class="field-label">Qué hacer</span><div class="checks">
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
  <div class="field-group full"><span class="field-label">Estrategia de despliegue</span><div class="checks">
    <label class="check"><input type="radio" name="rollout" value="auto" checked> Continuo (frena ante el primer fallo)</label>
    <label class="check"><input type="radio" name="rollout" value="canary"> Canary con pausa (valida el primer activo antes de expandir)</label>
  </div></div>
  <div class="field-group full"><span class="field-label">En qué sitios / nodos</span><div class="checks">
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
    <li>En cada sitio WordPress: <span class="mono">SITE_OPS_MONITOR_APPROVER_KEYS</span> en <span class="mono">wp-config.php</span>.</li>
    <li>En cada nodo Linux: variable <span class="mono">SITE_OPS_MONITOR_APPROVER_KEYS</span> del agente.</li>
  </ol>
  <p class="hint">Se pide a mano a propósito: si alguien entra al Monitor no puede sumarse como aprobador de los activos.</p>
</div>
</section>`;
  return layout({ title: 'Aprobadores', active: 'approvers', body, script: REGISTER_JS });
}
