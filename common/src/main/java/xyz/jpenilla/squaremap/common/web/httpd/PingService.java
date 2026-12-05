package xyz.jpenilla.squaremap.common.web.httpd;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import io.undertow.server.HttpServerExchange;
import io.undertow.util.Headers;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;
import xyz.jpenilla.squaremap.common.util.Json;

final class PingService {
    private static final int MAX_PING_BODY_BYTES = 512;
    private static final long PING_TTL_MS = 12_000L;
    private static final long PING_COOLDOWN_MS = 3_000L;
    private static final int MAX_ACTIVE_PINGS = 16;
    private static final int MAX_TRACKED_IPS = 2048;
    private static final Pattern HEX_COLOR_PATTERN = Pattern.compile("^#[0-9a-fA-F]{6}$");

    private final List<Map<String, Object>> activePings = new CopyOnWriteArrayList<>();
    private final ConcurrentHashMap<String, Long> cooldownByIp = new ConcurrentHashMap<>();

    void clear() {
        this.activePings.clear();
    }

    private void prune() {
        final long now = System.currentTimeMillis();
        final long cutoff = now - PING_TTL_MS;
        this.activePings.removeIf(p -> ((Number) p.getOrDefault("time", 0L)).longValue() < cutoff);
        if (this.cooldownByIp.size() > MAX_TRACKED_IPS) {
            this.cooldownByIp.entrySet().removeIf(e -> now - e.getValue() > PING_COOLDOWN_MS);
            if (this.cooldownByIp.size() > MAX_TRACKED_IPS) {
                this.cooldownByIp.clear(); // keep memory bounded even if every address is new
            }
        }
    }

    void handleGet(final HttpServerExchange exchange, final boolean allowPings) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        exchange.getResponseHeaders().put(Headers.CACHE_CONTROL, "no-cache, no-store, must-revalidate");
        this.prune();
        final Map<String, Object> root = new LinkedHashMap<>();
        root.put("allowPings", allowPings);
        root.put("pings", allowPings ? new ArrayList<>(this.activePings) : List.of());
        exchange.setStatusCode(200);
        exchange.getResponseSender().send(Json.gson().toJson(root));
    }

    void handleAdd(final HttpServerExchange exchange, final boolean allowPings) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        if (!allowPings) {
            exchange.setStatusCode(403);
            exchange.getResponseSender().send("{\"ok\":false,\"error\":\"Pings disabled by admin\"}");
            return;
        }
        // Reject missing, chunked or oversized payloads before reading into memory
        if (!BodyLimits.checkDeclaredLength(exchange, MAX_PING_BODY_BYTES)) {
            return;
        }

        final String ip = AdminAuthService.clientIp(exchange);
        final long now = System.currentTimeMillis();
        final AtomicBoolean allowed = new AtomicBoolean(false);
        this.cooldownByIp.compute(ip, (k, last) -> {
            if (last == null || now - last >= PING_COOLDOWN_MS) {
                allowed.set(true);
                return now;
            }
            return last;
        });
        if (!allowed.get()) {
            exchange.setStatusCode(429);
            exchange.getResponseSender().send("{\"ok\":false,\"error\":\"Ping cooldown active\"}");
            return;
        }

        exchange.getRequestReceiver().receiveFullString(
            (ex, body) -> {
                if (BodyLimits.exceeds(body, MAX_PING_BODY_BYTES)) {
                    BodyLimits.sendTooLarge(ex);
                    return;
                }
                try {
                    final JsonObject obj = JsonParser.parseString(body == null ? "{}" : body).getAsJsonObject();
                    final String world = obj.has("world") ? obj.get("world").getAsString().trim() : "";
                    final int x = obj.has("x") ? obj.get("x").getAsInt() : 0;
                    final int z = obj.has("z") ? obj.get("z").getAsInt() : 0;
                    final String rawColor = obj.has("color") ? obj.get("color").getAsString().trim() : "#ff5555";
                    final String color = HEX_COLOR_PATTERN.matcher(rawColor).matches() ? rawColor : "#ff5555";
                    if (world.isEmpty() || world.length() > 64) {
                        ex.setStatusCode(400);
                        ex.getResponseSender().send("{\"ok\":false,\"error\":\"Invalid world\"}");
                        return;
                    }
                    this.prune();
                    final Map<String, Object> ping = new LinkedHashMap<>();
                    ping.put("id", UUID.randomUUID().toString().substring(0, 8));
                    ping.put("world", world);
                    ping.put("x", x);
                    ping.put("z", z);
                    ping.put("color", color);
                    ping.put("time", System.currentTimeMillis());
                    this.activePings.add(ping);
                    while (this.activePings.size() > MAX_ACTIVE_PINGS) {
                        this.activePings.remove(0);
                    }
                    ex.setStatusCode(200);
                    ex.getResponseSender().send("{\"ok\":true}");
                } catch (final Exception e) {
                    ex.setStatusCode(400);
                    ex.getResponseSender().send("{\"ok\":false,\"error\":\"Invalid JSON\"}");
                }
            },
            (ex, err) -> BodyLimits.sendTooLarge(ex),
            StandardCharsets.UTF_8
        );
    }
}
