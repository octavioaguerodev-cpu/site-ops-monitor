# Propuesta: panel propio para monitorear y parchear sitios

Estado: borrador para discutir. No es un pedido de compra. No hay que construir el CRM completo para empezar.

El disparador fue el relevamiento de CVE-2026-119977 (noviembre 2026) sobre los WordPress de clientes. El cuello de botella no fue detectar la vulnerabilidad. Fue no tener inventario, no tener un acceso uniforme y no tener un orden seguro de parcheo.

## Qué se comprobó en esa tanda

- El relevamiento desde afuera miente. Un `?ver=` de jQuery se leyó como versión de WordPress.
- El inventario de ClickUp no tenía los dominios. Varios se encontraron buscando, y algunos no eran del cliente.
- El acceso estaba repartido: sesiones de cPanel abiertas en el navegador, claves SSH en `~/.ssh`, algunas encriptadas y sin passphrase.
- En un cliente el primer update falló porque WP-CLI corrió con PHP 8.1 y el sitio usa 8.3, definido en el `.htaccess` del hosting.
- Varios sitios tenían las actualizaciones automáticas apagadas a propósito (`AUTOMATIC_UPDATER_DISABLED`, `DISALLOW_FILE_MODS`).
- En la misma cuenta, con el mismo usuario de sistema, había instalaciones viejas que el sitio principal no ve (`otro-dominio.com`, `cliente.com/old`).
- Había stagings públicos y desactualizados que nadie miraba.
- Pressable, en el track `latest`, ya estaba en la versión corregida sin que nadie entrara.
- En esta CVE el momento peligroso es la actualización. Hay que negar `/wp-content/upgrade/` por HTTP antes de tocar el core. WordPress usa esa carpeta por el sistema de archivos, así que el bloqueo no rompe el update. Un firewall hecho como plugin no ve el ataque: el instalador temporal no carga WordPress.

## Qué no construir

Un agente con las claves SSH en el prompt, que entre a producción y corra comandos. Funcionó a mano porque había una persona mirando. Automatizado, un modelo elige el path equivocado, actualiza el staging que no es, o salta de 6.9 a 7.1 porque "la última es mejor".

Tampoco un plugin que ejecute shell o WP-CLI arbitrario. Si esa clave se filtra, hay ejecución de código en todos los clientes a la vez. Es peor que la CVE que se estaba parchando.

No hace falta comprar un panel (WP Umbrella, MainWP, Patchstack). Esos productos no cubren Plesk, Banahosting y SiteGround con la misma sesión, y ninguno aplica el bloqueo de `/wp-content/upgrade/` antes de un update de core.

## Decisiones

1. Panel propio en una VPS. Inventario, cola de jobs y pantalla de aprobación. No un CRM.
2. Los sitios se conectan con un plugin hijo. El sitio llama al panel. El panel no abre puertos en el hosting del cliente.
3. El plugin no es una shell. Ejecuta una lista cerrada de jobs, con el upgrader de WordPress y el PHP del sitio.
4. Lo que no vive en WordPress (versión de PHP, cron del hosting, vhost) lo hace un adaptador del hosting, no el plugin.
5. El agente monitorea y propone. No aprueba y no puede agregar jobs a la lista.
6. Un desarrollador aprueba en el panel. Recién ahí el sitio se lleva el job en el próximo heartbeat.
7. ClickUp se entera al final, en un comentario. No en cada paso. La mención, cuando corresponda, es a soporte, no a quien operó el panel.

## Arquitectura

```mermaid
flowchart LR
  site[Plugin hijo] -->|heartbeat| panel[Panel en la VPS]
  host[Adaptador del hosting] --> panel
  panel --> agent[Agente]
  agent -->|propuesta| dev[Desarrollador aprueba]
  dev -->|job firmado| panel
  panel -->|el sitio lo pide| site
  panel -->|si el canal existe| host
  site -->|resultado| panel
  host -->|resultado| panel
```

