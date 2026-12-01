# Changelog

## 0.5.2 — 2026-12-01

Footer copy cleanup.

### Changed

- Replaced the footer text with “Site Ops Monitor · control de operaciones”; removed the “parcheo con aprobación humana” phrase.
- Refreshed screenshots and redeployed the Cloudflare demo.

## 0.5.1 — 2026-12-01

UI feedback fixes.

### Changed

- Replaced the text theme button with an accessible slider switch (`role="switch"`, `aria-checked`, dynamic label) that keeps the dark/light preference in `localStorage`.
- Fixed the "Adaptadores / Canales", "Qué hacer", "Estrategia de despliegue" and "En qué sitios / nodos" groups: label and checkbox rows now use an explicit 8px flex gap instead of touching.
- Refreshed screenshots and redeployed the Cloudflare demo.

## 0.5.0 — 2026-12-01

Protocol namespace cleanup.

### Changed

- Renamed all protocol identifiers to the project's own names: `SITE_OPS_MONITOR_*` / `SITE_OPS_AGENT_*` environment variables, `X-SiteOps-*` HMAC headers, `siteops_session` cookie, `siteops_*` Prometheus metrics, `site_ops_monitor_*` PHP functions/hooks/options, `site-ops-monitor/v1` REST namespace and `siteops-*` backup/probe paths.
- The panel now only emits project-owned identifiers; no legacy prefix remains in code, config, UI snippets or docs.
- **Breaking:** existing plugin/agent configuration, panel sessions and encrypted cPanel tokens from previous versions are not compatible. Re-enter the new constants and secrets, or run `npm run lab:reset` in the lab.
- Plugin version bumped to 0.5.0.

## 0.4.2 — 2026-12-01

Dark-first UI with an explicit light-theme toggle.

### Changed

- Dark theme is the default: charcoal surfaces, warm gray text and an amber accent, deliberately avoiding the previous navy/blue palette and serif display type.
- Added a header button to switch between dark and light themes; the choice is stored in `localStorage`.
- The light theme keeps the same neutral/amber system with no external font requests.
- Refreshed screenshots and redeployed the Cloudflare demo.

## 0.4.1 — 2026-12-01

UI refresh and public-demo hardening.

### Changed

- Replaced the inherited navy/blue palette, serif display type and external Google Fonts with a neutral light UI (system font stack, teal accent, flat cards) across the local panel and the Cloudflare edge demo.
- Removed external font requests; the CSP now only allows `self` for styles and fonts.
- Added `noindex`/`robots.txt` and per-isolate rate limits/state caps to the public Cloudflare demo.
- Documented that the public demo password `lab` is a demo affordance, not a security boundary.

## 0.4.0 — 2026-12-01

Multi-adapter control plane evolution, canary deployment gates, and live Cloudflare Workers demo.

### Added

- **Adapter & capability contract (`panel/adapters.mjs`):** decouples the control plane from WordPress-specific flags and centralizes planning, rule exclusions, capability resolution and warnings across `wp`, `cpanel` and `linux` adapters (ADR 0006).
- **Linux host agent (`agent/linux-agent.mjs`):** zero-dependency Node.js outbound agent for Linux nodes/containers. Uses the exact same HMAC-SHA256 heartbeat and edge WebAuthn ES256 passkey manifest verification as the WordPress plugin, with an allowlist of jobs (`linux_clean_tmp`, `linux_security_patch`, `linux_service_reload`, `linux_verify`) and at-most-once execution ledger.
- **Cross-adapter batches (`health-audit`):** runs integrity and health verification across WordPress sites and Linux hosts in a single passkey-approved batch.
- **Canary rollout with pause and expansion (`rollout: 'canary'`):** runs only the first eligible asset, pauses at `canary_paused` (`Canary OK · en pausa`) for operator review, and releases the remaining fleet on `POST /batches/:id/expand` (or aborts automatically if the canary fails).
- **Live 24/7 Cloud Demo (`cloud/worker.mjs`, `cloud/deploy.mjs`):** Cloudflare Workers deployment (<https://site-ops-monitor.octavioaguero-dev.workers.dev>) that directly reuses `panel/adapters.mjs` and `panel/views.mjs`.
- **Security hardening:** `Content-Security-Policy` header (`default-src 'self'`, `frame-ancestors 'none'`, `form-action 'self'`), strict input validation on plugin paths, PHP versions, service names and asset/cPanel URLs, and per-entry expiry in the fixed-window rate limiter (`panel/limit.mjs`).
- **Expanded test suites:** 9 unit tests (`npm run test:unit`) and 13 end-to-end Docker lab sections (`npm run lab:test`).

## 0.3.0 — 2026-12-01

Portfolio hardening pass. The behavior of the jobs is unchanged.

### Added

- Panel authentication: single password, signed `HttpOnly; SameSite=Strict` session cookie, login page, logout.
- Login rate limit (10 attempts / 5 min per IP) and batch-creation limit (30 / min per IP).
- Security headers (`nosniff`, `frame-ancestors` via `X-Frame-Options`, `same-origin` referrer policy, `no-store`).
- `/health` endpoint and a Docker healthcheck for the panel.
- Append-only audit table and `/audit` page (proposal, approval, cancellation, finish).
- Structured JSON logs with request and batch ids.
- Site states `reportando` / `atrasado` / `desconocido`.
- 90-minute timeout for `released` steps the site never picks up.
- Conditional batch approval update, closing an approval race.
- Tests: panel auth required, stale HMAC timestamp, deep cancellation.
- Hosting credentials encrypted at rest (AES-256-GCM, key from `PANEL_SECRET_KEY`); legacy plaintext rows migrate on startup.
- Prometheus metrics at `/metrics` (counts only, no names, URLs or secrets).
- Cryptography unit tests (`npm run test:unit`) and a GitHub Actions workflow.
- README (EN/ES), ADRs, demo script, changelog, license, `.env.example`.

### Fixed

- `plugin_update` self-update guard compared the wrong main file.
- Invalid `Origin` headers no longer produce a `500`; opaque (`Origin: null`) form posts are rejected.
- Referrer policy is `same-origin` instead of `no-referrer`: Chromium turns the `Origin` header of a form POST into `null` under `no-referrer`, which would force the panel to accept opaque origins.
- Sanitized the working tree: private lab keys, `lab/.env` and logs are removed; `.gitignore` covers secrets, keys, backups and artifacts.

## 0.2.0 — 2026-11

Initial MVP: outbound heartbeat, clone detection, allowlisted jobs, batch proposal, WebAuthn approval, cPanel PHP adapter with rollback, Docker lab and end-to-end check.
