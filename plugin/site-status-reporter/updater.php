<?php
/**
 * Self-updater: offers new versions of this plugin from the GitHub releases of
 * SSR_REPO, so they appear under Dashboard → Updates like any other plugin.
 *
 * Each release carries two assets: site-status-reporter.zip and
 * site-status-reporter.json ({"version": "x.y.z", "requires": "5.6", "notes": "..."}).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'SSR_UPDATE_CACHE', 'ssr_update_info' );

function ssr_plugin_basename() {
	return plugin_basename( dirname( __FILE__ ) . '/site-status-reporter.php' );
}

/**
 * Latest release info from GitHub, cached for 6 hours (1 hour after a failure).
 *
 * @return array|null { version, package, url, requires, notes }
 */
function ssr_remote_info( $force = false ) {
	$cached = get_site_transient( SSR_UPDATE_CACHE );
	if ( ! $force && false !== $cached ) {
		return $cached ? $cached : null;
	}
	$info = null;
	$args = array(
		'timeout' => 10,
		'headers' => array(
			'Accept'     => 'application/vnd.github+json',
			'User-Agent' => 'site-status-reporter/' . SSR_VERSION,
		),
	);
	$res = wp_remote_get( 'https://api.github.com/repos/' . SSR_REPO . '/releases/latest', $args );
	if ( ! is_wp_error( $res ) && 200 === wp_remote_retrieve_response_code( $res ) ) {
		$rel   = json_decode( wp_remote_retrieve_body( $res ), true );
		$zip   = null;
		$jsonu = null;
		foreach ( (array) ( isset( $rel['assets'] ) ? $rel['assets'] : array() ) as $a ) {
			if ( 'site-status-reporter.zip' === $a['name'] ) {
				$zip = $a['browser_download_url'];
			} elseif ( 'site-status-reporter.json' === $a['name'] ) {
				$jsonu = $a['browser_download_url'];
			}
		}
		if ( $zip && $jsonu ) {
			$meta = wp_remote_get( $jsonu, array( 'timeout' => 10 ) );
			if ( ! is_wp_error( $meta ) && 200 === wp_remote_retrieve_response_code( $meta ) ) {
				$m = json_decode( wp_remote_retrieve_body( $meta ), true );
				if ( is_array( $m ) && ! empty( $m['version'] ) ) {
					$info = array(
						'version'  => (string) $m['version'],
						'package'  => $zip,
						'url'      => isset( $rel['html_url'] ) ? $rel['html_url'] : 'https://github.com/' . SSR_REPO,
						'requires' => isset( $m['requires'] ) ? (string) $m['requires'] : '5.6',
						'notes'    => isset( $m['notes'] ) ? (string) $m['notes'] : ( isset( $rel['body'] ) ? (string) $rel['body'] : '' ),
					);
				}
			}
		}
	}
	set_site_transient( SSR_UPDATE_CACHE, $info ? $info : 0, $info ? 6 * HOUR_IN_SECONDS : HOUR_IN_SECONDS );
	return $info;
}

add_filter(
	'pre_set_site_transient_update_plugins',
	function ( $transient ) {
		if ( ! is_object( $transient ) ) {
			return $transient;
		}
		$info = ssr_remote_info();
		$file = ssr_plugin_basename();
		$item = (object) array(
			'slug'        => 'site-status-reporter',
			'plugin'      => $file,
			'new_version' => $info ? $info['version'] : SSR_VERSION,
			'url'         => $info ? $info['url'] : 'https://github.com/' . SSR_REPO,
			'package'     => $info ? $info['package'] : '',
		);
		if ( $info && version_compare( $info['version'], SSR_VERSION, '>' ) ) {
			$transient->response[ $file ] = $item;
		} else {
			if ( ! isset( $transient->no_update ) ) {
				$transient->no_update = array();
			}
			$transient->no_update[ $file ] = $item;
		}
		return $transient;
	}
);

/* "View details" box in the Plugins screen. */
add_filter(
	'plugins_api',
	function ( $result, $action, $args ) {
		if ( 'plugin_information' !== $action || empty( $args->slug ) || 'site-status-reporter' !== $args->slug ) {
			return $result;
		}
		$info = ssr_remote_info();
		return (object) array(
			'name'          => 'Site Status Reporter',
			'slug'          => 'site-status-reporter',
			'version'       => $info ? $info['version'] : SSR_VERSION,
			'requires'      => $info ? $info['requires'] : '5.6',
			'homepage'      => 'https://github.com/' . SSR_REPO,
			'download_link' => $info ? $info['package'] : '',
			'sections'      => array(
				'description' => 'Reports update status to the Site Monitor app and can host its online dashboard.',
				'changelog'   => $info ? wpautop( esc_html( $info['notes'] ) ) : '',
			),
		);
	},
	10,
	3
);

/* After an update, drop the cache so the next check is fresh. */
add_action(
	'upgrader_process_complete',
	function () {
		delete_site_transient( SSR_UPDATE_CACHE );
	}
);
