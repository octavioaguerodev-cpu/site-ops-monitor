# Site Ops Monitor

A lab demo of an operations panel for a small WordPress fleet. Each site reports its **real** state to the panel; the panel proposes a batch of maintenance jobs; a developer approves the exact batch with a passkey; the site pulls the approved job on its next heartbeat and runs a **closed list** of operations. No shell, no arbitrary code, no agent holding production credentials.

> **Demo / lab only.** This is not production software. Do not expose the panel to the internet or point it at real sites without the hardening described in [Limitations & threat model](#limitations--threat-model).

## The problem

Patching a handful of client WordPress sites by hand breaks down in predictable ways: outside scans report the wrong core version, the inventory lives in a task tracker without domains, access is scattered across cPanel sessions and SSH keys, several sites have auto-updates disabled on purpose, and staging clones share production's credentials. The dangerous moment of a core CVE is the update itself, so the order of operations matters more than the scan.

This project is the smallest useful version of the answer: one panel, one outbound-only plugin, an allowlisted job list, and a human approval that the site can verify cryptographically.

## What it does

- **Inventory from the inside.** The plugin sends core/plugin/theme versions, PHP version and SAPI, filesystem method, auto-update flags, admins, and whether `/wp-content/upgrade/` is blocked.
- **Health states that do not lie.** `reportando` (fresh heartbeat), `atrasado` (reported before, missed the window), `desconocido` (never reported). A site that cannot be read is never shown as healthy.
- **Clone detection.** A staging copy with the same site id and secret gets `409`, is recorded as a clone, and never overwrites the real site or receives jobs.
- **Rule-based exclusions.** `DISALLOW_FILE_MODS`, disabled auto-updates, non-`direct` filesystem, missing channel, or a core update that would cross branches keep a site out of a batch, with the reason shown.
- **Human approval.** One passkey touch (fingerprint / PIN / Windows Hello) approves a batch. The assertion signs a manifest of the SHA-256 of every signed payload.
- **Allowlisted jobs.** `backup_db`, `block_upgrade`, `core_update_minor`, `plugin_update`, `verify`, and `set_php` through a hosting adapter. The plugin executes each job id at most once.
- **Stop on failure.** A failed step stops the batch; pending steps are cancelled. Cancelling from the UI stops every pending or released step; a job already running on a site cannot be recalled, but its late result does not change the cancelled batch.
- **Verification and rollback where it exists.** Core checksums, admins and PHP files in uploads after an update; PHP changes roll back automatically if the site stops answering `200`. Core/plugin rollback is **not** implemented.
- **Traceability.** Append-only audit table (who proposed/approved/cancelled/finished), JSON-line logs with batch ids, and Prometheus metrics at `/metrics` (counts only, no names or URLs).
- **Hosting credentials encrypted at rest.** cPanel tokens are stored with AES-256-GCM and a key derived from `PANEL_SECRET_KEY`; legacy plaintext rows are migrated on startup.
- **One ClickUp comment per finished batch**, never per step.

## Screenshots

| Inventory | Batches |
| --- | --- |
| ![Inventario](docs/screenshots/02-sites.png) | ![Tandas](docs/screenshots/03-batches.png) |

| Login | Audit |
| --- | --- |
| ![Login](docs/screenshots/01-login.png) | ![Auditoría](docs/screenshots/04-audit.png) |

## Architecture

```mermaid
flowchart LR
  site[WordPress + site-ops-monitor] -->|HMAC heartbeat| panel[Panel: Node + SQLite]
  panel -->|jobs on heartbeat| site
  panel -->|cPanel UAPI| host[Hosting adapter]
  dev[Developer] -->|passkey approval| panel
  panel -->|one comment| clickup[ClickUp]
  site -->|signed result| panel
```

The panel never opens a port on the client host: the site calls out. The plugin is not a shell: it maps a signed job type to one PHP function. What does not live in WordPress (PHP version, vhost) is handled by a hosting adapter, not the plugin.

Happy path and failure path:

```mermaid
sequenceDiagram
  participant D as Developer
  participant P as Panel
  participant S as Site
  D->>P: propose batch
  P->>P: plan steps, apply exclusions
  D->>P: approve (passkey assertion)
  P->>P: verify assertion, status = running
  P->>S: kick (no data)
  S->>P: heartbeat (HMAC)
  P-->>S: signed jobs
  S->>S: run allowlisted job
  S->>P: signed result
  P->>P: advance, stop on failure
  P->>D: UI status + one ClickUp comment
```

```mermaid
sequenceDiagram
  participant P as Panel
  participant S as Site
  S->>P: result ok=false
  P->>P: batch = failed, cancel pending/released
  P->>P: audit + log + ClickUp comment
  Note over P,S: a released step with no pickup fails after 90 min
```

Batch and step transitions:

| Object | Valid transitions |
| --- | --- |
| Batch | `proposed → running → done` / `failed`; `proposed` or `running → cancelled` |
| Site step | `pending → released → running → ok` / `failed`; `pending`/`released → cancelled`; `running → failed` on timeout |
| Panel step | `pending → running → ok` / `failed`; `pending → cancelled` |

The agent can monitor and propose; it cannot approve, execute, or add a job type. Approval is a passkey touch by a person, and the plugin re-verifies the signed manifest before running.

See [`docs/demo.md`](docs/demo.md) for a scripted end-to-end demo and [`docs/adr/`](docs/adr/) for the decisions behind this design.

## Security model

| Boundary | Control |
| --- | --- |
| Site → panel | Per-site secret, HMAC-SHA256 over `<timestamp>.<body>`, ±5 min skew, constant-time compare. |
| Panel access | Single admin password, signed `HttpOnly; SameSite=Strict` session cookie, `Origin` check on POST (opaque origins rejected), login rate limit, `nosniff`/`DENY`/`same-origin` headers. |
| Batch approval | WebAuthn ES256 assertion over `sha256(manifest)`; manifest lists the SHA-256 of each signed payload; user verification required; one passkey touch per batch; 24 h payload expiry. |
| Job execution | Closed allowlist; payload bound to site id, home URL, type, params and expiry; plugin records the id before running it, so a replay fails. |
| Clones | Same id/secret from another URL gets `409`; never receives jobs. |
| Exclusions | Flags and missing channels remove a site before the batch is created. |
| Hosting credentials | cPanel token encrypted at rest with AES-256-GCM; the key comes from `PANEL_SECRET_KEY` and never leaves the panel. |

The panel **cannot** execute shell commands, arbitrary WP-CLI, or new job types invented by an agent. It can only enqueue the jobs compiled into the plugin.

## Requirements

- Node.js **>= 22.5** on the host for the lab scripts. The panel itself uses `node:sqlite`: run it on Node 24, or add `--experimental-sqlite` on Node 22.
- Docker Engine / Docker Desktop with **Compose v2**.
- Network access on the first run (images, WordPress download, `wp-cli.phar`).
- ~2 GB of disk. Ports `8080` and `9000` are published on `127.0.0.1` only.
- First run takes roughly 3–6 minutes; later runs are faster.

## Quick start

```sh
git clone https://github.com/octavioaguerodev-cpu/site-ops-monitor.git
cd site-ops-monitor
npm run test:unit   # crypto unit tests, no Docker
npm run lab:test    # reset the lab, install the sites, run all assertions
```

Or step by step:

```sh
npm run lab:up      # containers, three WordPress sites connected, plus a fourth site without the plugin
npm run lab:check   # run the end-to-end assertions against the running lab
npm run lab:down    # stop the lab (keeps volumes)
npm run lab:reset   # remove lab volumes and rebuild
```

- Panel: <http://localhost:8080> — password **`lab`** (set in `lab/docker-compose.yml`), metrics at `/metrics`.
- Fakes (cPanel + ClickUp): <http://localhost:9000>.
- `lab:test` runs `lab:reset` and then `lab:check`; the check expects a freshly created lab.
- The lab sets `PANEL_SECRET_KEY=lab-secret-key`; outside the lab, set your own long random value.
- Reset removes only the compose volumes; it does not touch host data.

The panel reads its configuration from environment variables. Copy [`.env.example`](.env.example) to `.env` when running it outside Docker, set at least `PANEL_PASSWORD`, and start it with `node --env-file=.env panel/server.mjs` (Node 22 also needs `--experimental-sqlite`).

If you publish a ZIP, build it from git so ignored files never travel:

```sh
git archive --format=zip -o site-ops-monitor.zip HEAD
```

## What the lab contains

| Service | Purpose |
| --- | --- |
| `wp-a` | WordPress 6.9.4, PHP 8.3, old Akismet 5.6: has a same-branch core update and a plugin update. |
| `wp-b` | WordPress 6.8.3, PHP 8.1, `DISALLOW_FILE_MODS` + `AUTOMATIC_UPDATER_DISABLED`, cPanel channel against the fake. |
| `wp-c` | Staging clone of `wp-a`: same site id/secret, different URL. |
| `wp-d` | Registered site with no plugin: stays `desconocido`. |
| `panel` | Node 24, SQLite volume, healthcheck on `/health`. |
| `fakes` | cPanel `LangPHP` double and ClickUp comment double. |

## Demo scenarios

1. **Normal inventory** — `wp-a` and `wp-b` report; `wp-c` is recorded as a clone; `wp-d` stays `desconocido`.
2. **Clone detected** — `wp-c` reports and is recorded as a clone, without touching `wp-a`.
3. **Excluded site** — `wp-b` is left out of a core batch with `DISALLOW_FILE_MODS activo`.
4. **Approved update** — a core minor batch is proposed, approved with a passkey, executed and verified.
5. **Unauthorized request** — bad signature, stale timestamp, foreign passkey, replay and wrong target URL are rejected.
6. **PHP failure** — `ea-php99` breaks the fake site, the panel rolls back to `ea-php81` and checks recovery.

## Test suite

`npm run lab:check` asserts the following (a failure throws and exits non-zero):

| Area | Case | Expected |
| --- | --- | --- |
| Panel auth | `GET /api/sites` without session | `401` |
| Panel auth | `GET /` without session | `303` to `/login` |
| Observability | `GET /metrics` without session | `200`, counts only |
| Secrets | cPanel token in SQLite | `enc:v1:` prefix, no plaintext |
| Identity | Invalid HMAC | `401` |
| Freshness | Timestamp outside the 5-minute window | `401` |
| Origin | Cross-site or opaque (`Origin: null`) form POST | `403` |
| Clones | Clone reports its URL | `409`, registered, real site unchanged |
| Eligibility | `DISALLOW_FILE_MODS` active | Site excluded with reason |
| Approval | Foreign passkey / no user verification | `403`, batch stays `proposed` |
| Jobs | Replay of an executed job | Rejected |
| Jobs | Payload altered after approval | Rejected |
| Target | Job aimed at the clone URL | Rejected |
| Cancellation | Batch cancelled from the UI | Batch and pending steps `cancelled` |
| Core/plugin | Approved update | Version matches the target and verification passes |
| PHP | Broken PHP change | Rolled back to the previous version, site answers `200` |

The suite prints a per-section log and a final `OK — N secciones en Xs`. It does not exercise the 90-minute released-step timeout, a real cPanel account, or the real ClickUp API; those are covered by code and fakes only.

## API

| Method | Path | Auth |
| --- | --- | --- |
| `POST` | `/api/heartbeat` | Site HMAC |
| `POST` | `/api/jobs/result` | Site HMAC |
| `GET` | `/api/sites` | Panel session |
| `GET` | `/api/batches`, `/api/batches/:id` | Panel session |
| `POST` | `/api/batches/:id/approve` | Panel session + passkey assertion |
| `GET` | `/health`, `/metrics` | Public |
| `GET` | `/` , `/batches` , `/approvers` , `/audit` | Panel session |
| `POST` | `/login`, `/logout` | Public (login rate-limited) |

## Project layout

```
panel/     Node HTTP panel, SQLite store, job/batch engine, views, auth
plugin/    WordPress plugin: heartbeat + closed job list
lab/       Docker Compose lab, setup/check scripts, cPanel/ClickUp fakes
docs/      ADRs and demo script
```

## Limitations & threat model

- **Lab only.** No multi-tenant isolation, no SSO, no proven production hardening.
- **Single admin password.** The panel session is a signed cookie, not a user store. Put it behind Cloudflare Access or a VPN before exposing it.
- **Key management.** cPanel tokens are encrypted at rest, but the key lives in the panel environment. Rotating `PANEL_SECRET_KEY` makes old tokens unreadable; re-enter them or move the key to a secrets manager before production.
- **In-memory rate limits.** Correct for one process; a multi-instance deployment needs a shared store.
- **No core/plugin rollback.** The batch stops and the database backup remains; restoring is manual.
- **Panel compromise.** A compromised panel could show one batch and ask the passkey to sign another. The plugin verifies the signed manifest, but the human trusts the UI.
- **Not exercised end to end:** released-step timeout, real cPanel UAPI, real ClickUp API, browser passkey flow (the lab uses a key file with the same assertion format).
- **Verification is a snapshot.** Checksums/admins/uploads are checked at that moment, not continuously.

## Roadmap

The full portfolio roadmap lives in [`site-ops-monitor-portfolio-roadmap.md`](site-ops-monitor-portfolio-roadmap.md). The next meaningful items are: real cPanel validation, deployment canary groups, tracing, and a recorded demo video.

## License

MIT. See [LICENSE](LICENSE).
