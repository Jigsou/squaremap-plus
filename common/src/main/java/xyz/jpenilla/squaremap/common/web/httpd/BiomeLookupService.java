package xyz.jpenilla.squaremap.common.web.httpd;

import io.undertow.server.HttpServerExchange;
import io.undertow.util.Headers;
import java.util.Collections;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;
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
    private static final long BIOME_TIMEOUT_MS = 250L;

    private final ThreadPoolExecutor lookupPool = createLookupPool();
    private final ConcurrentHashMap<String, long[]> rateByIp = new ConcurrentHashMap<>();
    private final Map<String, String> cache = Collections.synchronizedMap(
        new LinkedHashMap<>(256, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(final Map.Entry<String, String> eldest) {
                return this.size() > CACHE_MAX;
            }
        }
    );

    private static ThreadPoolExecutor createLookupPool() {
        final AtomicInteger counter = new AtomicInteger();
        final ThreadPoolExecutor pool = new ThreadPoolExecutor(
            4, 4, 30L, TimeUnit.SECONDS, new ArrayBlockingQueue<>(128),
            runnable -> {
                final Thread thread = new Thread(runnable, "squaremap-biome-lookup-" + counter.incrementAndGet());
                thread.setDaemon(true);
                return thread;
            }
        );
        pool.allowCoreThreadTimeOut(true);
        return pool;
    }

    private boolean isRateLimited(final String ip) {
        final long now = System.currentTimeMillis();
        if (this.rateByIp.size() > MAX_TRACKED_IPS) {
            this.rateByIp.entrySet().removeIf(e -> now - e.getValue()[0] > RATE_WINDOW_MS);
            if (this.rateByIp.size() > MAX_TRACKED_IPS) {
                this.rateByIp.clear(); // keep memory bounded even if every address is new
            }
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
        // Counting a request is cheap and never waits, so it is done right here (once per request).
        if (this.isRateLimited(AdminAuthService.clientIp(exchange))) {
            exchange.setStatusCode(429);
            exchange.getResponseSender().send("{\"biome\":\"\"}");
            return;
        }
        if (exchange.isInIoThread()) {
            // The lookup waits for the Minecraft thread (up to 250 ms). Do that waiting on our own small pool, so
            // slow lookups can never use up the Undertow workers that also serve the map tiles.
            exchange.dispatch(
                task -> {
                    try {
                        this.lookupPool.execute(task);
                    } catch (final RejectedExecutionException e) {
                        exchange.getConnection().getWorker().execute(task); // our queue is full: use a normal worker
                    }
                },
                () -> this.lookup(exchange, access)
            );
            return;
        }
        this.lookup(exchange, access);
    }

    private void lookup(final HttpServerExchange exchange, final @Nullable ServerAccess access) {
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
                    final CompletableFuture<String> future = new CompletableFuture<>();
                    server.execute(() -> {
                        String found = "";
                        try {
                            if (level.hasChunk(x >> 4, z >> 4)) {
                                found = level.getNoiseBiome(x >> 2, 16, z >> 2).unwrapKey().map(key -> {
                                    final String raw = key.toString();
                                    final int slash = raw.lastIndexOf('/');
                                    if (slash >= 0 && raw.endsWith("]")) {
                                        return raw.substring(slash + 1, raw.length() - 1).trim();
                                    }
                                    return raw;
                                }).orElse("").replace("\"", "");
                                if (!found.isEmpty()) {
                                    this.cache.put(cacheKey, found);
                                }
                            }
                        } catch (final Exception ignored) {
                        }
                        future.complete(found);
                    });
                    String biome = "";
                    try {
                        biome = future.get(BIOME_TIMEOUT_MS, TimeUnit.MILLISECONDS);
                    } catch (final InterruptedException e) {
                        Thread.currentThread().interrupt();
                    } catch (final ExecutionException | TimeoutException ignored) {
                    }
                    exchange.setStatusCode(200);
                    exchange.getResponseSender().send("{\"biome\":\"" + biome + "\"}");
                    return;
                }
            }
        } catch (final Exception ignored) {
        }
        exchange.setStatusCode(200);
        exchange.getResponseSender().send("{\"biome\":\"\"}");
    }
}
