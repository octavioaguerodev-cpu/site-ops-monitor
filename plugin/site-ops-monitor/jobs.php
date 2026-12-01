<?php
/**
 * Closed list of jobs. Each one is covered by an approver's passkey (WebAuthn, ES256) whose public key lives in
 * wp-config.php, bound to this site id and URL, with an expiry, and runs at most once. Nothing here evaluates text from the panel.
 */

defined( 'ABSPATH' ) || exit;

const SITE_OPS_MONITOR_JOBS = array( 'backup_db', 'block_upgrade', 'core_update_minor', 'plugin_update', 'verify' );

function site_ops_monitor_run_jobs( $jobs ) {
	foreach ( (array) $jobs as $job ) {
		$result = site_ops_monitor_run_job( $job );
		site_ops_monitor_post(
			'api/jobs/result',
			array(
				'home'   => home_url( '/' ),
				'job_id' => isset( $job['id'] ) ? (string) $job['id'] : '',
				'ok'     => ! empty( $result['ok'] ),
				'result' => $result,
			)
		);
		if ( empty( $result['ok'] ) ) {
			break; // a failure stops the rest; the panel cancels them too
		}
	}
}

function site_ops_monitor_fail( $error, $extra = array() ) {
	return array_merge( array( 'ok' => false, 'error' => $error ), $extra );
}

/** Host + path, lowercase, no trailing slash: the same comparison the panel uses. */
function site_ops_monitor_url_key( $url ) {
	$p = wp_parse_url( $url );
	if ( empty( $p['host'] ) ) {
		return '';
	}
	$host = $p['host'] . ( isset( $p['port'] ) ? ':' . $p['port'] : '' );
	return strtolower( rtrim( $host . ( isset( $p['path'] ) ? $p['path'] : '' ), '/' ) );
}

/**
 * The approver touched the passkey once for the whole batch: the assertion signs sha256(manifest), and the manifest
 * lists the sha256 of each payload. Returns true or an error message.
 */
function site_ops_monitor_verify_approval( $payload, $approval ) {
	if ( ! function_exists( 'openssl_verify' ) ) {
		return 'falta la extensión openssl de PHP';
	}
	$a = is_array( $approval ) ? $approval : array();
	foreach ( array( 'manifest', 'authenticator_data', 'client_data', 'signature' ) as $field ) {
		if ( ! isset( $a[ $field ] ) || ! is_string( $a[ $field ] ) ) {
			return 'aprobación incompleta';
		}
	}
	if ( ! in_array( hash( 'sha256', $payload ), explode( "\n", $a['manifest'] ), true ) ) {
		return 'el job no está en la tanda aprobada';
	}
	$client    = base64_decode( $a['client_data'], true );
	$auth      = base64_decode( $a['authenticator_data'], true );
	$signature = base64_decode( $a['signature'], true );
	$cd        = json_decode( (string) $client, true );
	$challenge = rtrim( strtr( base64_encode( hash( 'sha256', $a['manifest'], true ) ), '+/', '-_' ), '=' );
	if ( ! is_array( $cd ) || 'webauthn.get' !== ( isset( $cd['type'] ) ? $cd['type'] : '' ) || ! hash_equals( $challenge, (string) ( isset( $cd['challenge'] ) ? $cd['challenge'] : '' ) ) ) {
		return 'la aprobación no corresponde a esta tanda';
	}
	if ( false === $auth || strlen( $auth ) < 37 || ! ( ord( $auth[32] ) & 0x04 ) ) {
		return 'la passkey no verificó al usuario';
	}
	$signed = $auth . hash( 'sha256', $client, true );
	foreach ( explode( ',', SITE_OPS_MONITOR_APPROVER_KEYS ) as $entry ) {
		$key = trim( substr( $entry, strrpos( $entry, ':' ) === false ? 0 : strrpos( $entry, ':' ) + 1 ) );
		$pem = "-----BEGIN PUBLIC KEY-----\n" . chunk_split( $key, 64, "\n" ) . "-----END PUBLIC KEY-----\n";
		if ( false !== $signature && 1 === openssl_verify( $signed, $signature, $pem, OPENSSL_ALGO_SHA256 ) ) {
			return true;
		}
	}
	return 'la passkey no es de un aprobador de este sitio';
}

