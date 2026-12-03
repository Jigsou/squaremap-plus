package xyz.jpenilla.squaremap.common.web.httpd;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import io.undertow.server.HttpServerExchange;
import io.undertow.util.Headers;
import io.undertow.util.Methods;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import org.checkerframework.checker.nullness.qual.Nullable;
import xyz.jpenilla.squaremap.common.Logging;
import xyz.jpenilla.squaremap.common.SquaremapDirectories;
import xyz.jpenilla.squaremap.common.server.ServerAccess;
import xyz.jpenilla.squaremap.common.util.Json;
import xyz.jpenilla.squaremap.common.web.ChatLogPublisher;
import xyz.jpenilla.squaremap.common.world.WorldIdentifiers;

public final class AdminWaypointsHandler {
    private static final String DEFAULT_PASSWORD = "changeme";
    private static final long PING_TTL_MS = 12_000L;
    private static final int MAX_ACTIVE_PINGS = 16;

    private static volatile boolean hideSneaking = true;
    private static volatile boolean allowPings = true;
    private static volatile @Nullable ServerAccess serverAccess;

    private final Path passwordFile;
    private final Path settingsFile;
    private final Path waypointsFile;
    private final Path zonesFile;
    private final List<Map<String, Object>> activePings = new CopyOnWriteArrayList<>();

    public AdminWaypointsHandler(final SquaremapDirectories directories) {
        this.passwordFile = directories.dataDirectory().resolve("admin-password.txt");
        this.settingsFile = directories.dataDirectory().resolve("admin-settings.json");
        this.waypointsFile = directories.webDirectory().resolve("tiles").resolve("waypoints.json");
        this.zonesFile = directories.webDirectory().resolve("tiles").resolve("zones.json");
        this.ensureFiles();
    }

    public static void setServerAccess(final ServerAccess access) {
        serverAccess = access;
    }

    public static boolean isHideSneaking() {
        return hideSneaking;
    }

    public static boolean isAllowPings() {
        return allowPings;
    }

    private void ensureFiles() {
        try {
            if (!Files.exists(this.passwordFile)) {
                Files.createDirectories(this.passwordFile.getParent());
                Files.writeString(this.passwordFile, DEFAULT_PASSWORD + "\n", StandardCharsets.UTF_8);
                Logging.logger().info("Created squaremap-plus admin password file at {} (default password: '{}')", this.passwordFile, DEFAULT_PASSWORD);
            }
            if (!Files.exists(this.settingsFile)) {
                Files.createDirectories(this.settingsFile.getParent());
                Files.writeString(this.settingsFile, "{\"hideSneaking\":true,\"allowPings\":true}\n", StandardCharsets.UTF_8);
                hideSneaking = true;
                allowPings = true;
            } else {
                final String raw = Files.readString(this.settingsFile, StandardCharsets.UTF_8);
                hideSneaking = !raw.contains("\"hideSneaking\":false") && !raw.contains("\"hideSneaking\": false");
                allowPings = !raw.contains("\"allowPings\":false") && !raw.contains("\"allowPings\": false");
            }
            if (!Files.exists(this.waypointsFile)) {
                Files.createDirectories(this.waypointsFile.getParent());
                Files.writeString(this.waypointsFile, "[]", StandardCharsets.UTF_8);
            }
            if (!Files.exists(this.zonesFile)) {
                Files.createDirectories(this.zonesFile.getParent());
                Files.writeString(this.zonesFile, "[]", StandardCharsets.UTF_8);
            }
        } catch (final IOException e) {
            Logging.logger().warn("Failed to initialize admin files", e);
        }
    }

    private String readPassword() {
        try {
            if (Files.exists(this.passwordFile)) {
                return Files.readString(this.passwordFile, StandardCharsets.UTF_8).trim();
            }
        } catch (final IOException e) {
            Logging.logger().warn("Failed to read admin password file", e);
        }
        return DEFAULT_PASSWORD;
    }

    private boolean isAuthorized(final HttpServerExchange exchange) {
        final String provided = exchange.getRequestHeaders().getFirst("X-Admin-Password");
        if (provided == null || provided.isEmpty()) {
            return false;
        }
        return provided.equals(this.readPassword());
    }

