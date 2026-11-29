package com.abdullah.msal2.system.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.nimbusds.jose.jwk.Curve;
import com.nimbusds.jose.jwk.JWKMatcher;
import com.nimbusds.jose.jwk.JWKSelector;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.gen.ECKeyGenerator;
import com.nimbusds.jose.jwk.source.JWKSource;
import com.nimbusds.jose.proc.SecurityContext;
import com.sun.net.httpserver.HttpServer;

/**
 * Supabase's public keys are fetched once and kept, not every 5 minutes on a request
 * ({@link SecurityConfig#jwkSource}). A local server stands in for Supabase.
 */
class JwkSourceTest {

	private HttpServer server;
	private final AtomicInteger fetches = new AtomicInteger();
	private String keys;

	@BeforeEach
	void start() throws Exception {
		keys = new JWKSet(new ECKeyGenerator(Curve.P_256).keyID("k1").generate().toPublicJWK()).toString();
		server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
		server.createContext("/jwks.json", exchange -> {
			fetches.incrementAndGet();
			byte[] body = keys.getBytes(StandardCharsets.UTF_8);
			exchange.getResponseHeaders().add("Content-Type", "application/json");
			exchange.sendResponseHeaders(200, body.length);
			exchange.getResponseBody().write(body);
			exchange.close();
		});
		server.start();
	}

	@AfterEach
	void stop() {
		server.stop(0);
	}

	@Test
	void theKeysAreFetchedOnceForManyRequests() throws Exception {
		JWKSource<SecurityContext> source = SecurityConfig
				.jwkSource("http://127.0.0.1:" + server.getAddress().getPort() + "/jwks.json");
		JWKSelector k1 = new JWKSelector(new JWKMatcher.Builder().keyID("k1").build());

		for (int i = 0; i < 20; i++) {
			assertThat(source.get(k1, null)).hasSize(1);
		}
		assertThat(fetches.get()).isEqualTo(1);
	}
}