/** Returns the decoded payload or WP_Error. */
function site_ops_monitor_verify_job( $job ) {
	if ( ! defined( 'SITE_OPS_MONITOR_APPROVER_KEYS' ) || '' === trim( SITE_OPS_MONITOR_APPROVER_KEYS ) ) {
		return new WP_Error( 'no_keys', 'el sitio no tiene aprobadores configurados' );
	}
	if ( ! is_array( $job ) || ! isset( $job['id'], $job['payload'], $job['approval'] ) || ! is_string( $job['payload'] ) ) {
		return new WP_Error( 'malformed', 'job mal formado' );
	}
	$approved = site_ops_monitor_verify_approval( $job['payload'], $job['approval'] );
	if ( true !== $approved ) {
		return new WP_Error( 'bad_approval', $approved );
	}
	$p = json_decode( $job['payload'], true );
	if ( ! is_array( $p ) || 1 !== ( isset( $p['v'] ) ? $p['v'] : null ) ) {
		return new WP_Error( 'malformed', 'payload ilegible' );
	}
	if ( $p['id'] !== $job['id'] || SITE_OPS_MONITOR_SITE_ID !== $p['site_id'] ) {
		return new WP_Error( 'wrong_site', 'el job es para otro sitio' );
	}
	if ( site_ops_monitor_url_key( $p['home'] ) !== site_ops_monitor_url_key( home_url( '/' ) ) ) {
		return new WP_Error( 'wrong_site', 'el job es para otra URL (¿clon?)' );
	}
	if ( (int) $p['expires_at'] < time() ) {
		return new WP_Error( 'expired', 'job vencido' );
	}
	if ( ! in_array( $p['type'], SITE_OPS_MONITOR_JOBS, true ) ) {
		return new WP_Error( 'unknown_job', 'job fuera de la lista' );
	}
	return $p;
}

