<?php
/**
 * Plugin Name:       Site Status Reporter
 * Description:       Read-only, key-protected endpoint that reports WordPress core, plugin and theme update status to your Site Monitor app. Can also host the online Site Monitor dashboard (admins only).
 * Version:           1.1.1
 * Requires at least: 5.6
 * Requires PHP:      7.2
 * License:           GPL-2.0-or-later
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'SSR_VERSION', '1.1.1' );
define( 'SSR_OPTION', 'ssr_access_key' );
define( 'SSR_SNAPSHOT', 'ssr_hub_snapshot' );
define( 'SSR_NAMESPACE', 'site-status/v1' );
define( 'SSR_VIEW_OPTION', 'ssr_view_key' );
define( 'SSR_REPO', 'chrisgribbs/site-monitor' );

require_once __DIR__ . '/updater.php';

/**
 * Return the site's access key, creating one if it does not exist yet.
 */
function ssr_get_key() {
	$key = get_option( SSR_OPTION );
	if ( ! $key ) {
		$key = wp_generate_password( 40, false, false );
		update_option( SSR_OPTION, $key, false );
	}
	return $key;
}
register_activation_hook( __FILE__, 'ssr_get_key' );

/**
 * Read-only key for the web dashboard: it can view the snapshot, nothing else.
 */
function ssr_get_view_key() {
	$key = get_option( SSR_VIEW_OPTION );
	if ( ! $key ) {
		$key = wp_generate_password( 40, false, false );
		update_option( SSR_VIEW_OPTION, $key, false );
	}
	return $key;
}

function ssr_uninstall() {
	delete_option( SSR_OPTION );
	delete_option( SSR_SNAPSHOT );
	delete_option( SSR_VIEW_OPTION );
}
register_uninstall_hook( __FILE__, 'ssr_uninstall' );

/* Let a browser dashboard send the key in a custom header from another origin. */
add_filter(
	'rest_allowed_cors_headers',
	function ( $headers ) {
		$headers[] = 'X-SSR-Key';
		return $headers;
	}
);

add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			SSR_NAMESPACE,
			'/report',
			array(
				'methods'             => 'GET',
				'callback'            => 'ssr_report',
				'permission_callback' => 'ssr_check_key',
			)
		);
		register_rest_route(
			SSR_NAMESPACE,
			'/snapshot',
			array(
				'methods'             => 'POST',
				'callback'            => 'ssr_store_snapshot',
				'permission_callback' => 'ssr_check_key',
			)
		);
		register_rest_route(
			SSR_NAMESPACE,
			'/snapshot',
			array(
				'methods'             => 'GET',
				'callback'            => 'ssr_get_snapshot',
				'permission_callback' => 'ssr_check_view_key',
			)
		);
	}
);

function ssr_check_key( WP_REST_Request $request ) {
	$expected = get_option( SSR_OPTION );
	$given    = $request->get_header( 'x-ssr-key' );
	if ( ! $given ) {
		$given = $request->get_param( 'key' );
	}
	if ( ! $expected || ! is_string( $given ) || '' === $given || ! hash_equals( $expected, $given ) ) {
		return new WP_Error( 'ssr_forbidden', 'Invalid or missing key.', array( 'status' => 401 ) );
	}
	return true;
}

function ssr_check_view_key( WP_REST_Request $request ) {
	$given = $request->get_header( 'x-ssr-key' );
	$view  = get_option( SSR_VIEW_OPTION );
	if ( $view && is_string( $given ) && '' !== $given && hash_equals( $view, $given ) ) {
		return true;
	}
	return ssr_check_key( $request );
}

function ssr_get_snapshot() {
	$snap     = get_option( SSR_SNAPSHOT );
	$response = new WP_REST_Response( $snap ? json_decode( $snap, true ) : null, $snap ? 200 : 404 );
	$response->header( 'Cache-Control', 'no-store, max-age=0' );
	return $response;
}

/* Stores the summary the Windows app sends. Shown only on the admin page below. */
function ssr_store_snapshot( WP_REST_Request $request ) {
	$body = $request->get_body();
	if ( strlen( $body ) > 2 * MB_IN_BYTES ) {
		return new WP_Error( 'ssr_too_big', 'Snapshot too large.', array( 'status' => 413 ) );
	}
	$data = json_decode( $body, true );
	if ( ! is_array( $data ) || ! isset( $data['sites'] ) || ! is_array( $data['sites'] ) ) {
		return new WP_Error( 'ssr_bad', 'Invalid snapshot.', array( 'status' => 400 ) );
	}
	$data['received'] = time() * 1000;
	update_option( SSR_SNAPSHOT, wp_json_encode( $data ), false );
	return new WP_REST_Response( array( 'ok' => true ), 200 );
}

/**
 * Can people log in through xmlrpc.php? False when it's switched off by the core
 * xmlrpc_enabled filter or Wordfence Login Security's "Disable XML-RPC authentication".
 */