    public boolean handle(final HttpServerExchange exchange) {
        final String path = exchange.getRelativePath();
        if (path.equals("/api/waypoints") && exchange.getRequestMethod().equals(Methods.GET)) {
            this.handleGetJsonFile(exchange, this.waypointsFile);
            return true;
        }
        if (path.equals("/api/waypoints") && exchange.getRequestMethod().equals(Methods.POST)) {
            this.handleSaveJsonArray(exchange, this.waypointsFile, "waypoints.json");
            return true;
        }
        if (path.equals("/api/zones") && exchange.getRequestMethod().equals(Methods.GET)) {
            this.handleGetJsonFile(exchange, this.zonesFile);
            return true;
        }
        if (path.equals("/api/zones") && exchange.getRequestMethod().equals(Methods.POST)) {
            this.handleSaveJsonArray(exchange, this.zonesFile, "zones.json");
            return true;
        }
        if (path.equals("/api/pings") && exchange.getRequestMethod().equals(Methods.GET)) {
            this.handleGetPings(exchange);
            return true;
        }
        if (path.equals("/api/pings") && exchange.getRequestMethod().equals(Methods.POST)) {
            this.handleAddPing(exchange);
            return true;
        }
        if (path.equals("/api/biome") && exchange.getRequestMethod().equals(Methods.GET)) {
            this.handleGetBiome(exchange);
            return true;
        }
        if (path.equals("/api/admin/auth") && exchange.getRequestMethod().equals(Methods.POST)) {
            this.handleAuth(exchange);
            return true;
        }
        if (path.equals("/api/admin/password") && exchange.getRequestMethod().equals(Methods.POST)) {
            this.handleChangePassword(exchange);
            return true;
        }
        if (path.equals("/api/admin/settings") && exchange.getRequestMethod().equals(Methods.GET)) {
            this.handleGetSettings(exchange);
            return true;
        }
        if (path.equals("/api/admin/settings") && exchange.getRequestMethod().equals(Methods.POST)) {
            this.handleSaveSettings(exchange);
            return true;
        }
        if (path.equals("/api/admin/broadcast") && exchange.getRequestMethod().equals(Methods.POST)) {
            this.handleBroadcast(exchange);
            return true;
        }
        return false;
    }