function site_ops_monitor_run_job( $job ) {
	$p = site_ops_monitor_verify_job( $job );
	if ( is_wp_error( $p ) ) {
		return site_ops_monitor_fail( $p->get_error_message() );
	}
	// At most once: the id is recorded before running, so a crash mid-job never re-runs it.
	$done = (array) get_option( 'site_ops_monitor_executed', array() );
	if ( isset( $done[ $p['id'] ] ) ) {
		return site_ops_monitor_fail( 'job ya ejecutado' );
	}
	foreach ( $done as $id => $at ) {
		if ( $at < time() - 3 * DAY_IN_SECONDS ) { // older than any job's expiry
			unset( $done[ $id ] );
		}
	}
	$done[ $p['id'] ] = time();
	update_option( 'site_ops_monitor_executed', $done, false );

	if ( function_exists( 'set_time_limit' ) ) {
		@set_time_limit( 0 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors -- disabled on some hosts
	}
	$params = isset( $p['params'] ) && is_array( $p['params'] ) ? $p['params'] : array();
	try {
		return call_user_func( 'site_ops_monitor_job_' . $p['type'], $params );
	} catch ( Throwable $e ) {
		return site_ops_monitor_fail( get_class( $e ) . ': ' . $e->getMessage() );
	}
}

function site_ops_monitor_load_admin() {
	require_once ABSPATH . 'wp-admin/includes/admin.php';
	require_once ABSPATH . 'wp-admin/includes/class-wp-upgrader.php';
}

/** File mods allowed and the filesystem writable without asking for FTP credentials. */
function site_ops_monitor_can_write() {
	if ( ! wp_is_file_mod_allowed( 'site_ops_monitor' ) ) {
		return 'DISALLOW_FILE_MODS activo';
	}
	if ( 'direct' !== get_filesystem_method() ) {
		return 'fs_method=' . get_filesystem_method();
	}
	return true;
}

// ---------------------------------------------------------------- backup_db

/**
 * Plain-PHP dump (shared hosting usually disables exec, so no mysqldump), gzipped, random name,
 * in a directory denied by .htaccess. Keeps the last 3.
 * ponytail: LIMIT/OFFSET paging is O(n²) on huge tables and there is no restore job; restore is manual (mysql < file).
 */
function site_ops_monitor_job_backup_db( $params ) {
	global $wpdb;
	$dir = WP_CONTENT_DIR . '/siteops-backups';
	if ( ! wp_mkdir_p( $dir ) ) {
		return site_ops_monitor_fail( "no se pudo crear $dir" );
	}
	file_put_contents( "$dir/.htaccess", "Require all denied\nDeny from all\n" );
	file_put_contents( "$dir/index.php", "<?php\n// Silence is golden.\n" );

	$file = $dir . '/db-' . gmdate( 'Ymd-His' ) . '-' . wp_generate_password( 20, false ) . '.sql.gz';
	$gz   = gzopen( $file, 'wb6' );
	if ( ! $gz ) {
		return site_ops_monitor_fail( 'no se pudo escribir el backup' );
	}
	$tables = $wpdb->get_col( $wpdb->prepare( 'SHOW TABLES LIKE %s', $wpdb->esc_like( $wpdb->prefix ) . '%' ) );
	$rows   = 0;
	gzwrite( $gz, "SET NAMES utf8mb4;\nSET foreign_key_checks = 0;\n" );
	foreach ( $tables as $table ) {
		$create = $wpdb->get_row( "SHOW CREATE TABLE `$table`", ARRAY_N ); // phpcs:ignore WordPress.DB.PreparedSQL -- table names from SHOW TABLES
		gzwrite( $gz, "\nDROP TABLE IF EXISTS `$table`;\n{$create[1]};\n" );
		for ( $offset = 0; ; $offset += 500 ) {
			$chunk = $wpdb->get_results( "SELECT * FROM `$table` LIMIT $offset, 500", ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL
			if ( ! $chunk ) {
				break;
			}
			foreach ( $chunk as $row ) {
				$values = array();
				foreach ( $row as $value ) {
					// mysqli escaping directly: esc_sql() rewrites "%" into placeholders.
					$values[] = null === $value ? 'NULL' : "'" . mysqli_real_escape_string( $wpdb->dbh, $value ) . "'";
				}
				gzwrite( $gz, "INSERT INTO `$table` VALUES (" . implode( ',', $values ) . ");\n" );
				++$rows;
			}
		}
	}
	gzclose( $gz );
	if ( $wpdb->last_error ) {
		return site_ops_monitor_fail( 'error de base durante el backup: ' . $wpdb->last_error );
	}

	$backups = glob( "$dir/db-*.sql.gz" );
	sort( $backups );
	foreach ( array_slice( $backups, 0, -3 ) as $old ) {
		unlink( $old );
	}
	return array(
		'ok'     => true,
		'file'   => basename( $file ),
		'bytes'  => filesize( $file ),
		'tables' => count( $tables ),
		'rows'   => $rows,
	);
}

// ---------------------------------------------------------------- block_upgrade

/**
 * Denies /wp-content/upgrade/ over HTTP. WordPress writes there through the filesystem, so updates keep working.
 * Goes at the top of the root .htaccess: below the WordPress block a missing directory is rewritten to index.php first.
 * ponytail: assumes wp-content sits under the .htaccess directory; custom WP_CONTENT_DIR layouts need a server-level rule.
 */
function site_ops_monitor_job_block_upgrade( $params ) {
	site_ops_monitor_load_admin();
	if ( ! got_mod_rewrite() ) {
		return site_ops_monitor_fail( 'el servidor no usa .htaccess con mod_rewrite (¿nginx?): bloquear /wp-content/upgrade/ en el servidor' );
	}
	$writable = site_ops_monitor_can_write();
	if ( true !== $writable ) {
		return site_ops_monitor_fail( $writable );
	}
	$file    = get_home_path() . '.htaccess';
	$current = file_exists( $file ) ? file_get_contents( $file ) : '';
	if ( false === $current ) {
		return site_ops_monitor_fail( 'no se pudo leer .htaccess' );
	}
	if ( file_exists( $file ) && ! file_exists( $file . '.siteops-bak' ) ) {
		copy( $file, $file . '.siteops-bak' );
	}
	$block = "# BEGIN Site Ops Monitor\n<IfModule mod_rewrite.c>\nRewriteEngine On\nRewriteRule ^wp-content/upgrade/ - [F,L]\n</IfModule>\n# END Site Ops Monitor\n\n";
	$rest  = preg_replace( '/# BEGIN Site Ops Monitor.*?# END Site Ops Monitor\n*/s', '', $current );
	if ( false === file_put_contents( $file, $block . $rest, LOCK_EX ) ) {
		return site_ops_monitor_fail( 'no se pudo escribir .htaccess' );
	}
	return array(
		'ok'   => true,
		'file' => $file,
	);
}

// ---------------------------------------------------------------- core_update_minor

function site_ops_monitor_branch( $version ) {
	return implode( '.', array_slice( explode( '.', $version ), 0, 2 ) );
}

function site_ops_monitor_installed_core_version() {
	$read = function () {
		include ABSPATH . WPINC . '/version.php';
		return $wp_version;
	};
	return $read();
}

/** Same branch only: 6.9.4 → 6.9.11, never 6.9 → 7.1. */
function site_ops_monitor_job_core_update_minor( $params ) {
	site_ops_monitor_load_admin();
	$from    = site_ops_monitor_installed_core_version();
	$version = isset( $params['version'] ) ? (string) $params['version'] : '';
	if ( isset( $params['from'] ) && $params['from'] !== $from ) {
		return site_ops_monitor_fail( "el sitio está en $from, el job se aprobó desde {$params['from']}" );
	}
	if ( site_ops_monitor_branch( $version ) !== site_ops_monitor_branch( $from ) || version_compare( $version, $from, '<=' ) ) {
		return site_ops_monitor_fail( "$from → $version no es un update de la misma rama" );
	}
	$writable = site_ops_monitor_can_write();
	if ( true !== $writable ) {
		return site_ops_monitor_fail( $writable );
	}

	$offer = null;
	for ( $attempt = 0; $attempt < 2 && ! $offer; $attempt++ ) {
		if ( $attempt ) {
			wp_version_check( array(), true );
		}
		$t = get_site_transient( 'update_core' );
		foreach ( ( is_object( $t ) && ! empty( $t->updates ) ) ? $t->updates : array() as $u ) {
			if ( isset( $u->current ) && $u->current === $version && ( ! $offer || $u->locale === get_locale() ) ) {
				$offer = $u;
			}
		}
	}
	if ( ! $offer ) {
		return site_ops_monitor_fail( "WordPress.org no ofrece $version para este sitio" );
	}

	$skin     = new Automatic_Upgrader_Skin();
	$upgrader = new Core_Upgrader( $skin );
	$result   = $upgrader->upgrade( $offer );
	$to       = site_ops_monitor_installed_core_version();
	if ( is_wp_error( $result ) || ! $result || $to !== $version ) {
		return site_ops_monitor_fail(
			is_wp_error( $result ) ? $result->get_error_code() . ': ' . $result->get_error_message() : "el core quedó en $to",
			array( 'messages' => $skin->get_upgrade_messages() )
		);
	}
	return array(
		'ok'   => true,
		'from' => $from,
		'to'   => $to,
	);
}

// ---------------------------------------------------------------- plugin_update

function site_ops_monitor_job_plugin_update( $params ) {
	site_ops_monitor_load_admin();
	$file    = isset( $params['file'] ) ? (string) $params['file'] : '';
	$version = isset( $params['version'] ) ? (string) $params['version'] : '';
	$plugins = get_plugins();
	if ( ! isset( $plugins[ $file ] ) ) {
		return site_ops_monitor_fail( "plugin $file no instalado" );
	}
	if ( plugin_basename( dirname( __FILE__ ) . '/site-ops-monitor.php' ) === $file ) {
		return site_ops_monitor_fail( 'el plugin no se actualiza a sí mismo por este canal' );
	}
	$from = $plugins[ $file ]['Version'];
	if ( isset( $params['from'] ) && $params['from'] !== $from ) {
		return site_ops_monitor_fail( "el plugin está en $from, el job se aprobó desde {$params['from']}" );
	}
	$writable = site_ops_monitor_can_write();
	if ( true !== $writable ) {
		return site_ops_monitor_fail( $writable );
	}
	$t = get_site_transient( 'update_plugins' );
	if ( ! isset( $t->response[ $file ]->new_version ) || $t->response[ $file ]->new_version !== $version ) {
		wp_update_plugins();
		$t = get_site_transient( 'update_plugins' );
	}
	if ( ! isset( $t->response[ $file ]->new_version ) || $t->response[ $file ]->new_version !== $version ) {
		return site_ops_monitor_fail( "la versión ofrecida ya no es $version" );
	}

	$was_active = is_plugin_active( $file );
	$skin       = new Automatic_Upgrader_Skin();
	$result     = ( new Plugin_Upgrader( $skin ) )->upgrade( $file );
	// Outside cron the upgrader deactivates the plugin and expects a browser to reactivate it.
	if ( $was_active && ! is_plugin_active( $file ) ) {
		activate_plugin( $file, '', false, true );
	}
	wp_clean_plugins_cache();
	$data = get_plugin_data( WP_PLUGIN_DIR . '/' . $file, false, false );
	if ( is_wp_error( $result ) || ! $result || $data['Version'] !== $version ) {
		return site_ops_monitor_fail(
			is_wp_error( $result ) ? $result->get_error_code() . ': ' . $result->get_error_message() : "el plugin quedó en {$data['Version']}",
			array( 'messages' => $skin->get_upgrade_messages() )
		);
	}
	return array(
		'ok'     => true,
		'file'   => $file,
		'from'   => $from,
		'to'     => $data['Version'],
		'active' => is_plugin_active( $file ),
	);
}

// ---------------------------------------------------------------- verify

/** Core checksums, administrators not in the approved snapshot, PHP files in uploads/. */
function site_ops_monitor_job_verify( $params ) {
	site_ops_monitor_load_admin();
	$version   = site_ops_monitor_installed_core_version();
	$checksums = get_core_checksums( $version, get_locale() );
	if ( ! $checksums && 'en_US' !== get_locale() ) {
		$checksums = get_core_checksums( $version, 'en_US' );
	}
	if ( ! is_array( $checksums ) ) {
		return site_ops_monitor_fail( "no se pudieron leer los checksums de $version" );
	}
	$modified = array();
	$missing  = array();
	foreach ( $checksums as $path => $md5 ) {
		if ( 0 === strpos( $path, 'wp-content/' ) ) {
			continue; // default themes/plugins can legitimately differ or be deleted
		}
		if ( ! file_exists( ABSPATH . $path ) ) {
			$missing[] = $path;
		} elseif ( md5_file( ABSPATH . $path ) !== $md5 ) {
			$modified[] = $path;
		}
	}

	$expected   = isset( $params['admins'] ) ? (array) $params['admins'] : array();
	$new_admins = array_values( array_diff( site_ops_monitor_admin_logins(), $expected ) );

	$uploads_php = array();
	$uploads     = wp_upload_dir( null, false );
	if ( is_dir( $uploads['basedir'] ) ) {
		$it = new RecursiveIteratorIterator( new RecursiveDirectoryIterator( $uploads['basedir'], FilesystemIterator::SKIP_DOTS ) );
		foreach ( $it as $f ) {
			$name = $f->getFilename();
			if ( ! preg_match( '/\.(php\d?|phtml|phar)$/i', $name ) ) {
				continue;
			}
			// ponytail: "index.php" under 200 bytes is treated as the usual "silence is golden" stub.
			if ( 'index.php' === strtolower( $name ) && $f->getSize() < 200 ) {
				continue;
			}
			$uploads_php[] = substr( $f->getPathname(), strlen( $uploads['basedir'] ) );
			if ( count( $uploads_php ) >= 50 ) {
				break;
			}
		}
	}

	$ok = ! $modified && ! $missing && ! $new_admins && ! $uploads_php;
	return array(
		'ok'          => $ok,
		'version'     => $version,
		'modified'    => array_slice( $modified, 0, 50 ),
		'missing'     => array_slice( $missing, 0, 50 ),
		'new_admins'  => $new_admins,
		'uploads_php' => $uploads_php,
	) + ( $ok ? array() : array( 'error' => 'la verificación encontró diferencias' ) );
}
