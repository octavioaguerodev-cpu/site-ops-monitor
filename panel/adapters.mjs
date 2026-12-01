// Adapter & capability contract. The control plane plans, approves and audits operations by capability;
// each adapter translates a high-level plan into a closed allowlist of steps (or an exclusion reason).

export const STALE_MS = 3 * 3600_000; // heartbeat is hourly: 3 missed = unknown

export const ADAPTERS = {
  wp: {
    id: 'wp',
    label: 'WordPress (plugin)',
    capabilities: ['db.backup', 'wp.upgrade.block', 'wp.core.update_minor', 'wp.plugin.update', 'wp.verify'],
    signedJobs: ['backup_db', 'block_upgrade', 'core_update_minor', 'plugin_update', 'verify'],
  },
  cpanel: {
    id: 'cpanel',
    label: 'cPanel (UAPI)',
    capabilities: ['cpanel.php.set'],
    signedJobs: ['set_php'],
  },
  linux: {
    id: 'linux',
    label: 'Linux (agente)',
    capabilities: ['linux.security.patch', 'linux.tmp.clean', 'linux.service.reload', 'linux.verify'],
    signedJobs: ['linux_security_patch', 'linux_clean_tmp', 'linux_service_reload', 'linux_verify'],
  },
};

export const KNOWN_CHANNELS = new Set(Object.keys(ADAPTERS));
export const SIGNED_JOBS = new Set(Object.values(ADAPTERS).flatMap((a) => a.signedJobs));

const PLUGIN_FILE_RE = /^[a-z0-9._-]+\/[a-z0-9._-]+\.php$/i;
const PHP_VERSION_RE = /^(ea-)?php\d{2,3}$/;
const SERVICE_NAME_RE = /^[a-z0-9_-]{1,32}$/i;

export const parseChannels = (raw) =>
  String(raw ?? '')
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);

const branch = (v) => String(v ?? '').split('.').slice(0, 2).join('.');
const cmpVersion = (a, b) => {
  const pa = String(a ?? '').split('.').map(Number);
  const pb = String(b ?? '').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
};

/** Effective capabilities for an asset from its registered channels and latest report. */
export function assetCapabilities(site, report) {
  const channels = parseChannels(site.channels);
  const caps = new Set();
  const f = report?.flags ?? {};
  if (channels.includes('wp')) {
    caps.add('wp.verify');
    if (!f.disallow_file_mods && !f.automatic_updater_disabled && !f.auto_updater_disabled && (!f.fs_method || f.fs_method === 'direct')) {
      for (const c of ADAPTERS.wp.capabilities) caps.add(c);
    }
  }
  if (channels.includes('cpanel') && site.cpanel_url) {
    for (const c of ADAPTERS.cpanel.capabilities) caps.add(c);
  }
  if (channels.includes('linux')) {
    caps.add('linux.verify');
    if (!f.maintenance_lock && !f.read_only_root) {
      for (const c of ADAPTERS.linux.capabilities) caps.add(c);
    }
  }
  return [...caps];
}

/** Normalized stack summary for the inventory view and API, independent of whether the asset is WordPress or Linux. */
export function assetSummary(site, report) {
  const channels = parseChannels(site.channels);
  const isLinux = channels.includes('linux') || report?.adapter === 'linux';
  if (isLinux) {
    return {
      adapter: 'linux',
      primary: report?.host ? `${report.host.distro ?? 'Linux'} (${report.host.kernel ?? 'kernel'})` : '—',
      runtime: report?.runtime ? `${report.runtime.name} ${report.runtime.version}` : '—',
      runtimeSub: report?.host?.arch ?? '',
      capabilities: assetCapabilities(site, report),
    };
  }
  return {
    adapter: 'wordpress',
    primary: report?.wp?.version ?? '—',
    runtime: report?.php?.version ?? '—',
    runtimeSub: report?.php?.sapi ?? '',
    capabilities: assetCapabilities(site, report),
  };
}

/** Adapter-aware warnings: crit = act now, warn = blocks automatic operations, info = pending updates. */
export function assetWarnings(site, report, probe) {
  if (!report) return [];
  const w = [];
  const add = (level, text) => w.push({ level, text });
  const channels = parseChannels(site.channels);
  const f = report.flags ?? {};

  if (report.environment && report.environment !== site.environment) {
    add('warn', `Entorno ${report.environment} ≠ declarado ${site.environment}`);
  }

  if (channels.includes('wp')) {
    if (probe !== 403) add('crit', `/wp-content/upgrade/ responde ${probe ?? 'sin respuesta'}`);
    if (f.disallow_file_mods) add('warn', 'DISALLOW_FILE_MODS');
    if (f.auto_updater_disabled || f.automatic_updater_disabled) add('warn', 'Auto-update apagado');
    if (f.fs_method && f.fs_method !== 'direct') add('warn', `fs_method=${f.fs_method}`);
    if (report.php?.sapi === 'cli') add('warn', 'Reporte desde CLI: el PHP puede no ser el de la web');
    if (report.wp?.updates?.length) add('info', `Core: ${report.wp.updates.join(', ')}`);
    for (const p of (report.plugins ?? []).filter((p) => p.update)) {
      add('info', `${p.file.split('/')[0]} ${p.version} → ${p.update}`);
    }
  }

  if (channels.includes('linux')) {
    if (f.maintenance_lock) add('warn', 'MAINTENANCE_LOCK');
    if (f.read_only_root) add('warn', 'Filesystem raíz read-only');
    for (const svc of (report.services ?? []).filter((s) => s.active === false)) {
      add('crit', `Servicio caído: ${svc.name}`);
    }
    if (report.packages?.pending_security?.length) {
      add('info', `Seguridad: ${report.packages.pending_security.map((p) => `${p.name} ${p.from} → ${p.to}`).join(', ')}`);
    }
    if ((report.disk?.tmp_files ?? 0) > 0) {
      add('info', `/tmp: ${report.disk.tmp_files} archivos temporales`);
    }
  }

  return w;
}