    private void handleGetSettings(final HttpServerExchange exchange) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        exchange.getResponseHeaders().put(Headers.CACHE_CONTROL, "no-cache, no-store, must-revalidate");
        final boolean isDefault = this.readPassword().equals(DEFAULT_PASSWORD);
        exchange.setStatusCode(200);
        exchange.getResponseSender().send(
            "{\"hideSneaking\":" + hideSneaking + ",\"allowPings\":" + allowPings + ",\"isDefault\":" + isDefault + "}"
        );
    }

    private void handleSaveSettings(final HttpServerExchange exchange) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        if (!this.isAuthorized(exchange)) {
            exchange.setStatusCode(401);
            exchange.getResponseSender().send("{\"ok\":false,\"error\":\"Unauthorized\"}");
            return;
        }
        exchange.getRequestReceiver().receiveFullString((ex, body) -> {
            try {
                final String raw = body == null ? "" : body;
                if (raw.contains("\"hideSneaking\"")) {
                    hideSneaking = raw.contains("\"hideSneaking\":true") || raw.contains("\"hideSneaking\": true");
                }
                if (raw.contains("\"allowPings\"")) {
                    allowPings = raw.contains("\"allowPings\":true") || raw.contains("\"allowPings\": true");
                    if (!allowPings) {
                        this.activePings.clear();
                    }
                }
                final String json = "{\"hideSneaking\":" + hideSneaking + ",\"allowPings\":" + allowPings + "}\n";
                Files.createDirectories(this.settingsFile.getParent());
                Files.writeString(this.settingsFile, json, StandardCharsets.UTF_8);
                ex.setStatusCode(200);
                ex.getResponseSender().send("{\"ok\":true,\"hideSneaking\":" + hideSneaking + ",\"allowPings\":" + allowPings + "}");
            } catch (final IOException e) {
                Logging.logger().warn("Failed to save admin-settings.json", e);
                ex.setStatusCode(500);
                ex.getResponseSender().send("{\"ok\":false,\"error\":\"IO error\"}");
            }
        }, StandardCharsets.UTF_8);
    }

    private void handleBroadcast(final HttpServerExchange exchange) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        if (!this.isAuthorized(exchange)) {
            exchange.setStatusCode(401);
            exchange.getResponseSender().send("{\"ok\":false,\"error\":\"Unauthorized\"}");
            return;
        }
        exchange.getRequestReceiver().receiveFullString((ex, body) -> {
            final String msg = body == null ? "" : body.trim();
            if (msg.isEmpty() || msg.length() > 256) {
                ex.setStatusCode(400);
                ex.getResponseSender().send("{\"ok\":false,\"error\":\"Message must be 1-256 characters\"}");
                return;
            }
            final @Nullable ServerAccess access = serverAccess;
            if (access != null) {
                final var iter = access.levels().iterator();
                if (iter.hasNext()) {
                    final MinecraftServer server = iter.next().getServer();
                    server.execute(() -> server.getPlayerList().broadcastSystemMessage(Component.literal("[Server] " + msg), false));
                }
            }
            final @Nullable ChatLogPublisher chat = ChatLogPublisher.instance();
            if (chat != null) {
                chat.addMessage("[Server]", msg, "server");
            }
            ex.setStatusCode(200);
            ex.getResponseSender().send("{\"ok\":true}");
        }, StandardCharsets.UTF_8);
    }

    private void prunePings() {
        final long cutoff = System.currentTimeMillis() - PING_TTL_MS;
        this.activePings.removeIf(p -> ((Number) p.getOrDefault("time", 0L)).longValue() < cutoff);
    }

    private void handleGetPings(final HttpServerExchange exchange) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        exchange.getResponseHeaders().put(Headers.CACHE_CONTROL, "no-cache, no-store, must-revalidate");
        this.prunePings();
        final Map<String, Object> root = new LinkedHashMap<>();
        root.put("allowPings", allowPings);
        root.put("pings", allowPings ? new ArrayList<>(this.activePings) : List.of());
        exchange.setStatusCode(200);
        exchange.getResponseSender().send(Json.gson().toJson(root));
    }

    private void handleAddPing(final HttpServerExchange exchange) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        if (!allowPings) {
            exchange.setStatusCode(403);
            exchange.getResponseSender().send("{\"ok\":false,\"error\":\"Pings disabled by admin\"}");
            return;
        }
        exchange.getRequestReceiver().receiveFullString((ex, body) -> {
            try {
                final JsonObject obj = JsonParser.parseString(body == null ? "{}" : body).getAsJsonObject();
                final String world = obj.has("world") ? obj.get("world").getAsString() : "";
                final int x = obj.has("x") ? obj.get("x").getAsInt() : 0;
                final int z = obj.has("z") ? obj.get("z").getAsInt() : 0;
                final String color = obj.has("color") ? obj.get("color").getAsString() : "#55ff55";
                if (world.isEmpty()) {
                    ex.setStatusCode(400);
                    ex.getResponseSender().send("{\"ok\":false,\"error\":\"Missing world\"}");
                    return;
                }
                this.prunePings();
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

    private void handleGetBiome(final HttpServerExchange exchange) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        exchange.getResponseHeaders().put(Headers.CACHE_CONTROL, "no-cache");
        final Map<String, Deque<String>> params = exchange.getQueryParameters();
        final String worldParam = firstParam(params, "world");
        final String xParam = firstParam(params, "x");
        final String zParam = firstParam(params, "z");
        final @Nullable ServerAccess access = serverAccess;
        if (access == null || worldParam == null || xParam == null || zParam == null) {
            exchange.setStatusCode(200);
            exchange.getResponseSender().send("{\"biome\":\"\"}");
            return;
        }
        try {
            final int x = Integer.parseInt(xParam);
            final int z = Integer.parseInt(zParam);
            for (final ServerLevel level : access.levels()) {
                if (WorldIdentifiers.webName(level).equals(worldParam)) {
                    final String biome = level.getNoiseBiome(x >> 2, 16, z >> 2).unwrapKey().map(key -> {
                        final String raw = key.toString();
                        final int slash = raw.lastIndexOf('/');
                        if (slash >= 0 && raw.endsWith("]")) {
                            return raw.substring(slash + 1, raw.length() - 1).trim();
                        }
                        return raw;
                    }).orElse("");
                    exchange.setStatusCode(200);
                    exchange.getResponseSender().send("{\"biome\":\"" + biome.replace("\"", "") + "\"}");
                    return;
                }
            }
        } catch (final Exception ignored) {
        }
        exchange.setStatusCode(200);
        exchange.getResponseSender().send("{\"biome\":\"\"}");
    }

    private static @Nullable String firstParam(final Map<String, Deque<String>> params, final String key) {
        final Deque<String> deque = params.get(key);
        return deque == null || deque.isEmpty() ? null : deque.getFirst();
    }

    private void handleGetJsonFile(final HttpServerExchange exchange, final Path file) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        exchange.getResponseHeaders().put(Headers.CACHE_CONTROL, "no-cache, no-store, must-revalidate");
        try {
            final String content = Files.exists(file) ? Files.readString(file, StandardCharsets.UTF_8) : "[]";
            exchange.setStatusCode(200);
            exchange.getResponseSender().send(content);
        } catch (final IOException e) {
            exchange.setStatusCode(500);
            exchange.getResponseSender().send("[]");
        }
    }

    private void handleAuth(final HttpServerExchange exchange) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        if (this.isAuthorized(exchange)) {
            final boolean isDefault = this.readPassword().equals(DEFAULT_PASSWORD);
            exchange.setStatusCode(200);
            exchange.getResponseSender().send(
                "{\"ok\":true,\"isDefault\":" + isDefault + ",\"hideSneaking\":" + hideSneaking + ",\"allowPings\":" + allowPings + "}"
            );
        } else {
            exchange.setStatusCode(401);
            exchange.getResponseSender().send("{\"ok\":false,\"error\":\"Invalid password\"}");
        }
    }

    private void handleChangePassword(final HttpServerExchange exchange) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        if (!this.isAuthorized(exchange)) {
            exchange.setStatusCode(401);
            exchange.getResponseSender().send("{\"ok\":false,\"error\":\"Unauthorized\"}");
            return;
        }
        exchange.getRequestReceiver().receiveFullString((ex, body) -> {
            try {
                final String newPwd = body == null ? "" : body.trim();
                if (newPwd.length() < 3) {
                    ex.setStatusCode(400);
                    ex.getResponseSender().send("{\"ok\":false,\"error\":\"Password too short (min 3 chars)\"}");
                    return;
                }
                Files.createDirectories(this.passwordFile.getParent());
                Files.writeString(this.passwordFile, newPwd + "\n", StandardCharsets.UTF_8);
                ex.setStatusCode(200);
                ex.getResponseSender().send("{\"ok\":true}");
            } catch (final IOException e) {
                Logging.logger().warn("Failed to update admin-password.txt", e);
                ex.setStatusCode(500);
                ex.getResponseSender().send("{\"ok\":false,\"error\":\"IO error\"}");
            }
        }, StandardCharsets.UTF_8);
    }

    private void handleSaveJsonArray(final HttpServerExchange exchange, final Path file, final String label) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        if (!this.isAuthorized(exchange)) {
            exchange.setStatusCode(401);
            exchange.getResponseSender().send("{\"ok\":false,\"error\":\"Unauthorized\"}");
            return;
        }
        exchange.getRequestReceiver().receiveFullString((ex, body) -> {
            try {
                final String trimmed = body == null ? "[]" : body.trim();
                if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) {
                    ex.setStatusCode(400);
                    ex.getResponseSender().send("{\"ok\":false,\"error\":\"Expected JSON array\"}");
                    return;
                }
                Files.createDirectories(file.getParent());
                Files.writeString(file, trimmed, StandardCharsets.UTF_8);
                ex.setStatusCode(200);
                ex.getResponseSender().send("{\"ok\":true}");
            } catch (final IOException e) {
                Logging.logger().warn("Failed to save {}", label, e);
                ex.setStatusCode(500);
                ex.getResponseSender().send("{\"ok\":false,\"error\":\"IO error\"}");
            }
        }, StandardCharsets.UTF_8);
    }
}
