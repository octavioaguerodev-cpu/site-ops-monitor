import { execFileSync } from 'node:child_process';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const here = dirname(fileURLToPath(import.meta.url));
export const PANEL = 'http://127.0.0.1:8080';
/** Lab stand-in for an approver's passkey: a P-256 key on disk. In real life it never leaves the device. */
export const PASSKEY = join(here, '.cache', 'passkey.pem');

let session = '';

/** Logs into the panel once per process and keeps the session cookie for the helpers below. */
export async function panelLogin() {
  if (session) return session;
  const res = await fetch(`${PANEL}/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ password: process.env.PANEL_PASSWORD ?? 'lab' }),
    redirect: 'manual',
  });
  if (res.status !== 303) throw new Error(`login del panel: HTTP ${res.status}`);
  const cookies = res.headers.getSetCookie?.() ?? [res.headers.get('set-cookie')];
  session = cookies.filter(Boolean).map((c) => c.split(';')[0]).join('; ');
  if (!session) throw new Error('login del panel: sin cookie de sesión');
  return session;
}

export async function panelFetch(path, opts = {}) {
  await panelLogin();
  return fetch(`${PANEL}${path}`, { ...opts, headers: { ...(opts.headers ?? {}), cookie: session } });
}

export async function panelJson(path) {
  const res = await panelFetch(path);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

export const docker = (args, opts = {}) =>
  execFileSync('docker', ['compose', '-f', join(here, 'docker-compose.yml'), ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    ...opts,
  });

/** WP-CLI inside the site container, so it runs with the same PHP as the web. */
export const wp = (svc, ...args) =>
  docker([
    'exec', '-T', '-u', 'www-data', '-e', 'HOME=/tmp', '-e', 'WP_CLI_CACHE_DIR=/tmp/wp-cli',
    svc, 'php', '/opt/wp-cli.phar', ...args,
  ]).trim();

export const panelCli = (...args) => docker(['exec', '-T', 'panel', 'node', 'cli.mjs', ...args]).trim();

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function ensurePasskey(file = PASSKEY) {
  if (!existsSync(file)) {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    writeFileSync(file, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 });
  }
  return file;
}

/** "Name:<SPKI base64>", the same line /approvers prints after creating a passkey. */
export const approverLine = (name, file = PASSKEY) =>
  `${name}:${createPublicKey(createPrivateKey(readFileSync(file))).export({ format: 'der', type: 'spki' }).toString('base64')}`;

/** What navigator.credentials.get() returns for the batch manifest, signed with a key file. */
export function assertion(manifest, file = PASSKEY, { userVerified = true } = {}) {
  const authData = Buffer.concat([
    createHash('sha256').update('localhost').digest(),
    Buffer.from([userVerified ? 0x05 : 0x01]), // UP | UV
    Buffer.from([0, 0, 0, 1]),
  ]);
  const clientData = Buffer.from(JSON.stringify({
    type: 'webauthn.get',
    challenge: createHash('sha256').update(manifest).digest('base64url'),
    origin: 'http://localhost:8080',
  }));
  const signature = sign('sha256', Buffer.concat([authData, createHash('sha256').update(clientData).digest()]), createPrivateKey(readFileSync(file)));
  return { authenticator_data: authData.toString('base64'), client_data: clientData.toString('base64'), signature: signature.toString('base64') };
}

/** Approves a batch through the same endpoint the "Aprobar con passkey" button uses. */
export async function approveBatch(id, file = PASSKEY, opts) {
  const batch = await panelJson(`/api/batches/${id}`);
  const res = await panelFetch(`/api/batches/${id}/approve`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(assertion(batch.manifest, file, opts)),
  });
  return { status: res.status, body: await res.json() };
}

/** Submits the "Nueva tanda" form. Returns the new batch id, or throws with the panel's message. */
export async function proposeBatch(form) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(form)) for (const x of [v].flat()) body.append(k, x);
  const res = await panelFetch('/batches', { method: 'POST', body, redirect: 'manual' });
  const location = new URL(res.headers.get('location'), PANEL);
  if (location.searchParams.get('error')) throw new Error(location.searchParams.get('error'));
  return location.searchParams.get('nueva');
}