El heartbeat manda lo que el sitio sabe de verdad: versión del core, plugins, temas, PHP con el que responde la web, si el auto-update está apagado, si `DISALLOW_FILE_MODS` está activo, y si `/wp-content/upgrade/` responde 403. El panel no adivina la versión desde afuera.

Los jobs van firmados con HMAC. El sitio no ejecuta un string que haya escrito el agente.

## Dos canales

| Cambio | Canal | Cómo |
|---|---|---|
| Core, plugin, mu-plugin, `.htaccess` del sitio | Plugin hijo | `Core_Upgrader` y `Plugin_Upgrader`. No WP-CLI |
| Versión de PHP, límites del vhost, cron del hosting | Adaptador del hosting | La API o el SSH de ese hosting, o queda en manual |
| Script nuestro que no es un update | El canal de donde viva el archivo | Job versionado en el panel, no texto libre |

WP-CLI queda para los servidores donde ya hay SSH y hace falta diagnosticar. No es el canal del panel. En hosting compartido `exec` y `shell_exec` suelen estar deshabilitados, y el binario de CLI no es el PHP del sitio.

### Adaptadores que ya tenemos, y los que no

- **cPanel** (hostings compartidos tipo Banahosting o InMotion): `LangPHP/php_set_vhost_versions`. El adaptador llama a eso.
- **Pressable**: la API de la cuenta ya permite cambiar la versión de PHP. El track `latest` del core se puede dejar como está.
- **SiteGround**: no hay API pública para cambiar PHP. El canal es el SSH que ya usamos (`php-manage` en el servidor) o el job queda en manual y el panel indica el clic en Site Tools.
- **Plesk** (otro cliente): otro adaptador, el día que haya acceso. Hoy no hay usuario SSH ni panel documentado.
- **Sin acceso** (clave encriptada, sitio que no es nuestro): el panel lo marca "desconocido". No lo marca "sano".

No se escribe un script genérico que sirva para los cuatro. Cada sitio declara qué canales tiene: `wp`, `cpanel`, `pressable`, `ssh`, o nada. Un job de "subir PHP a 8.3" solo se ofrece si el sitio tiene ese canal. Si no, la propuesta dice el clic exacto y no finge que se ejecutó.

## Jobs permitidos

Lista cerrada. El agente no puede sumar uno nuevo.

| Job | Qué hace |
|---|---|
| `block_upgrade` | Regla en el `.htaccess` raíz: `RewriteRule ^wp-content/upgrade/ - [F,L]` |
| `backup_db` | Export de la base a un directorio que no se sirva por HTTP |
| `core_update_minor` | Solo la rama instalada. 6.9.4 va a 6.9.11, no a 7.1.4 |
| `plugin_update` | Un slug, el que está en la propuesta |
| `write_mu_plugin` | Escribe un mu-plugin nuestro, con checksum, y se puede borrar |
| `verify` | Checksums, admins, PHP nuevo en `uploads/` |
| `set_php` | Solo por adaptador de hosting. Exige prueba HTTP y rollback |

Un cambio de PHP no es silencioso. El adaptador cambia, pide la home, y si no responde 200 vuelve a la versión anterior. Sin ese rollback, un cambio de PHP cómodo es un sitio caído en lote.

Los scripts que no son updates (el bloqueo de `/upgrade/`, un mu-plugin, un ajuste de `.user.ini` que el sitio sí pueda escribir) entran como jobs versionados en el panel. Un `bash` libre no entra a la lista.

## El agente

Monitorea y propone. No aprueba.

La propuesta es un registro: sitio, de qué versión a cuál, por qué, canal, y las excepciones. Excepciones que frenan solas, sin que el agente opine:

- `DISALLOW_FILE_MODS` o auto-update apagado a propósito.
- El PHP del CLI no es el PHP con el que responde la web.
- Checksum sucio, admin nuevo, o PHP nuevo en `uploads/`.
- El job pide un canal que el sitio no tiene.
- El update saltaría de rama.

