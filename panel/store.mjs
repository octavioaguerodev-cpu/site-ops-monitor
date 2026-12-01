import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { KNOWN_CHANNELS, parseChannels } from './adapters.mjs';
import { encryptSecret, isEncrypted } from './crypto.mjs';

const file = process.env.PANEL_DB ?? 'data/panel.db';
mkdirSync(dirname(file), { recursive: true });

export const db = new DatabaseSync(file);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS sites (
    id            TEXT PRIMARY KEY,
    label         TEXT NOT NULL,
    siteurl       TEXT NOT NULL UNIQUE,
    environment   TEXT NOT NULL,
    hosting       TEXT NOT NULL DEFAULT '',
    channels      TEXT NOT NULL DEFAULT '',
    siblings      TEXT NOT NULL DEFAULT '',
    secret        TEXT NOT NULL,
    cpanel_url    TEXT,
    cpanel_user   TEXT,
    cpanel_token  TEXT,
    cpanel_vhost  TEXT,
    created_at    TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS site_state (
    site_id       TEXT PRIMARY KEY REFERENCES sites(id),
    received_at   TEXT NOT NULL,
    report        TEXT NOT NULL,
    upgrade_probe INTEGER,
    probed_at     TEXT
  );
  CREATE TABLE IF NOT EXISTS clones (
    site_id    TEXT NOT NULL REFERENCES sites(id),
    siteurl    TEXT NOT NULL,
    first_seen TEXT NOT NULL,
    last_seen  TEXT NOT NULL,
    report     TEXT NOT NULL,
    PRIMARY KEY (site_id, siteurl)
  );
  CREATE TABLE IF NOT EXISTS batches (
    id              TEXT PRIMARY KEY,
    title           TEXT NOT NULL,
    plan            TEXT NOT NULL,
    rollout         TEXT NOT NULL DEFAULT 'auto', -- auto | canary
    canary_expanded INTEGER NOT NULL DEFAULT 0,
    clickup_task    TEXT,
    status          TEXT NOT NULL, -- proposed | running | done | failed | cancelled
    exclusions      TEXT NOT NULL, -- JSON [{site, reason}]
    approval        TEXT,          -- JSON WebAuthn assertion over the manifest (one passkey touch per batch)
    approved_by     TEXT,
    approved_at     TEXT,
    finished_at     TEXT,
    report_status   TEXT,
    created_at      TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS steps (
    id         TEXT PRIMARY KEY,
    batch_id   TEXT NOT NULL REFERENCES batches(id),
    seq        INTEGER NOT NULL,
    site_id    TEXT NOT NULL REFERENCES sites(id),
    executor   TEXT NOT NULL, -- site | panel
    type       TEXT NOT NULL,
    payload    TEXT,          -- canonical JSON covered by the approval; NULL for read-only panel checks
    status     TEXT NOT NULL, -- pending | released | running | ok | failed | cancelled
    result     TEXT,
    updated_at TEXT NOT NULL,
    UNIQUE (batch_id, seq)
  );
  -- Append-only trail of who did what to which batch/site. No payloads, no secrets.
  CREATE TABLE IF NOT EXISTS audit (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    at      TEXT NOT NULL,
    actor   TEXT NOT NULL,
    action  TEXT NOT NULL,
    subject TEXT NOT NULL DEFAULT '',
    detail  TEXT NOT NULL DEFAULT '{}'
  );
`);

// Schema migration for pre-0.4 databases without rollout/canary columns.
const batchCols = new Set(db.prepare('PRAGMA table_info(batches)').all().map((c) => c.name));
if (!batchCols.has('rollout')) db.exec(`ALTER TABLE batches ADD COLUMN rollout TEXT NOT NULL DEFAULT 'auto'`);
if (!batchCols.has('canary_expanded')) db.exec(`ALTER TABLE batches ADD COLUMN canary_expanded INTEGER NOT NULL DEFAULT 0`);

export const now = () => new Date().toISOString();

const insertAudit = db.prepare('INSERT INTO audit (at, actor, action, subject, detail) VALUES (?, ?, ?, ?, ?)');

/** Appends an audit row. `detail` must hold identifiers and decisions, never secrets or payloads. */
export function auditEvent(actor, action, subject, detail = {}) {
  insertAudit.run(now(), actor, action, String(subject), JSON.stringify(detail));
}

const ENVIRONMENTS = ['production', 'staging', 'development', 'local'];

function validateHttpUrl(raw, fieldName) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error(`${fieldName} inválida`);
  }
  if (!/^https?:$/.test(u.protocol)) throw new Error(`${fieldName} tiene que ser http(s)`);
  if (u.username || u.password) throw new Error(`${fieldName} no puede incluir credenciales en la URL`);
  return u;
}

/** Registers an asset (WordPress site, Linux host, etc.). The secret is returned once. */
export function createSite({ label, siteurl, environment = 'production', hosting = '', channels = 'wp', siblings = '', cpanel = null }) {
  const cleanLabel = String(label ?? '').trim();
  const cleanUrl = String(siteurl ?? '').trim();
  if (!cleanLabel || !cleanUrl) throw new Error('faltan nombre o URL');
  if (cleanLabel.length > 120) throw new Error('el nombre es demasiado largo');
  if (!ENVIRONMENTS.includes(environment)) throw new Error(`entorno inválido: ${environment}`);
  validateHttpUrl(cleanUrl, 'la URL');
  const parsedChannels = parseChannels(channels);
  for (const ch of parsedChannels) {
    if (!KNOWN_CHANNELS.has(ch)) throw new Error(`canal desconocido: ${ch}`);
  }
  if (cpanel) validateHttpUrl(cpanel.url, 'la URL de cPanel');
  const site = { id: randomUUID(), secret: randomBytes(32).toString('hex') };
  db.prepare(
    `INSERT INTO sites (id, label, siteurl, environment, hosting, channels, siblings, secret, cpanel_url, cpanel_user, cpanel_token, cpanel_vhost, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(site.id, cleanLabel, cleanUrl, environment, hosting, parsedChannels.join(','), siblings, site.secret,
    cpanel?.url ?? null, cpanel?.user ?? null, encryptSecret(cpanel?.token ?? null), cpanel?.vhost ?? null, now());
  return site;
}

/** Encrypts legacy plaintext tokens left by versions before 0.3.0. Idempotent. */
export function migrateSecrets() {
  const rows = db.prepare('SELECT id, cpanel_token FROM sites WHERE cpanel_token IS NOT NULL').all();
  const update = db.prepare('UPDATE sites SET cpanel_token = ? WHERE id = ?');
  let changed = 0;
  for (const row of rows) {
    if (isEncrypted(row.cpanel_token)) continue;
    update.run(encryptSecret(row.cpanel_token), row.id);
    changed++;
  }
  return changed;
}

/** Same install if host and path match; scheme is ignored (http/https flips are common). */
export function sameSite(a, b) {
  try {
    const key = (s) => {
      const u = new URL(s);
      return (u.host + u.pathname).replace(/\/+$/, '').toLowerCase();
    };
    return key(a) === key(b);
  } catch {
    return false;
  }
}

/** URL under the site root, cache-busted so a CDN can't answer with a stale copy. */
export function siteUrl(siteurl, path) {
  const u = new URL(path, siteurl.endsWith('/') ? siteurl : `${siteurl}/`);
  u.searchParams.set('siteops', String(Date.now()));
  return u;
}
