<?php
/**
 * Plugin Name: Site Ops Monitor
 * Description: Envía el estado del sitio a un panel de operaciones y ejecuta una lista cerrada de jobs firmados por un aprobador. No es una shell.
 * Version: 0.5.0
 * Requires at least: 5.5
 * Requires PHP: 7.2
 * Author: Personal project
 *
 * Config en wp-config.php:
 *   SITE_OPS_MONITOR_URL, SITE_OPS_MONITOR_SITE_ID, SITE_OPS_MONITOR_SECRET  heartbeat (HMAC del sitio hacia el panel)
 *   SITE_OPS_MONITOR_APPROVER_KEYS  passkeys de los aprobadores ("Nombre:clave", separadas por coma; las da /approvers del Monitor). Sin esto no se ejecuta ningún job.
 * Funciona también como mu-plugin: la agenda se crea en `init`, no en la activación.
 */

defined( 'ABSPATH' ) || exit;

define( 'SITE_OPS_MONITOR_VERSION', '0.5.0' );

require_once __DIR__ . '/jobs.php';

add_action( 'init', 'site_ops_monitor_schedule' );
add_action( 'site_ops_monitor_heartbeat', 'site_ops_monitor_send' );
add_action( 'upgrader_process_complete', 'site_ops_monitor_send_soon' );
add_action( 'rest_api_init', 'site_ops_monitor_routes' );
register_deactivation_hook( __FILE__, 'site_ops_monitor_unschedule' );

function site_ops_monitor_schedule() {
	if ( ! wp_next_scheduled( 'site_ops_monitor_heartbeat' ) ) {
		wp_schedule_event( time(), 'hourly', 'site_ops_monitor_heartbeat' );
	}
}

function site_ops_monitor_unschedule() {
	wp_clear_scheduled_hook( 'site_ops_monitor_heartbeat' );
}

/** Report right after an update instead of waiting up to an hour. */
function site_ops_monitor_send_soon() {
	wp_schedule_single_event( time() + 60, 'site_ops_monitor_heartbeat', array( 'after_upgrade' ) );
}

/**
 * Public on purpose: the kick carries no data, it only makes the site call the panel now.
 * Whatever runs afterwards still needs the HMAC on the way out and the approver's passkey on each batch.
 * Kicks that land during a run collapse into one more round of that run (see site_ops_monitor_send).
 */
function site_ops_monitor_routes() {
	register_rest_route(
		'site-ops-monitor/v1',
		'/kick',
		array(
			'methods'             => 'POST',
			'permission_callback' => '__return_true',
			'callback'            => function () {
				ignore_user_abort( true ); // the panel hangs up after a few seconds; the job keeps going
				site_ops_monitor_send();
				return new WP_REST_Response( array( 'ok' => true ), 202 );
			},
		)
	);
}

/** Signed POST to the panel. Returns the decoded body and status, or WP_Error. */
function site_ops_monitor_post( $path, $data ) {
	$body = wp_json_encode( $data );
	$ts   = (string) time();
	$res  = wp_remote_post(
		trailingslashit( SITE_OPS_MONITOR_URL ) . $path,
		array(
			'timeout' => 15,
			'headers' => array(
				'Content-Type'    => 'application/json',
				'X-SiteOps-Site'      => SITE_OPS_MONITOR_SITE_ID,
				'X-SiteOps-Timestamp' => $ts,
				'X-SiteOps-Signature' => hash_hmac( 'sha256', $ts . '.' . $body, SITE_OPS_MONITOR_SECRET ),
			),
			'body'    => $body,
		)
	);
	if ( is_wp_error( $res ) ) {
		return $res;
	}
	return array(
		'code' => wp_remote_retrieve_response_code( $res ),
		'body' => json_decode( wp_remote_retrieve_body( $res ), true ),
	);
}

function site_ops_monitor_send() {
	if ( ! defined( 'SITE_OPS_MONITOR_URL' ) || ! defined( 'SITE_OPS_MONITOR_SITE_ID' ) || ! defined( 'SITE_OPS_MONITOR_SECRET' ) ) {
		return;
	}
	require_once ABSPATH . 'wp-admin/includes/class-wp-upgrader.php';
	// One run at a time (cron, kick and CLI overlap). Core's INSERT IGNORE lock; a run that died frees it after 15 min.
	if ( ! WP_Upgrader::create_lock( 'site_ops_monitor', 15 * MINUTE_IN_SECONDS ) ) {
		site_ops_monitor_again( true ); // the active run takes one more round when it ends
		return;
	}
	try {
		// The panel releases the next step as soon as a result arrives, so keep going while there is work.
		for ( $round = 0; $round < 20; $round++ ) {
			site_ops_monitor_again( false );
			$jobs = site_ops_monitor_heartbeat_once();
			if ( $jobs ) {
				site_ops_monitor_run_jobs( $jobs );
			} elseif ( ! site_ops_monitor_again() ) {
				break;
			}
		}
	} finally {
		WP_Upgrader::release_lock( 'site_ops_monitor' );
	}
}

/** Cross-process flag read/written straight from the table: the options cache would hide the other request's write. */
function site_ops_monitor_again( $set = null ) {
	global $wpdb;
	if ( true === $set ) {
		$wpdb->query( $wpdb->prepare( "INSERT IGNORE INTO {$wpdb->options} (option_name, option_value, autoload) VALUES (%s, '1', 'no')", 'site_ops_monitor_again' ) );
	} elseif ( false === $set ) {
		$wpdb->delete( $wpdb->options, array( 'option_name' => 'site_ops_monitor_again' ) );
	}
	return (bool) $wpdb->get_var( $wpdb->prepare( "SELECT 1 FROM {$wpdb->options} WHERE option_name = %s", 'site_ops_monitor_again' ) );
}