Esas propuestas quedan para una persona. El agente redacta el texto. No menta el token de aprobación.

Para saber que hay un update alcanza la API pública de WordPress (`api.wordpress.org`, version-check y update-check de plugins). No hace falta pagar un feed para la primera versión. El texto de una CVE se puede sumar después.

## Lo que el plugin no ve

Una instalación en la misma cuenta, sin el plugin, no aparece. El inventario tiene que poder marcar a mano "en este hosting hay otra instalación". Si no, se repite el caso de un cliente sin inventario y de `public_html/old`.

Un sitio sin plugin queda como externo: solo una sonda desde afuera, y el estado es desconocido. Una sonda que no puede leer la versión no es un sitio sano.

## Primera versión

No es el CRM. Es esto:

1. Tabla de sitios: dominio, producción o staging, hosting, canales, rama de WordPress, flags de auto-update, instalaciones hermanas.
2. Plugin hijo: heartbeat de salida y ejecución de jobs firmados.
3. Cola de jobs y pantalla de aprobación.
4. Un adaptador, el de cPanel, porque es el que más sitios nuestros usa y tiene API.
5. Al cerrar una tanda, un comentario en la tarea de ClickUp. Uno, no uno por sitio.

Lo que queda afuera de la primera versión: agente que redacte solo, adaptador de Plesk, adaptador de SiteGround más allá del SSH que ya tenemos, y cualquier job que no esté en la tabla de arriba.

## Orden de un parcheo, el que ya se usó

1. Backup de la base.
2. `block_upgrade`, y comprobar que `/wp-content/upgrade/` da 403.
3. Update de la misma rama, o cambio de PHP por el adaptador.
4. Verificar checksums, home y login en 200.
5. Si algo falla, no seguir con el siguiente sitio.
6. Un comentario al final de la tanda.

## MVP construido (lab local)

Código en este repo: `panel/` (Node sin dependencias, SQLite), `plugin/site-ops-monitor/`, `lab/` (Docker). `npm run lab:test` recrea el lab y corre el check de punta a punta. Todo se maneja desde la web del Monitor: alta de sitios, tandas, aprobación y cancelación.

Decisiones que cambian o precisan lo de arriba:

- **Se aprueba con passkey** (huella, PIN o Windows Hello) desde la web del Monitor: un toque por tanda. La passkey firma la lista de hashes de los payloads de la tanda. Las claves públicas de los aprobadores se cargan a mano a propósito: quien tome el servidor del Monitor no puede sumarse como aprobador ni ordenar jobs, porque el plugin rechaza lo que no esté aprobado. Riesgo aceptado: un servidor tomado podría mostrar una tanda y hacer firmar otra.
- **Lo aprobado es el payload exacto**: sitio, URL, tipo, parámetros y vencimiento (24 h). El plugin ejecuta cada id una sola vez.
- **El heartbeat es la vía de entrada de jobs, más un "kick".** El panel hace `POST ?rest_route=/site-ops-monitor/v1/kick`: el pedido no lleva datos, solo hace que el sitio pregunte ya. Sin eso, el siguiente paso esperaría hasta una hora. Si el kick no llega, el heartbeat de cada hora toma el job.
- **Los clones** (staging copiado con la misma clave) reciben 409, no pisan el estado del sitio real y no reciben jobs. El plugin además compara la URL del job con `home_url()`.
- **`write_mu_plugin` quedó afuera del MVP.** Un mu-plugin es código arbitrario: solo puede entrar con una lista de mu-plugins por hash que venga dentro del plugin.
- **Sin rollback de core ni de plugins**: la tanda se corta y queda el backup de la base (restaurar es manual). El cambio de PHP sí vuelve solo a la versión anterior.
- **Pendiente antes de producción**: acceso al panel detrás de Cloudflare Access o VPN (el MVP ya tiene contraseña, cookie firmada, chequeo de origen y rate limit), token de cPanel cifrado, probar `LangPHP` contra un cPanel real (en el lab hay un doble), ClickUp real con la mención a soporte.
