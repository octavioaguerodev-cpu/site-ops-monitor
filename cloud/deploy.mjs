// Deploys the live interactive demo to Cloudflare Workers using CLOUDFLARE_API_TOKEN.
// Uploads cloud/worker.mjs + panel/adapters.mjs + panel/views.mjs as ES modules (zero dependencies, no bundler).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) {
  console.error('Falta CLOUDFLARE_API_TOKEN en el entorno.');
  process.exit(1);
}

const SCRIPT_NAME = process.env.CF_WORKER_NAME ?? 'site-ops-monitor';

async function cf(path, opts = {}) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(opts.headers ?? {}),
    },
  });
  const body = await res.json();
  if (!res.ok || !body.success) {
    throw new Error(`${opts.method ?? 'GET'} ${path}: ${JSON.stringify(body.errors ?? body)}`);
  }
  return body.result;
}

const accounts = await cf('/accounts');
const accountId = accounts[0]?.id;
if (!accountId) throw new Error('No se encontró la cuenta de Cloudflare');

const sub = await cf(`/accounts/${accountId}/workers/subdomain`).catch(async () =>
  cf(`/accounts/${accountId}/workers/subdomain`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ subdomain: 'octavioaguero-dev' }),
  }),
);

const form = new FormData();
const metadata = {
  main_module: 'worker.mjs',
  compatibility_date: '2026-01-01',
  bindings: [{ type: 'plain_text', name: 'PANEL_PASSWORD', text: 'lab' }],
};
form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
form.append('worker.mjs', new Blob([readFileSync(join(root, 'cloud', 'worker.mjs'))], { type: 'application/javascript+module' }), 'worker.mjs');
form.append('adapters.mjs', new Blob([readFileSync(join(root, 'panel', 'adapters.mjs'))], { type: 'application/javascript+module' }), 'adapters.mjs');
form.append('views.mjs', new Blob([readFileSync(join(root, 'panel', 'views.mjs'))], { type: 'application/javascript+module' }), 'views.mjs');

await cf(`/accounts/${accountId}/workers/scripts/${SCRIPT_NAME}`, {
  method: 'PUT',
  body: form,
});

await cf(`/accounts/${accountId}/workers/scripts/${SCRIPT_NAME}/subdomain`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ enabled: true }),
});

console.log(`Demo desplegada: https://${SCRIPT_NAME}.${sub.subdomain}.workers.dev`);