function planWordPress(plan, site, report, channels) {
  if (!channels.includes('wp')) return 'sin canal wp';
  const f = report.flags ?? {};
  if (f.disallow_file_mods) return 'DISALLOW_FILE_MODS activo';
  if (f.automatic_updater_disabled || f.auto_updater_disabled) return 'auto-update apagado a propósito';
  if (f.fs_method !== 'direct') return `fs_method=${f.fs_method}: el upgrader pediría credenciales`;
  const admins = (report.admins ?? []).map((a) => a.user_login);

  if (plan === 'block-upgrade') {
    return [
      { executor: 'site', type: 'block_upgrade' },
      { executor: 'panel', type: 'probe_upgrade' },
    ];
  }
  if (plan === 'core-minor') {
    const current = report.wp?.version;
    if (!current) return 'sin versión de WordPress reportada';
    const target = (report.wp?.updates ?? [])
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
    if (!PLUGIN_FILE_RE.test(file) || file.includes('..')) throw new Error(`archivo de plugin inválido: ${file}`);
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
  return null;
}

function planLinux(plan, site, report, channels) {
  if (!channels.includes('linux')) return 'sin canal linux';
  const f = report.flags ?? {};
  if (f.maintenance_lock) return 'MAINTENANCE_LOCK activo';
  if (f.read_only_root) return 'filesystem raíz en solo lectura';

  if (plan === 'linux-patch') {
    const pending = report.packages?.pending_security ?? [];
    if (!pending.length) return 'sin parches de seguridad pendientes';
    return [
      { executor: 'site', type: 'linux_clean_tmp' },
      { executor: 'site', type: 'linux_security_patch', params: { packages: pending } },
      { executor: 'site', type: 'linux_verify' },
      { executor: 'panel', type: 'agent_health_check' },
    ];
  }
  if (plan === 'linux-maint') {
    return [
      { executor: 'site', type: 'linux_clean_tmp' },
      { executor: 'site', type: 'linux_verify' },
      { executor: 'panel', type: 'agent_health_check' },
    ];
  }
  if (plan.startsWith('linux-service:')) {
    const service = plan.slice('linux-service:'.length);
    if (!SERVICE_NAME_RE.test(service)) throw new Error(`nombre de servicio inválido: ${service}`);
    const declared = (report.services ?? []).some((s) => s.name === service);
    if (!declared) return `servicio ${service} no declarado por el agente`;
    return [
      { executor: 'site', type: 'linux_service_reload', params: { service } },
      { executor: 'site', type: 'linux_verify' },
      { executor: 'panel', type: 'agent_health_check' },
    ];
  }
  return null;
}

/**
 * Steps for one asset, or a string saying why the asset is excluded.
 * Exceptions stop by rule, not by opinion.
 */
export function planAsset(plan, site, report) {
  const fresh = site.received_at && Date.now() - Date.parse(site.received_at) < STALE_MS;
  if (!fresh) return 'desconocido: sin heartbeat reciente';
  const channels = parseChannels(site.channels);

  if (plan.startsWith('php:')) {
    const version = plan.slice(4);
    if (!PHP_VERSION_RE.test(version)) throw new Error(`versión de PHP inválida: ${version}`);
    if (!channels.includes('cpanel') || !site.cpanel_url) return 'sin canal cpanel';
    return [
      { executor: 'panel', type: 'set_php', params: { version } },
      { executor: 'panel', type: 'http_check' },
    ];
  }

  if (plan === 'health-audit') {
    if (channels.includes('wp')) {
      const f = report.flags ?? {};
      if (f.disallow_file_mods) return 'DISALLOW_FILE_MODS activo';
      if (f.fs_method !== 'direct') return `fs_method=${f.fs_method}: el upgrader pediría credenciales`;
      const admins = (report.admins ?? []).map((a) => a.user_login);
      return [
        { executor: 'site', type: 'verify', params: { admins } },
        { executor: 'panel', type: 'http_check' },
      ];
    }
    if (channels.includes('linux')) {
      const f = report.flags ?? {};
      if (f.maintenance_lock) return 'MAINTENANCE_LOCK activo';
      return [
        { executor: 'site', type: 'linux_verify' },
        { executor: 'panel', type: 'agent_health_check' },
      ];
    }
    return 'sin adaptador compatible para auditoría';
  }

  if (plan === 'core-minor' || plan === 'block-upgrade' || plan.startsWith('plugin:')) {
    return planWordPress(plan, site, report, channels);
  }

  if (plan === 'linux-patch' || plan === 'linux-maint' || plan.startsWith('linux-service:')) {
    return planLinux(plan, site, report, channels);
  }

  throw new Error(`plan desconocido: ${plan}`);
}
