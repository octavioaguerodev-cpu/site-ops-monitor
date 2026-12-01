# Site Ops Monitor — Roadmap para llevarlo a portfolio

## Objetivo
Convertir Site Ops Monitor en una demo pública, segura y fácil de evaluar. El proyecto ya tiene una base técnica interesante: panel central, plugin WordPress, inventario/heartbeat, registro de clones, jobs permitidos, aprobación de cambios y laboratorio automatizado.

**No hace falta reescribirlo ni sumar features por sumar.** La prioridad es cerrar bordes, documentar decisiones, demostrar los flujos y preparar una entrega reproducible.

## Estado que se observa en el ZIP

- Panel Node.js y plugin WordPress comunicados mediante heartbeats.
- Autenticación del sitio y validación HMAC con timestamp.
- Detección/registro de clones.
- Sitios con restricciones pueden quedar excluidos.
- Jobs de mantenimiento predefinidos y tandas de actualización.
- Aprobación antes de ejecutar las tandas.
- Pruebas de laboratorio con sitios simulados y casos de fallo.
- Validación de actualizaciones core/plugins y cambio de PHP con rollback en el escenario simulado.
- Tests verifican firmas inválidas, solicitudes cross-site, aprobación, jobs repetidos/no autorizados, URL de destino incorrecta y rollback.

> La existencia de pruebas no equivale a una auditoría de seguridad ni prueba que todas las condiciones de producción estén cubiertas. Las afirmaciones del README deben reflejar exactamente lo que la demo y sus tests verifican.

## Prioridades

### P0 — Antes de publicar (seguridad y limpieza)

- [x] **Sanear el repositorio y el ZIP.** No publicar `.env`, claves de aprobación, passkeys, secretos, logs, cachés, archivos descargados ni datos de sitios reales.
- [x] Rotar/revocar credenciales si alguna clave del archivo compartido era real o se reutilizó fuera del laboratorio. (No aplica: todas las credenciales del lab son ficticias y se regeneran en cada reset.)
- [x] Eliminar `.git` interno del ZIP de entrega y revisar el historial antes de publicar. (Historial nuevo: el primer commit se crea después del saneo.)
- [x] Revisar `.gitignore` para cubrir `.env*` (permitiendo explícitamente un `.env.example` sin valores secretos), `*.key`, `*.pem`, logs, cachés, backups y artefactos locales.
- [x] Agregar `.env.example` con valores ficticios y comentarios sobre cómo generar secretos locales.
- [x] Verificar que no haya URL, nombres, IDs, credenciales o datos reales de clientes. (Se quitaron nombres de clientes de la propuesta y de los placeholders de la UI.)
- [x] Revisar las rutas administrativas, controles de origen, cookies/sesión, CSRF, límites de entrada y permisos. Documentar lo que está cubierto y lo que aún no.
- [x] Confirmar que la demo no expone el panel en una red pública por defecto ni se presenta como lista para producción. (Puertos en `127.0.0.1`, aviso de "lab only" en README y login.)

### P1 — Reproducibilidad de la demo

- [x] Probar la instalación desde un checkout limpio, siguiendo únicamente las instrucciones del README. (Validado con `npm run lab:test` partiendo de volúmenes borrados.)
- [x] Mantener el setup del laboratorio en un comando, y tests en otro comando claramente documentado (`lab:up` / `lab:check`).
- [x] Documentar requisitos (Node, Docker/Compose, versiones), puertos, duración aproximada, cómo resetear el laboratorio y cómo detenerlo.
- [x] Hacer que los tests terminen con un resumen legible, resultado/exit code y mensajes de error útiles. (`OK — N secciones en Xs`; `assert` corta con exit code distinto de cero.)
- [x] Agregar healthcheck/readiness para los servicios del laboratorio y esperar a que estén listos antes de testear (sin sleeps frágiles cuando sea posible). (Healthcheck de `db` y `panel`; el setup espera con WP-CLI.)
- [x] Asegurar que el reset elimina solamente volúmenes del laboratorio y no datos del host. (`docker compose down -v` acotado al proyecto `site-ops-monitor-lab`.)
- [x] Comprobar que los tests sean repetibles y no dependan de un estado residual o de la hora exacta. (`lab:test` resetea antes de correr.)

### P2 — Documentación que hace que el proyecto se entienda

- [x] README en inglés (opcional: README en español enlazado) con: problema, usuarios objetivo, funcionalidades, requisitos, setup, demo, tests, limitaciones y roadmap.
- [x] Diagrama de arquitectura: WordPress sites → plugin/heartbeat → panel central → inventario y jobs → aprobación → ejecución → verificación/rollback.
- [x] Diagrama de secuencia para un job exitoso y otro fallido.
- [x] Tabla de estados de un job/batch y transiciones válidas.
- [x] ADRs breves (Architecture Decision Records) para decisiones clave: jobs allowlisted vs shell arbitrario, aprobación humana, autenticación por sitio, exclusión por flags y rollback.
- [x] Documentar claramente la frontera del agente: qué puede consultar/proponer y qué no puede aprobar ni ejecutar por sí mismo.
- [x] Agregar capturas de la UI. (En `docs/screenshots/`; el GIF/video de 60–90 s queda pendiente.)
- [x] Incluir sección “Threat model / Limitations”: riesgos contemplados, riesgos pendientes, requisitos para producción.

