# Site Ops Monitor

A multi-adapter operations control plane for heterogeneous infrastructure (WordPress sites, cPanel accounts, and Linux hosts/containers). Each asset reports its **real** state from the inside; the panel plans a batch of maintenance operations using an explicit capability contract; a developer approves the exact batch with a WebAuthn passkey; each edge agent pulls the approved job on its next heartbeat, re-verifies the passkey signature, and executes a **closed allowlist** of operations. No shell, no arbitrary code, no agent holding production credentials.

- **Live interactive demo (24/7 on Cloudflare Workers):** <https://site-ops-monitor.octavioaguero-dev.workers.dev> — password **`lab`** (reuses `panel/adapters.mjs` and `panel/views.mjs` at the edge; includes a 1-click ES256 lab passkey simulator and demo reset).
- **Full execution lab (Docker Compose):** runs real WordPress containers, MariaDB, the PHP plugin, a Linux host agent container, and cPanel/ClickUp doubles (`npm run lab:test`).

> **Demo / lab only.** This is not production software. Do not expose a real panel to the internet or point it at production assets without the hardening described in [Limitations & threat model](#limitations--threat-model).

## Two ways to try it

- **Live edge demo (Cloudflare Workers):** the public link runs the control plane at the edge with **simulated** WordPress and Linux agents. It is an interactive product demo: no install, no real changes, state resets on demand.
- **Full Docker lab:** runs real WordPress, MariaDB, the PHP plugin, a Linux host agent and cPanel/ClickUp doubles. `npm run lab:test` proves the actual operations, WebAuthn verification, idempotency and rollback.

The link is for clicking through the flow; the Docker lab is the proof that the operations execute.

## The problem

Patching a fleet of WordPress sites and Linux nodes by hand breaks down in predictable ways: outside scans report the wrong versions, the inventory lives in a task tracker without domains, access is scattered across cPanel sessions and SSH keys, several assets have updates or modifications locked on purpose, and staging clones share production's credentials. Giving an autonomous agent root SSH or arbitrary WP-CLI turns a panel compromise into fleet-wide remote code execution.

This project separates the **control plane** (inventory, rule exclusions, human passkey approval, canary rollout gates, audit log) from the **execution plane** (small outbound-only adapters in PHP and Node that verify the human's WebAuthn assertion on the edge and only execute compiled, allowlisted jobs).

## What it does

- **Multi-adapter inventory from the inside.**
  - **WordPress adapter (`wp`):** core/plugin/theme versions, PHP version and SAPI, filesystem method, auto-update flags, admins, and whether `/wp-content/upgrade/` is blocked.
  - **Linux host adapter (`linux`):** distro, kernel, architecture, Node runtime, pending security package updates, active services, `/tmp` hygiene, and maintenance/read-only locks.
  - **cPanel hosting adapter (`cpanel`):** per-vhost PHP version changes with external HTTP verification and automatic rollback.
- **Health states that do not lie.** `reportando` (fresh heartbeat), `atrasado` (reported before, missed the window), `desconocido` (never reported). An asset that cannot be read is never shown as healthy.
- **Clone detection.** A staging copy with the same asset id and secret gets `409`, is recorded as a clone, and never overwrites the real asset or receives jobs.
- **Rule-based exclusions.** `DISALLOW_FILE_MODS`, disabled auto-updates, non-`direct` filesystem, `MAINTENANCE_LOCK`, read-only root, missing channel/capability, or a core update that would cross branches keep an asset out of a batch, with the exact reason shown.
- **Human approval.** One passkey touch (fingerprint / PIN / Windows Hello) approves a batch. The assertion signs a manifest of the SHA-256 of every signed payload. Both the PHP plugin and the Linux Node agent verify the ES256 signature and `UV=1` bit on the edge.
- **Allowlisted jobs.**
  - WordPress (`plugin/site-ops-monitor`): `backup_db`, `block_upgrade`, `core_update_minor`, `plugin_update`, `verify`.
  - cPanel (`panel/jobs.mjs`): `set_php` + `http_check`.
  - Linux (`agent/linux-agent.mjs`): `linux_clean_tmp`, `linux_security_patch`, `linux_service_reload`, `linux_verify`.
  - Cross-adapter (`health-audit`): runs `verify` + `http_check` on WordPress assets and `linux_verify` + `agent_health_check` on Linux nodes in a single passkey-approved batch.
- **Canary rollout with pause and auto-abort.** A batch in `canary` mode runs only on the first eligible asset, verifies health, and pauses (`Canary OK · en pausa`) until the operator clicks **Expandir al resto**. If the canary fails, the rest of the fleet is cancelled automatically.
- **Verification and rollback where it exists.** Core checksums, admins, uploads, Linux services and HTTP checks after every operation; PHP changes roll back automatically if the site stops answering `200`. Core/plugin rollback is **not** implemented.
- **Traceability.** Append-only audit table (propose, approve, canary expand, cancel, finish), JSON-line logs with batch ids, and Prometheus metrics at `/metrics` (counts by state and adapter, no names or URLs).
- **Dark UI by default with a light-theme toggle.** System fonts, no external font requests; the choice is stored in `localStorage`.
- **Hosting credentials encrypted at rest.** cPanel tokens are stored with AES-256-GCM and a key derived from `PANEL_SECRET_KEY`; legacy plaintext rows are migrated on startup.
- **One ClickUp comment per finished batch**, never per step.

## Screenshots

| Inventory (WordPress + Linux) | Batches & Canary Rollout |
| --- | --- |
| ![Inventario](docs/screenshots/02-sites.png) | ![Tandas](docs/screenshots/03-batches.png) |

| Login | Audit |
| --- | --- |
| ![Login](docs/screenshots/01-login.png) | ![Auditoría](docs/screenshots/04-audit.png) |

## Architecture

```mermaid
flowchart LR
  wp[WordPress + site-ops-monitor PHP] -->|HMAC heartbeat| panel[Control Plane: Node + SQLite]
  linux[Linux Node + linux-agent.mjs] -->|HMAC heartbeat| panel
  panel -->|signed jobs on heartbeat| wp
  panel -->|signed jobs on heartbeat| linux
  panel -->|cPanel UAPI + rollback| host[cPanel adapter]
  dev[Operator] -->|WebAuthn passkey approval| panel
  panel -->|one comment| clickup[ClickUp]
  wp -->|signed result| panel
  linux -->|signed result| panel
```

The panel never opens an inbound command shell on client hosts: assets call out. Neither the WordPress plugin nor the Linux agent is a shell: each maps a signed job type to a closed function and records the job id before running.

Happy path (with optional canary pause) and failure path:

```mermaid
sequenceDiagram
  participant D as Operator
  participant P as Panel
  participant A1 as Asset 1 (Canary)
  participant A2 as Asset 2 (Fleet)
  D->>P: propose batch (auto or canary)
  P->>P: plan steps via adapters.mjs, apply exclusions
  D->>P: approve once (WebAuthn passkey assertion)
  P->>P: verify assertion, status = running
  P->>A1: kick (no data)
  A1->>P: heartbeat (HMAC)
  P-->>A1: signed jobs
  A1->>A1: verify passkey manifest + run allowlisted job
  A1->>P: signed result (ok)
  opt rollout = canary
    P->>D: pause at canary gate (Canary OK)
    D->>P: expand canary
  end
  P->>A2: kick + release wave 2
```

```mermaid
sequenceDiagram
  participant P as Panel
  participant A as Asset
  A->>P: result ok=false
  P->>P: batch = failed, cancel all pending/released steps
  P->>P: audit + log + ClickUp comment
  Note over P,A: a released step with no pickup fails after 90 min
```

Batch and step transitions:

| Object | Valid transitions |
| --- | --- |
| Batch | `proposed → running → (canary_paused → running) → done` / `failed`; `proposed` or `running → cancelled` |
| Asset step | `pending → released → running → ok` / `failed`; `pending`/`released → cancelled`; `running → failed` on timeout |
| Panel step | `pending → running → ok` / `failed`; `pending → cancelled` |

See [`docs/demo.md`](docs/demo.md) for a scripted end-to-end demo and [`docs/adr/`](docs/adr/) for the architecture decision records (0001–0006).

## Security model

| Boundary | Control |
| --- | --- |
| Asset → panel | Per-asset secret, HMAC-SHA256 over `<timestamp>.<body>`, ±5 min skew, constant-time compare. |
| Panel access | Single admin password, signed `HttpOnly; SameSite=Strict` session cookie, `Origin` check on POST (opaque origins rejected), login/batch rate limits, `CSP`, `nosniff`, `DENY`, `same-origin` headers. |
| Batch approval | WebAuthn ES256 assertion over `sha256(manifest)`; manifest lists the SHA-256 of each signed payload; user verification (`UV=1`) required; one passkey touch per batch; 24 h payload expiry. |
| Job execution | Closed allowlist per adapter; payload bound to asset id, home URL, type, params and expiry; strict regex validation on plugin paths, PHP versions and service names; agent records the id before running it, so a replay fails. |
| Clones | Same id/secret from another URL gets `409`; never overwrites the real asset or receives jobs. |
| Exclusions | Flags (`DISALLOW_FILE_MODS`, `MAINTENANCE_LOCK`, etc.) and missing channels remove an asset before the batch is created. |
| Hosting credentials | cPanel token encrypted at rest with AES-256-GCM; the key comes from `PANEL_SECRET_KEY` and never leaves the panel. |

### Public edge demo

The Cloudflare Workers link is a public, simulated demo: it contains no real assets, credentials, customer data or job execution. The `lab` password is printed on the page on purpose; it is a demo affordance, **not a security boundary**. The Worker applies same-origin checks, CSP, `noindex`, per-isolate rate limits and state caps. If you need a private demo, put Cloudflare Access in front or use the Docker lab behind a VPN.

## Requirements

- Node.js **>= 22.5** on the host for the lab scripts. The panel itself uses `node:sqlite`: run it on Node 24, or add `--experimental-sqlite` on Node 22.
- Docker Engine / Docker Desktop with **Compose v2**.
- Network access on the first run (images, WordPress download, `wp-cli.phar`).
- ~2 GB of disk. Ports `8080` and `9000` are published on `127.0.0.1` only.

## Quick start

```sh
git clone https://github.com/octavioaguerodev-cpu/site-ops-monitor.git
cd site-ops-monitor
npm run test:unit   # 9 unit tests (crypto, auth, rate limit, adapters, linux agent), no Docker
npm run lab:test    # reset the Docker lab, install assets, run all 13 E2E sections
```

Or step by step:

```sh
npm run lab:up      # containers: three WordPress sites, one Linux host agent, one unknown site
npm run lab:check   # run the 13 end-to-end assertions against the running lab
npm run lab:down    # stop the lab (keeps volumes)
npm run lab:reset   # remove lab volumes and rebuild
```

- Local Panel: <http://localhost:8080> — password **`lab`** (set in `lab/docker-compose.yml`), metrics at `/metrics`.
- Live Cloud Demo: <https://site-ops-monitor.octavioaguero-dev.workers.dev> — password **`lab`**.
- Fakes (cPanel + ClickUp): <http://localhost:9000>.
- `lab:test` runs `lab:reset` and then `lab:check`; the check expects a freshly created lab.
- The lab sets `PANEL_SECRET_KEY=lab-secret-key`; outside the lab, set your own long random value.

## What the lab contains

| Service | Adapter | Purpose |
| --- | --- | --- |
| `wp-a` | `wp` | WordPress 6.9.4, PHP 8.3, old Akismet 5.6: has a same-branch core update and a plugin update. |
| `wp-b` | `wp,cpanel` | WordPress 6.8.3, PHP 8.1, `DISALLOW_FILE_MODS` + `AUTOMATIC_UPDATER_DISABLED`, cPanel channel against the fake. |
| `wp-c` | `wp` | Staging clone of `wp-a`: same site id/secret, different URL (`409`). |
| `linux-a` | `linux` | Alpine Linux node running `agent/linux-agent.mjs`: 2 pending security patches (`openssl`, `curl`), 3 `/tmp` files, `nginx`/`sshd` services. |
| `wp-d` | `—` | Registered asset with no agent: stays `desconocido`. |
| `panel` | control plane | Node 24, SQLite volume, healthcheck on `/health`, Prometheus metrics on `/metrics`. |
| `fakes` | doubles | cPanel `LangPHP` double and ClickUp comment double. |

## Test suite

`npm run test:unit` runs 9 fast unit tests (AES-256-GCM encryption, session auth, fixed-window rate limiter, adapter planning & input validation, Linux agent WebAuthn ES256 verification and replay protection).

`npm run lab:check` asserts 13 end-to-end sections against the Docker Compose lab:

| Area | Case | Expected |
| --- | --- | --- |
| Panel auth & CSP | `GET /api/sites` and `GET /` without session | `401` / `303` to `/login`, CSP header set |
| Multi-adapter inventory | `wp-a`, `wp-b`, `linux-a` report; `wp-d` silent | 3 `reportando` (`wordpress` + `linux`), 1 `desconocido` |
| Observability | `GET /metrics` without session | `200`, counts by state and adapter |
| Secrets | cPanel token in SQLite | `enc:v1:` prefix, no plaintext |
| Identity & freshness | Invalid HMAC or stale timestamp | `401` |
| Origin | Cross-site or opaque (`Origin: null`) form POST | `403` |
| Clones | `wp-c` reports its URL with `wp-a`'s key | `409`, registered as clone, real site unchanged |
| Eligibility | `DISALLOW_FILE_MODS`, `MAINTENANCE_LOCK`, missing channel | Excluded with deterministic reason |
| Approval | Foreign passkey / no user verification (`UV=0`) | `403`, batch stays `proposed` |
| WordPress edge checks | Replay, altered payload, or job aimed at `wp-c` | Rejected by the PHP plugin |
| Core & plugin updates | Approved `core-minor` and `plugin:akismet` on `wp-a` | Updated, `/upgrade/` returns `403`, checksums clean |
| PHP rollback | `php:ea-php99` breaks `wp-b` healthcheck | Rolled back to `ea-php81`, site answers `200` |
| Linux host patching | Approved `linux-patch` on `linux-a` + replay/tamper checks | `/tmp` cleaned, `openssl` & `curl` patched, replay rejected |
| Canary rollout | Cross-adapter `health-audit` (`wp-a` + `linux-a`) in `canary` mode | Runs `wp-a`, pauses at `canary_paused`, expands to `linux-a`, finishes `done` |

## API

| Method | Path | Auth |
| --- | --- | --- |
| `POST` | `/api/heartbeat` | Asset HMAC |
| `POST` | `/api/jobs/result` | Asset HMAC |
| `GET` | `/api/sites` | Panel session |
| `GET` | `/api/batches`, `/api/batches/:id` | Panel session |
| `POST` | `/api/batches/:id/approve` | Panel session + passkey assertion |
| `POST` | `/api/batches/:id/expand` | Panel session (releases wave 2 of a paused canary batch) |
| `GET` | `/health`, `/metrics` | Public |
| `GET` | `/` , `/batches` , `/approvers` , `/audit` | Panel session |
| `POST` | `/login`, `/logout` | Public (login rate-limited) |

## Project layout

```
panel/     Control plane: HTTP server, SQLite store, adapter contract, batch/canary engine, views, auth, crypto
plugin/    WordPress adapter (PHP plugin): outbound heartbeat + WebAuthn verification + closed job list
agent/     Linux host adapter (Node agent): outbound heartbeat + WebAuthn verification + closed job list
cloud/     Cloudflare Workers live demo adapter (reuses panel/adapters.mjs and panel/views.mjs)
lab/       Docker Compose lab, setup/check scripts, cPanel/ClickUp fakes
docs/      ADRs (0001–0006), screenshots and demo script
```

## Limitations & threat model

- **Lab only.** No multi-tenant isolation, no SSO, no proven production hardening.
- **Single admin password.** The panel session is a signed cookie, not a user store. Put it behind Cloudflare Access or a VPN before exposing it.
- **Key management.** cPanel tokens are encrypted at rest, but the key lives in the panel environment. Rotating `PANEL_SECRET_KEY` makes old tokens unreadable; re-enter them or move the key to a secrets manager before production.
- **In-memory rate limits.** Correct for one process; a multi-instance deployment needs a shared store.
- **No core/plugin rollback.** The batch stops and the database backup remains; restoring is manual.
- **Panel compromise.** A compromised panel could show one batch and ask the passkey to sign another. The edge agents verify the signed manifest, but the human trusts the UI.

## License

MIT. See [LICENSE](LICENSE).
