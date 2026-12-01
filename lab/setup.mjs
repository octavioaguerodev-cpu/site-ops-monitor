// Levanta el lab y deja los tres sitios instalados y conectados al panel. Se puede correr de nuevo: salta lo ya instalado.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { approverLine, docker, ensurePasskey, here, panelCli, panelJson, sleep, wp } from './lib.mjs';

const SITES = [
  { svc: 'wp-a', label: 'Lab A (rama 6.9 con update)', wpVersion: '6.9.4', oldPlugin: ['akismet', '5.6'] },
  {
    svc: 'wp-b',
    label: 'Lab B (rama vieja, updates apagados)',
    wpVersion: '6.8.3',
    cpanel: ['--channels', 'wp,cpanel', '--cpanel-url', 'http://fakes:9000', '--cpanel-user', 'lab', '--cpanel-token', 'labtoken', '--cpanel-vhost', 'wp-b'],
  },
  { svc: 'wp-c', cloneOf: 'wp-a' },
];

mkdirSync(join(here, '.cache'), { recursive: true });
const phar = join(here, '.cache', 'wp-cli.phar');
if (!existsSync(phar)) {
  const res = await fetch('https://raw.githubusercontent.com/wp-cli/builds/gh-pages/phar/wp-cli.phar');
  if (!res.ok) throw new Error(`wp-cli.phar: HTTP ${res.status}`);
  writeFileSync(phar, Buffer.from(await res.arrayBuffer()));
}

// Lab approver passkey: a key file stands in for the device. In real life it is created in /approvers.
ensurePasskey();
const approvers = approverLine('Lab');
writeFileSync(join(here, '.env'), `APPROVER_KEYS=${approvers}\n`);

docker(['up', '-d', '--wait'], { stdio: 'inherit' });

const keys = {};
for (const site of SITES) {
  const { svc } = site;
  // The image writes wp-config.php on first start, slightly after the container reports running.
  for (let i = 0; ; i++) {
    try {
      docker(['exec', '-T', svc, 'test', '-f', 'wp-config.php']);
      break;
    } catch {
      if (i > 30) throw new Error(`${svc}: no apareció wp-config.php`);
      await sleep(1000);
    }
  }
  let installed = true;
  try {
    wp(svc, 'core', 'is-installed');
  } catch {
    installed = false;
  }

  if (!installed) {
    const url = `http://${svc}`;
    if (site.wpVersion) wp(svc, 'core', 'download', `--version=${site.wpVersion}`, '--force', '--skip-content');
    wp(svc, 'core', 'install', `--url=${url}`, `--title=${svc}`, '--admin_user=admin', '--admin_password=lab',
      '--admin_email=lab@example.com', '--skip-email');
    if (site.oldPlugin) wp(svc, 'plugin', 'install', site.oldPlugin[0], `--version=${site.oldPlugin[1]}`, '--force');

    keys[svc] = site.cloneOf
      ? keys[site.cloneOf]
      : JSON.parse(panelCli('add', '--label', site.label, '--siteurl', url, '--env', 'production', '--hosting', 'docker-lab', ...(site.cpanel ?? [])));
    if (!keys[svc]) throw new Error(`${svc}: ${site.cloneOf} tiene que instalarse en la misma corrida`);

    wp(svc, 'config', 'set', 'SITE_OPS_MONITOR_URL', 'http://panel:8080', '--type=constant');
    wp(svc, 'config', 'set', 'SITE_OPS_MONITOR_SITE_ID', keys[svc].id, '--type=constant');
    wp(svc, 'config', 'set', 'SITE_OPS_MONITOR_SECRET', keys[svc].secret, '--type=constant');
    wp(svc, 'plugin', 'activate', 'site-ops-monitor');
  }
  wp(svc, 'config', 'set', 'SITE_OPS_MONITOR_APPROVER_KEYS', approvers, '--type=constant');
  // Send the first heartbeat now instead of waiting up to an hour, so the lab is demo-ready when setup ends.
  // Run it through wp-cron over HTTP, so the report carries the web PHP SAPI, not the CLI one.
  wp(svc, 'eval', "wp_schedule_single_event(time()-5, 'site_ops_monitor_heartbeat');");
  docker(['exec', '-T', 'panel', 'node', '-e',
    `fetch('http://${svc}/wp-cron.php?doing_wp_cron').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))`]);
  console.log(`${svc}: ${installed ? 'ya instalado' : `instalado${site.cloneOf ? ` como clon de ${site.cloneOf}` : ''}`}`);
}

// A Linux host node running agent/linux-agent.mjs (same HMAC + WebAuthn protocol as the WordPress plugin).
let registered = await panelJson('/api/sites');
let linuxCfgExists = true;
try {
  docker(['exec', '-T', 'linux-a', 'test', '-f', '/state/linux-a/agent-config.json']);
} catch {
  linuxCfgExists = false;
}
if (!registered.some((s) => s.siteurl === 'http://linux-a:8090') || !linuxCfgExists) {
  const linuxKey = JSON.parse(
    panelCli('add', '--label', 'Lab Linux A (nodo alpine)', '--siteurl', 'http://linux-a:8090', '--env', 'production', '--hosting', 'docker-lab', '--channels', 'linux'),
  );
  const cfgJson = JSON.stringify({
    panelUrl: 'http://panel:8080',
    siteId: linuxKey.id,
    secret: linuxKey.secret,
    approverKeys: approvers,
    agentUrl: 'http://linux-a:8090',
    environment: 'production',
  });
  docker(['exec', '-T', 'linux-a', 'node', '-e',
    `const fs=require('node:fs');fs.mkdirSync('/state/linux-a',{recursive:true});fs.writeFileSync('/state/linux-a/agent-config.json',Buffer.from('${Buffer.from(cfgJson).toString('base64')}','base64'))`]);
} else {
  docker(['exec', '-T', 'linux-a', 'node', '-e',
    `const fs=require('node:fs'),p='/state/linux-a/agent-config.json',c=JSON.parse(fs.readFileSync(p,'utf8'));c.approverKeys=Buffer.from('${Buffer.from(approvers).toString('base64')}','base64').toString();fs.writeFileSync(p,JSON.stringify(c))`]);
}
docker(['exec', '-T', 'linux-a', 'node', '/app/linux-agent.mjs', '--heartbeat']);
console.log(`linux-a: ${linuxCfgExists ? 'ya instalado' : 'instalado y conectado (adaptador linux)'}`);

// A registered site with no plugin: it must stay "desconocido", never healthy.
registered = await panelJson('/api/sites');
if (!registered.some((s) => s.siteurl === 'http://wp-d')) {
  panelCli('add', '--label', 'Lab D (sin plugin)', '--siteurl', 'http://wp-d', '--hosting', 'externo', '--channels', '');
}
console.log('wp-d: registrado sin plugin (queda desconocido)');

console.log('Lab listo. Monitor: http://localhost:8080  ·  Check (lab recién creado): npm run lab:check');