### P3 — Mejoras de producto (solo si agregan valor)

- [x] **Visibilidad del estado:** estados claros (reportando, atrasado, desconocido, excluido, error) y última hora de heartbeat.
- [x] **Historial de auditoría:** actor, sitio, job, aprobación, timestamps, resultado y motivo de rechazo/cancelación. Evitar guardar secretos o payloads sensibles.
- [x] **Idempotencia:** claves de job y comportamiento ante reintentos; demostrar que un job no se ejecuta dos veces. (Test de replay en `lab/check.mjs`.)
- [x] **Operaciones seguras:** límites de frecuencia, timeout, límites de concurrencia, reintentos con backoff y cancelación definida. (Rate limit de login/tandas, timeouts de paso y de `released`, cancelación. Sin reintentos con backoff: se documenta como pendiente.)
- [x] **Verificación posterior:** además del resultado del comando, comprobar versión esperada, respuesta HTTP y señales de salud.
- [x] **Rollback explícito:** documentar qué se revierte, en qué condiciones, límites y qué ocurre si el rollback también falla. No prometer rollback universal de core/plugins si no está implementado. (ADR 0005.)
- [x] **Plan de despliegue:** grupos/canary (primero un sitio, verificar, luego expandir), pausas y abortar automáticamente si falla un umbral. (`rollout: 'canary'` con pausa en `canary_paused`, expansión explícita `POST /batches/:id/expand` y corte automático si el canary falla.)
- [x] **Observabilidad del panel:** logs estructurados, correlación por job/batch, métricas básicas y mensajes accionables. (Logs y correlación listos; `/metrics` expone conteos Prometheus sin nombres ni URLs.)
- [x] **Gestión de versiones:** releases/tag, changelog, versión del plugin y protocolo compatible.

## Escenarios de demo recomendados

1. **Inventario normal:** `wp-a` y `wp-b` reportan; `wp-c` se registra como clon y `wp-d` queda desconocido.
2. **Clon detectado:** un sitio informa una URL clon y el sistema lo registra sin contaminar el estado del sitio principal.
3. **Sitio excluido:** un sitio con restricción se omite de una tanda y se explica el motivo.
4. **Actualización aprobada:** se propone una tanda, se muestra el plan, se aprueba y se verifica el resultado.
5. **Solicitud no autorizada:** firma incorrecta, aprobación inválida o job repetido se rechazan.
6. **PHP falla:** el laboratorio simula que el sitio queda sin responder, se ejecuta rollback y se comprueba la recuperación.

## Matriz de pruebas a mostrar

| Área | Caso | Resultado esperado |
|---|---|---|
| Identidad | HMAC inválido | Rechazo |
| Frescura | Timestamp fuera de ventana | Rechazo |
| Origen | Solicitud cross-site | Rechazo |
| Clones | URL clon reportada | Se registra como clon; no sustituye al sitio real |
| Elegibilidad | `DISALLOW_FILE_MODS` activo | Sitio excluido con motivo |
| Aprobación | Usuario/clave de aprobador inválido | No se aprueba ni ejecuta |
| Jobs | Job repetido o no incluido en tanda aprobada | Rechazo |
| Target | Job dirigido a otra URL | Rechazo |
| Core/plugin | Update permitido | Ejecuta y verifica versión/resultado |
| PHP | Cambio simulado que rompe healthcheck | Rollback y comprobación de recuperación |
| Cancelación | Batch cancelado | No se ejecutan pasos pendientes |


## Checklist de entrega pública

- [x] Repo limpio, sin secretos ni historial sensible.
- [x] README claro en inglés.
- [x] Setup reproducible en entorno limpio.
- [x] Tests automatizados pasan desde cero. (Unitarios de cifrado en CI; E2E con Docker vía `npm run lab:test`.)
- [x] Capturas de la UI. (Video demo pendiente.)
- [x] Diagramas de arquitectura y secuencia.
- [x] Licencia elegida conscientemente (MIT).
- [x] Sección de limitaciones: **demo/lab; no usar en producción sin hardening, revisión y validación adicionales**.
- [x] Roadmap con mejoras futuras, no todo implementado de antemano (este archivo).

## Estructura sugerida para README

1. Overview / Problem
2. Key Features
3. Architecture
4. Security Model & Human Approval
5. Lab Setup
6. Demo Scenarios
7. Test Suite
8. Screenshots / Demo Video
9. Limitations & Threat Model
10. Roadmap

## Regla de alcance

Si una mejora no aumenta seguridad, reproducibilidad, comprensión o utilidad de la demo, no es prioridad. Primero pulir, probar y presentar bien lo que ya existe; después agregar features.
