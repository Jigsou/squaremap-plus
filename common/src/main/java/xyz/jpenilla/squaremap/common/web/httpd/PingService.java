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
import java.util.regex.Pattern;
import xyz.jpenilla.squaremap.common.util.Json;

final class PingService {
    private static final int MAX_PING_BODY_BYTES = 512;
    private static final long PING_TTL_MS = 12_000L;
    private static final long PING_COOLDOWN_MS = 3_000L;
    private static final int MAX_ACTIVE_PINGS = 16;
    private static final Pattern HEX_COLOR_PATTERN = Pattern.compile("^#[0-9a-fA-F]{6}$");

    private final List<Map<String, Object>> activePings = new CopyOnWriteArrayList<>();
    private final ConcurrentHashMap<String, Long> cooldownByIp = new ConcurrentHashMap<>();

    void clear() {
        this.activePings.clear();
    }

    private void prune() {
        final long cutoff = System.currentTimeMillis() - PING_TTL_MS;
        this.activePings.removeIf(p -> ((Number) p.getOrDefault("time", 0L)).longValue() < cutoff);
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
        final String ip = AdminAuthService.clientIp(exchange);
        final long now = System.currentTimeMillis();
        final Long lastPing = this.cooldownByIp.get(ip);
        if (lastPing != null && now - lastPing < PING_COOLDOWN_MS) {
            exchange.setStatusCode(429);
            exchange.getResponseSender().send("{\"ok\":false,\"error\":\"Ping cooldown active\"}");
            return;
        }
        exchange.getRequestReceiver().receiveFullString((ex, body) -> {
            if (body != null && body.length() > MAX_PING_BODY_BYTES) {
                ex.setStatusCode(413);
                ex.getResponseSender().send("{\"ok\":false,\"error\":\"Payload too large\"}");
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
                this.cooldownByIp.put(ip, System.currentTimeMillis());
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
        }, StandardCharsets.UTF_8);
    }
}
