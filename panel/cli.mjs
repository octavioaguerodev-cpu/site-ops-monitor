// Alta de sitios por script (el lab la usa). Lo diario se hace desde la web del Monitor.
import { parseArgs } from 'node:util';
import { createSite, db } from './store.mjs';

const USAGE = `uso:
  node cli.mjs add --label <nombre> --siteurl <url> [--env production|staging|development|local] [--hosting <x>] [--channels wp,cpanel] [--siblings <nota>]
                   [--cpanel-url https://host:2083 --cpanel-user <u> --cpanel-token <t> --cpanel-vhost <dominio>]
  node cli.mjs list`;

const [cmd, ...args] = process.argv.slice(2);

if (cmd === 'add') {
  const { values: v } = parseArgs({
    args,
    options: {
      label: { type: 'string' },
      siteurl: { type: 'string' },
      env: { type: 'string', default: 'production' },
      hosting: { type: 'string', default: '' },
      channels: { type: 'string', default: 'wp' },
      siblings: { type: 'string', default: '' },
      'cpanel-url': { type: 'string' },
      'cpanel-user': { type: 'string' },
      'cpanel-token': { type: 'string' },
      'cpanel-vhost': { type: 'string' },
    },
  });
  const cpanel = v['cpanel-url']
    ? { url: v['cpanel-url'], user: v['cpanel-user'], token: v['cpanel-token'], vhost: v['cpanel-vhost'] }
    : null;
  // The secret is shown once; it goes into the site's wp-config.php.
  console.log(JSON.stringify(createSite({ label: v.label, siteurl: v.siteurl, environment: v.env, hosting: v.hosting, channels: v.channels, siblings: v.siblings, cpanel })));
} else if (cmd === 'list') {
  console.table(db.prepare('SELECT id, label, siteurl, environment, hosting, channels FROM sites').all());
} else {
  console.error(USAGE);
  process.exit(1);
}