function ssr_xmlrpc_auth_enabled() {
	if ( ! apply_filters( 'xmlrpc_enabled', true ) ) {
		return false;
	}
	$cls = '\\WordfenceLS\\Controller_Settings';
	if ( class_exists( $cls ) && defined( $cls . '::OPTION_DISABLE_XMLRPC_AUTH' ) && method_exists( $cls, 'shared' ) ) {
		try {
			$settings = call_user_func( array( $cls, 'shared' ) );
			if ( is_object( $settings ) && method_exists( $settings, 'get_bool' ) && $settings->get_bool( constant( $cls . '::OPTION_DISABLE_XMLRPC_AUTH' ) ) ) {
				return false;
			}
		} catch ( \Throwable $e ) {
			return true;
		}
	}
	return true;
}

function ssr_report() {
	require_once ABSPATH . 'wp-admin/includes/plugin.php';
	require_once ABSPATH . 'wp-admin/includes/update.php';
	require_once ABSPATH . WPINC . '/update.php';

	// Refresh WordPress.org update data if it is older than 6 hours.
	$stale = 6 * HOUR_IN_SECONDS;

	$core_t = get_site_transient( 'update_core' );
	if ( empty( $core_t->last_checked ) || time() - $core_t->last_checked > $stale ) {
		wp_version_check();
	}
	$plug_t = get_site_transient( 'update_plugins' );
	if ( empty( $plug_t->last_checked ) || time() - $plug_t->last_checked > $stale ) {
		wp_update_plugins();
		$plug_t = get_site_transient( 'update_plugins' );
	}
	$theme_t = get_site_transient( 'update_themes' );
	if ( empty( $theme_t->last_checked ) || time() - $theme_t->last_checked > $stale ) {
		wp_update_themes();
		$theme_t = get_site_transient( 'update_themes' );
	}

	// Core.
	$core_update = null;
	$updates     = get_core_updates();
	if ( is_array( $updates ) ) {
		foreach ( $updates as $u ) {
			if ( isset( $u->response ) && 'upgrade' === $u->response ) {
				$core_update = $u->current;
				break;
			}
		}
	}

	// Plugins.
	$active = (array) get_option( 'active_plugins', array() );
	if ( is_multisite() ) {
		$active = array_merge( $active, array_keys( (array) get_site_option( 'active_sitewide_plugins', array() ) ) );
	}
	$plugins = array();
	foreach ( get_plugins() as $file => $p ) {
		$new       = isset( $plug_t->response[ $file ]->new_version ) ? $plug_t->response[ $file ]->new_version : null;
		$plugins[] = array(
			'name'    => $p['Name'],
			'version' => $p['Version'],
			'active'  => in_array( $file, $active, true ),
			'update'  => $new,
		);
	}

	// Themes.
	$themes     = array();
	$stylesheet = get_stylesheet();
	$template   = get_template();
	foreach ( wp_get_themes() as $slug => $t ) {
		$new      = isset( $theme_t->response[ $slug ]['new_version'] ) ? $theme_t->response[ $slug ]['new_version'] : null;
		$themes[] = array(
			'name'    => $t->get( 'Name' ),
			'version' => $t->get( 'Version' ),
			'active'  => ( $slug === $stylesheet || $slug === $template ),
			'update'  => $new,
		);
	}

	$data = array(
		'reporter'         => SSR_VERSION,
		'site'             => array(
			'name' => get_bloginfo( 'name' ),
			'url'  => home_url(),
		),
		'wordpress'        => array(
			'version' => get_bloginfo( 'version' ),
			'update'  => $core_update,
		),
		'php'              => PHP_VERSION,
		'plugins'          => $plugins,
		'themes'           => $themes,
		'wordfence_active' => is_plugin_active( 'wordfence/wordfence.php' ),
		'xmlrpc_auth'      => ssr_xmlrpc_auth_enabled(),
		'admin_url'        => admin_url( 'update-core.php' ),
		'last_checked'     => isset( $plug_t->last_checked ) ? (int) $plug_t->last_checked : null,
		'generated'        => time(),
	);

	$response = new WP_REST_Response( $data, 200 );
	$response->header( 'Cache-Control', 'no-store, max-age=0' );
	return $response;
}

/* Admin pages. */
add_action(
	'admin_menu',
	function () {
		add_management_page( 'Site Status Reporter', 'Site Status Reporter', 'manage_options', 'site-status-reporter', 'ssr_admin_page' );
		if ( get_option( SSR_SNAPSHOT ) ) {
			add_menu_page( 'Site Monitor', 'Site Monitor', 'manage_options', 'site-monitor', 'ssr_monitor_page', 'dashicons-chart-line', 3 );
		}
	}
);

