# Site Ops Monitor

Plano de control de operaciones multi-adaptador para infraestructura heterogénea (sitios WordPress, cuentas cPanel y nodos/contenedores Linux). Cada activo reporta su estado **real** desde adentro; el panel propone una tanda de mantenimiento según el contrato de capacidades de cada adaptador; una persona la aprueba con una passkey (WebAuthn ES256); cada agente se lleva el job aprobado en su próximo heartbeat, vuelve a verificar la firma de la passkey en el borde y ejecuta una **lista cerrada** de operaciones. Sin shell remoto, sin código arbitrario y sin agentes con credenciales de producción.

- **Demo interactiva en vivo (24/7 en Cloudflare Workers):** <https://site-ops-monitor.octavioaguero-dev.workers.dev> — contraseña **`lab`** (reutiliza `panel/adapters.mjs` y `panel/views.mjs` en el edge; incluye simulador de passkey ES256 en 1 click y botón de reinicio).
- **Laboratorio completo de ejecución (Docker Compose):** corre contenedores reales de WordPress, MariaDB, el plugin PHP, un nodo Linux con su agente y dobles de cPanel/ClickUp (`npm run lab:test`).

> **Solo laboratorio / demo.** No es software de producción. No expongas el panel a internet ni lo conectes a activos reales sin el hardening descripto en [Limitaciones](#limitaciones).

## Dos formas de probarlo

- **Demo online en Cloudflare Workers:** el enlace público corre el plano de control en el edge con agentes WordPress y Linux **simulados**. Es una demo interactiva del producto: no instala nada, no modifica sistemas reales y el estado se reinicia cuando quieras.
- **Laboratorio Docker completo:** corre WordPress, MariaDB, el plugin PHP, un agente Linux y dobles de cPanel/ClickUp. `npm run lab:test` demuestra las operaciones reales, la verificación WebAuthn, la idempotencia y el rollback.

El enlace sirve para recorrer el flujo; el laboratorio Docker es la prueba de que las operaciones se ejecutan.

Documentación completa en inglés: [`README.md`](README.md). Guion de demo: [`docs/demo.md`](docs/demo.md). ADRs (0001–0006): [`docs/adr/`](docs/adr/).

## Qué hace

- **Inventario multi-adaptador desde adentro:**
  - **Adaptador WordPress (`wp`):** versiones de core/plugins/temas, PHP y SAPI, `fs_method`, flags de auto-update, administradores y bloqueo de `/wp-content/upgrade/`.
  - **Adaptador Linux (`linux`):** distro, kernel, arquitectura, runtime Node, parches de seguridad pendientes, servicios activos, limpieza de `/tmp` y bloqueos de mantenimiento (`MAINTENANCE_LOCK`).
  - **Adaptador cPanel (`cpanel`):** cambio de versión de PHP por vhost con chequeo HTTP externo y rollback automático.
- **Estados honestos:** `reportando`, `atrasado`, `desconocido`. Un activo que no se puede leer nunca se muestra sano.
- **Detección de clones con `409`:** no pisan al activo real y no reciben jobs.
- **Exclusión por regla:** `DISALLOW_FILE_MODS`, auto-update apagado, filesystem no `direct`, `MAINTENANCE_LOCK`, root read-only, canal faltante o salto de rama.
- **Aprobación humana con passkey** (huella / PIN / Windows Hello) sobre el manifiesto SHA-256 de los payloads firmados. Tanto el plugin PHP como el agente Linux verifican la firma ES256 y el bit `UV=1` antes de ejecutar.
- **Despliegue Canary con pausa y aborto automático:** en modo `canary`, la tanda corre primero sobre el primer activo elegible, verifica su salud y queda en pausa (`Canary OK · en pausa`) hasta que el operador confirma **Expandir al resto**. Si el canary falla, el resto de la flota se cancela automáticamente.
- **Auditoría append-only**, logs JSON con id de tanda y métricas Prometheus en `/metrics` (por estado y por adaptador, sin nombres ni URLs).
- **UI oscura por defecto con botón para pasar a clara.** Tipografía del sistema, sin pedidos a Google Fonts; la preferencia se guarda en `localStorage`.
- **Credenciales de hosting cifradas en reposo** con AES-256-GCM (`PANEL_SECRET_KEY`).
- **Un comentario en ClickUp por tanda terminada.**

## Capturas

| Inventario (WordPress + Linux) | Tandas y Canary |
| --- | --- |
| ![Inventario](docs/screenshots/02-sites.png) | ![Tandas](docs/screenshots/03-batches.png) |

| Acceso | Auditoría |
| --- | --- |
| ![Login](docs/screenshots/01-login.png) | ![Auditoría](docs/screenshots/04-audit.png) |

## Arranque

```sh
git clone https://github.com/octavioaguerodev-cpu/site-ops-monitor.git
cd site-ops-monitor
npm run test:unit   # 9 tests unitarios (cifrado, auth, rate limit, adaptadores, agente linux), sin Docker
npm run lab:test    # resetea el lab Docker, instala los activos y corre las 13 secciones E2E
```

O por pasos:

```sh
npm run lab:up      # levanta el lab: tres WordPress, un nodo Linux y un sitio sin agente
npm run lab:check   # 13 secciones de aserciones de punta a punta
npm run lab:down    # detiene (conserva volúmenes)
npm run lab:reset   # borra volúmenes del lab y reconstruye
```

- Panel local: <http://localhost:8080> — contraseña **`lab`**, métricas en `/metrics`.
- Demo en la nube (24/7): <https://site-ops-monitor.octavioaguero-dev.workers.dev> — contraseña **`lab`**.
- Dobles de cPanel/ClickUp: <http://localhost:9000>.

## Tests

- `npm run test:unit`: 9 tests unitarios sin Docker (cifrado AES-256-GCM, sesión firmada, rate limiter, contrato de adaptadores y validación de entradas, verificación WebAuthn ES256 e idempotencia del agente Linux). Corre en GitHub Actions en cada push.
- `npm run lab:check`: 13 secciones E2E sobre Docker Compose (panel sin sesión + CSP, inventario multi-adaptador, métricas, token de cPanel cifrado en SQLite, HMAC inválido, timestamp vencido, POST cross-site/opaco, clon `409`, exclusión por `DISALLOW_FILE_MODS`, passkey ajena o sin `UV`, update de core y plugin en WordPress, rechazo de replay/tamper/clon en PHP, rollback automático de PHP, parcheo de seguridad + rechazo de replay/tamper en Linux, y despliegue canary multi-adaptador `wp-a` + `linux-a` con pausa y expansión).

## Demo pública

El enlace de Cloudflare Workers es una demo pública y simulada: no contiene activos reales, credenciales, datos de clientes ni ejecución de jobs. La contraseña `lab` se muestra a propósito; es una comodidad de demo, **no una barrera de seguridad**. El Worker aplica chequeo de origen, CSP, `noindex`, rate limit por isolate y topes de estado. Si necesitás una demo privada, poné Cloudflare Access adelante o usá el laboratorio Docker detrás de una VPN.

## Limitaciones

- Solo laboratorio: sin multi-tenant, sin SSO y sin hardening de producción probado.
- Una sola contraseña de panel; para exponerlo, ponelo detrás de Cloudflare Access o VPN.
- El token de cPanel está cifrado en reposo, pero la clave vive en el entorno del panel (`PANEL_SECRET_KEY`).
- Rate limit en memoria (un proceso).
- Sin rollback de core/plugins (solo de PHP; el backup de base queda disponible para restauración manual).

## Licencia

MIT. Ver [LICENSE](LICENSE).
