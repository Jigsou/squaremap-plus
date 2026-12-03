package xyz.jpenilla.squaremap.common.web.httpd;

import io.undertow.server.HttpServerExchange;
import io.undertow.util.Headers;
import io.undertow.util.SameThreadExecutor;
import java.util.Collections;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import org.checkerframework.checker.nullness.qual.Nullable;
import xyz.jpenilla.squaremap.common.server.ServerAccess;
import xyz.jpenilla.squaremap.common.world.WorldIdentifiers;

final class BiomeLookupService {
    private static final long RATE_WINDOW_MS = 1_000L;
    private static final int MAX_REQ_PER_WINDOW = 15;
    private static final int MAX_TRACKED_IPS = 2048;
    private static final int CACHE_MAX = 2048;

    private final ConcurrentHashMap<String, long[]> rateByIp = new ConcurrentHashMap<>();
    private final Map<String, String> cache = Collections.synchronizedMap(
        new LinkedHashMap<>(256, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(final Map.Entry<String, String> eldest) {
                return this.size() > CACHE_MAX;
            }
        }
    );

    private boolean isRateLimited(final String ip) {
        final long now = System.currentTimeMillis();
        if (this.rateByIp.size() > MAX_TRACKED_IPS) {
            this.rateByIp.entrySet().removeIf(e -> now - e.getValue()[0] > RATE_WINDOW_MS);
        }
        final long[] state = this.rateByIp.compute(ip, (k, cur) -> {
            if (cur == null || now - cur[0] > RATE_WINDOW_MS) {
                return new long[]{now, 1L};
            }
            cur[1]++;
            return cur;
        });
        return state[1] > MAX_REQ_PER_WINDOW;
    }

    private static @Nullable String firstParam(final Map<String, Deque<String>> params, final String key) {
        final Deque<String> deque = params.get(key);
        return deque == null || deque.isEmpty() ? null : deque.getFirst();
    }

    void handleGet(final HttpServerExchange exchange, final @Nullable ServerAccess access) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        exchange.getResponseHeaders().put(Headers.CACHE_CONTROL, "no-cache");
        if (this.isRateLimited(AdminAuthService.clientIp(exchange))) {
            exchange.setStatusCode(429);
            exchange.getResponseSender().send("{\"biome\":\"\"}");
            return;
        }
        final Map<String, Deque<String>> params = exchange.getQueryParameters();
        final String worldParam = firstParam(params, "world");
        final String xParam = firstParam(params, "x");
        final String zParam = firstParam(params, "z");
        if (access == null || worldParam == null || xParam == null || zParam == null) {
            exchange.setStatusCode(200);
            exchange.getResponseSender().send("{\"biome\":\"\"}");
            return;
        }
        try {
            final int x = Integer.parseInt(xParam);
            final int z = Integer.parseInt(zParam);
            final String cacheKey = worldParam + ":" + (x >> 2) + ":" + (z >> 2);
            final String cached = this.cache.get(cacheKey);
            if (cached != null) {
                exchange.setStatusCode(200);
                exchange.getResponseSender().send("{\"biome\":\"" + cached + "\"}");
                return;
            }
            for (final ServerLevel level : access.levels()) {
                if (WorldIdentifiers.webName(level).equals(worldParam)) {
                    final MinecraftServer server = level.getServer();
                    // Async dispatch: never block Undertow HTTP threads waiting for the server tick
                    exchange.dispatch(SameThreadExecutor.INSTANCE, () -> server.execute(() -> {
                        String biome = "";
                        try {
                            if (level.hasChunk(x >> 4, z >> 4)) {
                                biome = level.getNoiseBiome(x >> 2, 16, z >> 2).unwrapKey().map(key -> {
                                    final String raw = key.toString();
                                    final int slash = raw.lastIndexOf('/');
                                    if (slash >= 0 && raw.endsWith("]")) {
                                        return raw.substring(slash + 1, raw.length() - 1).trim();
                                    }
                                    return raw;
                                }).orElse("").replace("\"", "");
                                if (!biome.isEmpty()) {
                                    this.cache.put(cacheKey, biome);
                                }
                            }
                        } catch (final Exception ignored) {
                        }
                        if (!exchange.isComplete()) {
                            exchange.setStatusCode(200);
                            exchange.getResponseSender().send("{\"biome\":\"" + biome + "\"}");
                        }
                    }));
                    return;
                }
            }
        } catch (final Exception ignored) {
        }
        exchange.setStatusCode(200);
        exchange.getResponseSender().send("{\"biome\":\"\"}");
    }
}