add_action(
	'admin_enqueue_scripts',
	function ( $hook ) {
		if ( 'toplevel_page_site-monitor' !== $hook ) {
			return;
		}
		$base = plugin_dir_url( __FILE__ ) . 'assets/';
		wp_enqueue_style( 'ssr-dashboard', $base . 'dashboard.css', array(), SSR_VERSION );
		wp_add_inline_style( 'ssr-dashboard', '#wpcontent{padding-left:0}#wpbody-content{padding-bottom:0}#ssr-root{min-height:calc(100vh - 32px)}.smd .wrap{padding-top:28px}#wpfooter{display:none}' );
		wp_enqueue_script( 'ssr-issues', $base . 'issues.js', array(), SSR_VERSION, true );
		wp_enqueue_script( 'ssr-dashboard', $base . 'dashboard.js', array( 'ssr-issues' ), SSR_VERSION, true );
		$snap = get_option( SSR_SNAPSHOT );
		wp_add_inline_script(
			'ssr-dashboard',
			'(function(){var s=' . ( $snap ? $snap : 'null' ) . ';var r=document.getElementById("ssr-root");if(!r||!s)return;'
			. 'function d(){var age=Date.now()-(s.received||s.generated);var stale=age>3*60*1000*(s.intervalMin||5);'
			. 'SMDash.render(r,s,{subtitle:"Sent from the Site Monitor app "+SMDash.ago(s.received||s.generated)+" · page reloads every 5 min",liveOff:stale,'
			. 'notices:stale?[{text:"No update from the Site Monitor app for "+SMDash.ago(s.received||s.generated).replace(" ago","")+". The PC running it may be off or asleep, so this view may be out of date.",kind:"info"}]:[]});}'
			. 'd();setInterval(d,60000);setTimeout(function(){location.reload();},300000);})();'
		);
	}
);

function ssr_monitor_page() {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	echo '<div id="ssr-root"></div>';
}

add_filter(
	'plugin_action_links_' . plugin_basename( __FILE__ ),
	function ( $links ) {
		array_unshift( $links, '<a href="' . esc_url( admin_url( 'tools.php?page=site-status-reporter' ) ) . '">Show key</a>' );
		return $links;
	}
);

function ssr_admin_page() {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	if ( isset( $_POST['ssr_regen'] ) && check_admin_referer( 'ssr_regen' ) ) {
		update_option( SSR_OPTION, wp_generate_password( 40, false, false ), false );
		echo '<div class="notice notice-success"><p>New key generated. Paste it into the Site Monitor app.</p></div>';
	}
	if ( isset( $_POST['ssr_regen_view'] ) && check_admin_referer( 'ssr_regen' ) ) {
		update_option( SSR_VIEW_OPTION, wp_generate_password( 40, false, false ), false );
		echo '<div class="notice notice-success"><p>New view key generated.</p></div>';
	}
	$key      = ssr_get_key();
	$endpoint = rest_url( SSR_NAMESPACE . '/report' );
	?>
	<div class="wrap">
		<h1>Site Status Reporter</h1>
		<p>Paste this key into the Site Monitor app (Settings) for this site. Keep it private.</p>
		<table class="form-table" role="presentation">
			<tr>
				<th scope="row">Access key</th>
				<td><input type="text" class="regular-text code" readonly value="<?php echo esc_attr( $key ); ?>" onclick="this.select()"></td>
			</tr>
			<tr>
				<th scope="row">Endpoint</th>
				<td><code><?php echo esc_html( $endpoint ); ?></code></td>
			</tr>
			<tr>
				<th scope="row">Online dashboard</th>
				<td><?php echo get_option( SSR_SNAPSHOT ) ? '<a href="' . esc_url( admin_url( 'admin.php?page=site-monitor' ) ) . '">Open Site Monitor</a>' : 'Not in use on this site. Choose this site as the “Online dashboard site” in the app to turn it on.'; ?></td>
			</tr>
			<?php if ( get_option( SSR_SNAPSHOT ) ) : ?>
			<tr>
				<th scope="row">View key (web page)</th>
				<td><input type="text" class="regular-text code" readonly value="<?php echo esc_attr( ssr_get_view_key() ); ?>" onclick="this.select()">
				<p class="description">Read-only key for the Site Monitor web page. It can view the dashboard but cannot change anything.</p></td>
			</tr>
			<?php endif; ?>
		</table>
		<form method="post">
			<?php wp_nonce_field( 'ssr_regen' ); ?>
			<p><input type="submit" name="ssr_regen" class="button" value="Generate new key" onclick="return confirm('Generate a new key? The old one will stop working.');">
			<?php if ( get_option( SSR_SNAPSHOT ) ) : ?> <input type="submit" name="ssr_regen_view" class="button" value="Generate new view key" onclick="return confirm('Generate a new view key? The web page will need the new one.');"><?php endif; ?></p>
		</form>
	</div>
	<?php
}
