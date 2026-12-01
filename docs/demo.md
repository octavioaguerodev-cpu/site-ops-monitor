# Demo script (5–7 minutes)

For a clean lab with `wp-a` still on 6.9.4:

```sh
npm run lab:reset
```

`npm run lab:test` is the verification command: it resets, runs the assertions, and leaves `wp-a` updated and the demo batches in the audit log. If you ran it before the demo, reset again:

```sh
npm run lab:test    # verify, leaves the lab updated
npm run lab:reset   # clean slate for the live demo
```

If the lab is already up and untouched, `npm run lab:up` is idempotent and enough. The panel is at <http://localhost:8080>; the lab password is `lab`. The screenshots in the README were taken after a full test run, so `wp-a` appears already updated there.

## 1. Inventory (1 min)

Open `/` and log in.

- `wp-a` and `wp-b` report; `wp-c` appears as a clone of `wp-a`; `wp-d` stays **desconocido**.
- `wp-a` shows WordPress 6.9.4 with a same-branch update and an Akismet update.
- `wp-b` shows `DISALLOW_FILE_MODS`, auto-update off, and PHP 8.1.
- `wp-c` appears as a clone of `wp-a` under **alertas**, and `wp-a` keeps its own state.

## 2. Proposed batch and exclusions (1 min)

Open `/batches` → **Nueva tanda** → *Actualizar WordPress (misma rama)* → **Todos** → **Armar tanda**.

- The batch is **Pendiente de aprobación**.
- `wp-b` is excluded with `DISALLOW_FILE_MODS activo`; `wp-d` with `desconocido: sin heartbeat reciente`.
- The step list for `wp-a` is: backup, block upgrade, external 403 probe, core update, verify, HTTP check.

## 3. Approval (1 min)

Click **Aprobar con passkey**.

- In the lab this is a key file behind the same endpoint as the browser; in a browser it asks for fingerprint/PIN.
- The batch moves to **En curso**, then **Terminada**.
- The external probe went from non-403 to **403**, the core version matches the target, and `verify` is clean.
- One ClickUp comment is visible at <http://localhost:9000/_clickup>.

## 4. Rejections (1 min)

The check suite already asserts these; for a live demo, show the audit page and explain:

- bad HMAC (`401`), stale timestamp (`401`), foreign passkey (`403`), replay (`job ya ejecutado`), job aimed at the clone (`el job es para otra URL`).
- A cross-site form POST is `403` before it reaches the approval code.

## 5. PHP rollback (1 min)

`/batches` → *Cambiar PHP (cPanel)* → `ea-php99` → `wp-b` → approve.

- Step 1 returns `rolled_back: true` and `from: ea-php81`.
- The batch is **Cortada**; the pending HTTP check is **Cancelado**.
- Repeat with `ea-php83`: the change succeeds.

## 6. Audit and metrics (30 s)

Open `/audit`: proposal, approval, cancellation and finish events, with actor and batch id. No payloads or secrets.

Open `/metrics`: `eon_sites{state="reportando"}`, `eon_batches`/`eon_steps` by status, audit count and uptime. Counts only; no site names, URLs or tokens.

## 7. Credentials at rest (30 s)

The cPanel token is stored encrypted (`enc:v1:`) in SQLite; the key comes from `PANEL_SECRET_KEY`. You can show it without exposing the token:

```sh
docker compose -f lab/docker-compose.yml exec -T panel \
  node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('/data/panel.db');console.log(d.prepare('SELECT substr(cpanel_token,1,7) AS prefix FROM sites WHERE cpanel_token IS NOT NULL LIMIT 1').get())"
```

## Cleanup

```sh
npm run lab:down     # keep volumes
npm run lab:reset    # remove only lab volumes and rebuild
```