/** One heartbeat; returns the jobs the panel handed over. */
function site_ops_monitor_heartbeat_once() {
	$res = site_ops_monitor_post( 'api/heartbeat', site_ops_monitor_report() );
	update_option(
		'site_ops_monitor_last',
		array(
			'at'     => time(),
			'result' => is_wp_error( $res ) ? $res->get_error_message() : $res['code'],
		),
		false
	);
	return ( ! is_wp_error( $res ) && 200 === $res['code'] && ! empty( $res['body']['jobs'] ) ) ? $res['body']['jobs'] : array();
}

/** Update transients as WordPress keeps them; refreshed only if missing or older than a day. */
function site_ops_monitor_update_transient( $name, $check ) {
	$t = get_site_transient( $name );
	if ( ! is_object( $t ) || empty( $t->last_checked ) || time() - $t->last_checked > DAY_IN_SECONDS ) {
		call_user_func( $check );
		$t = get_site_transient( $name );
	}
	return is_object( $t ) ? $t : null;
}

function site_ops_monitor_admin_logins() {
	return get_users(
		array(
			'role'   => 'administrator',
			'fields' => 'user_login',
		)
	);
}

function site_ops_monitor_report() {
	global $wp_version;
	require_once ABSPATH . 'wp-admin/includes/plugin.php';
	require_once ABSPATH . 'wp-admin/includes/file.php';
	require_once ABSPATH . 'wp-admin/includes/class-wp-upgrader.php';

	$core         = site_ops_monitor_update_transient( 'update_core', 'wp_version_check' );
	$core_updates = array();
	if ( $core && ! empty( $core->updates ) ) {
		foreach ( $core->updates as $offer ) {
			if ( isset( $offer->current ) && version_compare( $offer->current, $wp_version, '>' ) ) {
				$core_updates[] = $offer->current;
			}
		}
	}

	$plugin_updates = site_ops_monitor_update_transient( 'update_plugins', 'wp_update_plugins' );
	$auto_plugins   = (array) get_site_option( 'auto_update_plugins', array() );
	$plugins        = array();
	foreach ( get_plugins() as $file => $data ) {
		$plugins[] = array(
			'file'        => $file,
			'name'        => $data['Name'],
			'version'     => $data['Version'],
			'active'      => is_plugin_active( $file ),
			'auto_update' => in_array( $file, $auto_plugins, true ),
			'update'      => isset( $plugin_updates->response[ $file ]->new_version ) ? $plugin_updates->response[ $file ]->new_version : null,
		);
	}

	$theme_updates = site_ops_monitor_update_transient( 'update_themes', 'wp_update_themes' );
	$themes        = array();
	foreach ( wp_get_themes() as $slug => $theme ) {
		$themes[] = array(
			'slug'    => $slug,
			'version' => $theme->get( 'Version' ),
			'active'  => get_stylesheet() === $slug || get_template() === $slug,
			'update'  => isset( $theme_updates->response[ $slug ]['new_version'] ) ? $theme_updates->response[ $slug ]['new_version'] : null,
		);
	}

	$mu_plugins = array();
	foreach ( get_mu_plugins() as $file => $data ) {
		$mu_plugins[] = array(
			'file'    => $file,
			'version' => $data['Version'],
		);
	}

	$updater = new WP_Automatic_Updater();
	$admins  = array();
	foreach ( get_users( array( 'role' => 'administrator' ) ) as $user ) {
		$admins[] = array(
			'user_login'      => $user->user_login,
			'user_registered' => $user->user_registered,
		);
	}

	return array(
		'plugin_version' => SITE_OPS_MONITOR_VERSION,
		'generated_at'   => gmdate( 'c' ),
		'home'           => home_url( '/' ),
		'siteurl'        => site_url( '/' ),
		'environment'    => wp_get_environment_type(),
		'wp'             => array(
			'version'    => $wp_version,
			'updates'    => array_values( array_unique( $core_updates ) ),
			'checked_at' => $core ? (int) $core->last_checked : null,
		),
		// PHP_SAPI tells whether this ran under the web PHP or a CLI cron with another binary.
		'php'            => array(
			'version' => PHP_VERSION,
			'sapi'    => PHP_SAPI,
		),
		'flags'          => array(
			'disallow_file_mods'         => defined( 'DISALLOW_FILE_MODS' ) && DISALLOW_FILE_MODS,
			'automatic_updater_disabled' => defined( 'AUTOMATIC_UPDATER_DISABLED' ) && AUTOMATIC_UPDATER_DISABLED,
			'wp_auto_update_core'        => defined( 'WP_AUTO_UPDATE_CORE' ) ? WP_AUTO_UPDATE_CORE : null,
			'auto_updater_disabled'      => $updater->is_disabled(),
			'disable_wp_cron'            => defined( 'DISABLE_WP_CRON' ) && DISABLE_WP_CRON,
			'fs_method'                  => get_filesystem_method(),
			'multisite'                  => is_multisite(),
		),
		'plugins'        => $plugins,
		'themes'         => $themes,
		'mu_plugins'     => $mu_plugins,
		'admins'         => $admins,
	);
}
