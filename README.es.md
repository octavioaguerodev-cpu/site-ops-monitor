# Site Ops Monitor

Demo de laboratorio de un panel de operaciones para una flota chica de sitios WordPress. Cada sitio reporta su estado **real** al panel; el panel propone una tanda de trabajos de mantenimiento; una persona la aprueba con una passkey; el sitio se lleva el job aprobado en su próximo heartbeat y ejecuta una **lista cerrada** de operaciones. Sin shell, sin código arbitrario y sin un agente con credenciales de producción.

> **Solo demo / laboratorio.** No es software de producción. No expongas el panel a internet ni lo apuntes a sitios reales sin el hardening de [Limitaciones](#limitaciones).

## Qué hace

- Inventario desde adentro: versiones de core/plugins/temas, PHP y SAPI, método de filesystem, flags de auto-update, admins y bloqueo de `/wp-content/upgrade/`.
- Estados honestos: `reportando`, `atrasado`, `desconocido`. Un sitio que no se puede leer nunca se muestra sano.
- Detección de clones con `409`: no pisan al sitio real y no reciben jobs.
- Exclusión por regla: `DISALLOW_FILE_MODS`, auto-update apagado, filesystem no `direct`, canal faltante o salto de rama.
- Aprobación humana con passkey (huella / PIN / Windows Hello) sobre un manifiesto de hashes de los payloads.
- Jobs allowlisted: `backup_db`, `block_upgrade`, `core_update_minor`, `plugin_update`, `verify`, `set_php` por adaptador de hosting.
- Corte ante el primer fallo, cancelación de pasos pendientes o entregados, verificación posterior y rollback automático de PHP. Un job que ya está corriendo en el sitio no se puede revocar; su resultado tardío no cambia la tanda cancelada.
- Auditoría append-only, logs JSON con id de tanda y métricas Prometheus en `/metrics` (solo conteos, sin nombres ni URLs).
- Credenciales de hosting cifradas en reposo: los tokens de cPanel usan AES-256-GCM con una clave derivada de `PANEL_SECRET_KEY`; las filas viejas en claro se migran al arrancar.
- Un comentario en ClickUp por tanda terminada.

## Capturas

| Inventario | Tandas |
| --- | --- |
| ![Inventario](docs/screenshots/02-sites.png) | ![Tandas](docs/screenshots/03-batches.png) |

| Acceso | Auditoría |
| --- | --- |
| ![Login](docs/screenshots/01-login.png) | ![Auditoría](docs/screenshots/04-audit.png) |

## Arquitectura

```mermaid
flowchart LR
  site[WordPress + plugin] -->|heartbeat HMAC| panel[Panel Node + SQLite]
  panel -->|jobs en el heartbeat| site
  panel -->|UAPI cPanel| host[Adaptador de hosting]
  dev[Desarrollador] -->|aprobación passkey| panel
  panel -->|un comentario| clickup[ClickUp]
  site -->|resultado firmado| panel
```

El panel no abre puertos en el hosting del cliente: el sitio llama hacia afuera. El plugin no es una shell: mapea un tipo de job firmado a una función PHP. Lo que no vive en WordPress (PHP, vhost) lo hace un adaptador.

## Seguridad

| Frontera | Control |
| --- | --- |
| Sitio → panel | Secreto por sitio, HMAC-SHA256 sobre `<timestamp>.<body>`, ventana de ±5 min. |
| Acceso al panel | Una contraseña, cookie de sesión firmada `HttpOnly; SameSite=Strict`, chequeo de `Origin` en POST (orígenes opacos rechazados), rate limit de login. |
| Aprobación | WebAuthn ES256 sobre `sha256(manifiesto)`, verificación de usuario obligatoria, vencimiento de 24 h. |
| Ejecución | Lista cerrada; payload atado a sitio, URL, tipo, parámetros y vencimiento; cada id se ejecuta una sola vez. |
| Clones | Misma clave desde otra URL: `409`, sin jobs. |
| Credenciales de hosting | Token de cPanel cifrado en reposo con AES-256-GCM; la clave sale de `PANEL_SECRET_KEY` y no abandona el panel. |

El panel no puede ejecutar shell, WP-CLI arbitrario ni tipos de job que no estén compilados en el plugin.

## Requisitos

- Node.js **>= 22.5** en el host para los scripts del lab. El panel usa `node:sqlite`: corrélo con Node 24 o agregá `--experimental-sqlite` en Node 22.
- Docker con **Compose v2**.
- Red en la primera corrida (imágenes, WordPress, `wp-cli.phar`).
- ~2 GB de disco. Los puertos `8080` y `9000` se publican solo en `127.0.0.1`.

## Arranque

```sh
git clone https://github.com/octavioaguerodev-cpu/site-ops-monitor.git
cd site-ops-monitor
npm run test:unit   # tests de cifrado, sin Docker
npm run lab:test    # resetea el lab, instala los sitios y corre todas las aserciones
```

O por pasos:

```sh
npm run lab:up      # levanta el lab, conecta tres WordPress y registra un cuarto sin plugin
npm run lab:check   # aserciones de punta a punta
npm run lab:down    # detiene (conserva volúmenes)
npm run lab:reset   # borra volúmenes del lab y reconstruye
```

- Panel: <http://localhost:8080> — contraseña **`lab`**, métricas en `/metrics`.
- Dobles de cPanel/ClickUp: <http://localhost:9000>.
- El reset elimina únicamente los volúmenes de Compose.
- El lab define `PANEL_SECRET_KEY=lab-secret-key`; fuera del lab, usá una clave larga y aleatoria.

Fuera de Docker, copiá [`.env.example`](.env.example) a `.env`, definí al menos `PANEL_PASSWORD` y arrancá con `node --env-file=.env panel/server.mjs` (en Node 22 agregá `--experimental-sqlite`).

Para publicar un ZIP, armalo desde git así los archivos ignorados no viajan:

```sh
git archive --format=zip -o site-ops-monitor.zip HEAD
```

## Laboratorio

`wp-a` (6.9.4, PHP 8.3, Akismet viejo), `wp-b` (6.8.3, PHP 8.1, updates apagados, cPanel falso), `wp-c` (clon de `wp-a`), `wp-d` (registrado sin plugin, queda desconocido), `panel` y `fakes`.

## Tests

`npm run lab:check` verifica: panel sin sesión (`401` / redirect a login), firma inválida, timestamp viejo, POST cross-site/opaco, clon (`409`), exclusión por `DISALLOW_FILE_MODS`, aprobación con passkey ajena o sin verificación, replay, payload alterado, target de otra URL, cancelación profunda, métricas, token de cPanel cifrado en SQLite, update de core/plugin y rollback de PHP. Una falla corta con exit code distinto de cero y un resumen final `OK — N secciones en Xs`. `npm run test:unit` cubre el cifrado y corre también en GitHub Actions.

No cubre por E2E el timeout de pasos `released`, un cPanel real ni la API real de ClickUp.

## Limitaciones

- Solo laboratorio: sin multi-tenant, sin SSO y sin hardening de producción probado.
- Una sola contraseña de panel; para exponerlo, ponelo detrás de Cloudflare Access o VPN.
- El token de cPanel está cifrado en reposo, pero la clave vive en el entorno del panel. Rotar `PANEL_SECRET_KEY` deja ilegibles los tokens viejos; volvé a cargarlos o mové la clave a un gestor de secretos antes de producción.
- Rate limit en memoria: válido para un proceso.
- Sin rollback de core/plugins; queda el backup de la base y la restauración es manual.
- Un panel comprometido podría mostrar una tanda y hacer firmar otra: el plugin valida el manifiesto, pero la persona confía en la UI.
- La verificación es una foto del momento, no monitoreo continuo.

## Roadmap

Roadmap completo en [`site-ops-monitor-portfolio-roadmap.md`](site-ops-monitor-portfolio-roadmap.md). Próximos pasos: validar cPanel real, canary por grupos, tracing y video de demo.

## Licencia

MIT. Ver [LICENSE](LICENSE). Versión en inglés: [README.md](README.md).
