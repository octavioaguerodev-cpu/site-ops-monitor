# Demo script (5–7 minutes)

> The Cloudflare link is a public simulation with **no real data or execution**. Its `lab` password is shown on purpose and is not a security boundary; the Worker adds CSP, `noindex` and per-isolate rate limits. Do not reuse that password for the local panel outside the lab.

You can run the demo in two ways:

1. **Instant 24/7 Cloud Demo (no Docker required):** open <https://site-ops-monitor.octavioaguero-dev.workers.dev> and log in with password **`lab`**. It runs `panel/adapters.mjs` and `panel/views.mjs` on Cloudflare Workers, with a 1-click ES256 lab passkey button and a **Reiniciar demo** button. The WordPress and Linux agents are **simulated** at the edge: this demonstrates the control plane, not real execution.
2. **Full Docker Compose Execution Lab:** runs real WordPress containers, MariaDB, the PHP plugin, a Linux host container running `agent/linux-agent.mjs`, and cPanel/ClickUp doubles. This is the proof that the allowlisted jobs execute, verify and roll back.

For a clean local Docker lab with `wp-a` still on 6.9.4 and `linux-a` with 2 pending security patches:

```sh
npm run lab:reset
```

`npm run lab:test` is the full verification command: it resets, runs all 13 end-to-end assertions, and leaves `wp-a` and `linux-a` updated and the demo batches in the audit log. If you ran it before a live walkthrough, reset again:

```sh
npm run lab:test    # verify all 13 E2E sections, leaves the lab updated
npm run lab:reset   # clean slate for the live walkthrough
```

The local panel is at <http://localhost:8080>; the password is `lab`.

## 1. Multi-adapter inventory (1 min)

Open `/` and log in.

- `wp-a` (`wp` adapter), `wp-b` (`wp,cpanel` adapters) and `linux-a` (`linux` adapter) report; `wp-d` stays **desconocido**.
- `wp-a` shows WordPress 6.9.4, PHP 8.3 (`apache2handler`), a same-branch core update, an Akismet update, and `wp-c` detected as a clone (`Clon con la misma clave: http://wp-c/`).
- `wp-b` shows `DISALLOW_FILE_MODS`, auto-update off, and PHP 8.1.
- `linux-a` shows Alpine Linux, Node 24, 2 pending security updates (`openssl`, `curl`), and 3 temporary files in `/tmp`.

## 2. Proposed WordPress batch and rule exclusions (1 min)

Open `/batches` → **Nueva tanda** → *Actualizar WordPress (misma rama)* → **Todos** → **Armar tanda**.

- The batch is **Pendiente de aprobación**.
- `wp-b` is excluded with `DISALLOW_FILE_MODS activo`; `linux-a` with `sin canal wp`; `wp-d` with `desconocido: sin heartbeat reciente`.
- The step list for `wp-a` is: backup, block upgrade, external 403 probe, core update, verify, HTTP check.

## 3. Approval with WebAuthn passkey (1 min)

Click **Aprobar con passkey** (or **Simular passkey del lab (ES256)** in the Cloudflare demo).

- The batch moves to **En curso**, then **Terminada**.
- The external probe went from `404` to **403**, the core version matches `6.9.12`, and `verify` is clean.
- One ClickUp comment is visible at <http://localhost:9000/_clickup>.

## 4. Linux host security patching (1 min)

`/batches` → *Parches de seguridad (Linux)* → `Lab Linux A` → **Armar tanda** → approve.

- `linux-a` verifies the passkey assertion on the edge, cleans `/tmp` (3 files removed), updates `openssl` and `curl`, verifies active services (`nginx`, `sshd`), and the panel confirms `/health` returns `200`.

## 5. Multi-adapter Canary rollout with pause and expansion (1 min)

`/batches` → *Auditoría de integridad (WP + Linux)* → **Canary con pausa** → **Todos** → **Armar tanda** → approve.

- Both `http://wp-a` (WordPress) and `http://linux-a:8090` (Linux) are included in the same batch; `wp-b` and `wp-d` are excluded by rule.
- After approval, only `wp-a` (the canary) runs and finishes `OK`.
- The batch pauses at **Canary OK · en pausa** while `linux-a`'s steps stay `En espera`.
- Click **Expandir al resto**: the panel releases wave 2 to `linux-a` and the batch completes as **Terminada**.

## 6. PHP rollback via cPanel adapter (1 min)

`/batches` → *Cambiar PHP (cPanel)* → `ea-php99` → `wp-b` → approve.

- Step 1 returns `rolled_back: true` and `from: ea-php81`.
- The batch is **Cortada**; the pending HTTP check is **Cancelado**.
- Repeat with `ea-php83`: the change succeeds.

## 7. Audit, metrics and encrypted credentials at rest (30 s)

- Open `/audit`: proposal, approval, canary expansion, cancellation and finish events, with actor and batch id. No payloads or secrets.
- Open `/metrics`: `siteops_sites{state="reportando"}`, `siteops_assets_by_adapter{adapter="wordpress"|"linux"}`, `siteops_batches`/`siteops_steps` by status, audit count and uptime.
- The cPanel token is stored encrypted (`enc:v1:`) in SQLite with AES-256-GCM.

## Cleanup

```sh
npm run lab:down     # keep volumes
npm run lab:reset    # remove only lab volumes and rebuild
```
