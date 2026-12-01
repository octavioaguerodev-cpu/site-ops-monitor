<?php
/**
 * Solo lab (wp-b): simula que la versión de PHP elegida en el cPanel falso rompe el sitio.
 * Con ea-php99 la web responde 500; el CLI sigue andando para poder inspeccionar.
 */
if ( 'cli' !== PHP_SAPI && is_readable( '/cpanel-state/php-version' ) && 'ea-php99' === trim( file_get_contents( '/cpanel-state/php-version' ) ) ) {
	http_response_code( 500 );
	exit( 'PHP roto (simulado)' );
}
