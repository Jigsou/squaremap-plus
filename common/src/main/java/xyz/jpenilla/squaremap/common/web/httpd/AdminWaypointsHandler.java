package xyz.jpenilla.squaremap.common.web.httpd;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import io.undertow.server.HttpServerExchange;
import io.undertow.util.Headers;
import io.undertow.util.Methods;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import org.checkerframework.checker.nullness.qual.Nullable;
import xyz.jpenilla.squaremap.common.Logging;
import xyz.jpenilla.squaremap.common.SquaremapDirectories;
import xyz.jpenilla.squaremap.common.server.ServerAccess;
import xyz.jpenilla.squaremap.common.util.Json;
import xyz.jpenilla.squaremap.common.web.ChatLogPublisher;

public final class AdminWaypointsHandler {
    private static final int MAX_JSON_BODY_BYTES = 512 * 1024;
    private static final int MAX_SMALL_BODY_BYTES = 2048;

    private static volatile boolean hideSneaking = true;
    private static volatile boolean allowPings = true;
    private static volatile @Nullable ServerAccess serverAccess;

    private final AdminAuthService authService;
    private final PingService pingService;
    private final BiomeLookupService biomeService;
    private final Path settingsFile;
    private final Path waypointsFile;
    private final Path zonesFile;

    public AdminWaypointsHandler(final SquaremapDirectories directories) {
        this.authService = new AdminAuthService(directories.dataDirectory().resolve("admin-password.txt"));
        this.pingService = new PingService();
        this.biomeService = new BiomeLookupService();
        this.settingsFile = directories.dataDirectory().resolve("admin-settings.json");
        this.waypointsFile = directories.webDirectory().resolve("tiles").resolve("waypoints.json");
        this.zonesFile = directories.webDirectory().resolve("tiles").resolve("zones.json");
        this.ensureDataFiles();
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

    private void ensureDataFiles() {
        try {
            if (!Files.exists(this.settingsFile)) {
                hideSneaking = true;
                allowPings = true;
                this.persistSettings();
            } else {
                final String raw = Files.readString(this.settingsFile, StandardCharsets.UTF_8);
                try {
                    final JsonObject obj = JsonParser.parseString(raw).getAsJsonObject();
                    hideSneaking = !obj.has("hideSneaking") || obj.get("hideSneaking").getAsBoolean();
                    allowPings = !obj.has("allowPings") || obj.get("allowPings").getAsBoolean();
                } catch (final Exception parseErr) {
                    Logging.logger().warn("Invalid admin-settings.json, resetting defaults", parseErr);
                    hideSneaking = true;
                    allowPings = true;
                }
            }
            if (!Files.exists(this.waypointsFile)) {
                AdminAuthService.writeAtomic(this.waypointsFile, "[]");
            }
            if (!Files.exists(this.zonesFile)) {
                AdminAuthService.writeAtomic(this.zonesFile, "[]");
            }
        } catch (final IOException e) {
            Logging.logger().warn("Failed to initialize admin data files", e);
        }
    }

    private void persistSettings() throws IOException {
        final Map<String, Object> map = new LinkedHashMap<>();
        map.put("hideSneaking", hideSneaking);
        map.put("allowPings", allowPings);
        AdminAuthService.writeAtomic(this.settingsFile, Json.gson().toJson(map) + "\n");
    }

    private boolean requireAdmin(final HttpServerExchange exchange) {
        if (this.authService.isAuthorized(exchange)) {
            return true;
        }
        exchange.setStatusCode(this.authService.isRateLimited(exchange) ? 429 : 401);
        exchange.getResponseSender().send("{\"ok\":false,\"error\":\"Unauthorized\"}");
        return false;
    }

    private static boolean enforceMaxBody(final HttpServerExchange exchange, final int maxBytes) {
        if (exchange.getRequestContentLength() > maxBytes) {
            exchange.setStatusCode(413);
            exchange.getResponseSender().send("{\"ok\":false,\"error\":\"Payload too large\"}");
            return false;
        }
        exchange.setMaxEntitySize(maxBytes);
        return true;
    }

    public boolean handle(final HttpServerExchange exchange) {
        final String path = exchange.getRelativePath();
        final var method = exchange.getRequestMethod();
        if (path.equals("/api/waypoints") && method.equals(Methods.GET)) {
            this.handleGetJsonFile(exchange, this.waypointsFile);
            return true;
        }
        if (path.equals("/api/waypoints") && method.equals(Methods.POST)) {
            this.handleSaveJsonArray(exchange, this.waypointsFile, "waypoints.json");
            return true;
        }
        if (path.equals("/api/zones") && method.equals(Methods.GET)) {
            this.handleGetJsonFile(exchange, this.zonesFile);
            return true;
        }
        if (path.equals("/api/zones") && method.equals(Methods.POST)) {
            this.handleSaveJsonArray(exchange, this.zonesFile, "zones.json");
            return true;
        }
        if (path.equals("/api/pings") && method.equals(Methods.GET)) {
            this.pingService.handleGet(exchange, allowPings);
            return true;
        }
        if (path.equals("/api/pings") && method.equals(Methods.POST)) {
            this.pingService.handleAdd(exchange, allowPings);
            return true;
        }
        if (path.equals("/api/biome") && method.equals(Methods.GET)) {
            this.biomeService.handleGet(exchange, serverAccess);
            return true;
        }
        if (path.equals("/api/admin/auth") && method.equals(Methods.POST)) {
            this.handleAuth(exchange);
            return true;
        }
        if (path.equals("/api/admin/password") && method.equals(Methods.POST)) {
            this.handleChangePassword(exchange);
            return true;
        }
        if (path.equals("/api/admin/settings") && method.equals(Methods.GET)) {
            this.handleGetSettings(exchange);
            return true;
        }
        if (path.equals("/api/admin/settings") && method.equals(Methods.POST)) {
            this.handleSaveSettings(exchange);
            return true;
        }
        if (path.equals("/api/admin/broadcast") && method.equals(Methods.POST)) {
            this.handleBroadcast(exchange);
            return true;
        }
        return false;
    }

    private void handleGetSettings(final HttpServerExchange exchange) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        exchange.getResponseHeaders().put(Headers.CACHE_CONTROL, "no-cache, no-store, must-revalidate");
        final Map<String, Object> resp = new LinkedHashMap<>();
        resp.put("hideSneaking", hideSneaking);
        resp.put("allowPings", allowPings);
        resp.put("isDefault", false);
        exchange.setStatusCode(200);
        exchange.getResponseSender().send(Json.gson().toJson(resp));
    }

    private void handleSaveSettings(final HttpServerExchange exchange) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        if (!this.requireAdmin(exchange) || !enforceMaxBody(exchange, MAX_SMALL_BODY_BYTES)) {
            return;
        }
        exchange.getRequestReceiver().receiveFullString((ex, body) -> {
            try {
                final JsonObject obj = JsonParser.parseString(body == null ? "{}" : body).getAsJsonObject();
                if (obj.has("hideSneaking") && obj.get("hideSneaking").isJsonPrimitive()) {
                    hideSneaking = obj.get("hideSneaking").getAsBoolean();
                }
                if (obj.has("allowPings") && obj.get("allowPings").isJsonPrimitive()) {
                    allowPings = obj.get("allowPings").getAsBoolean();
                    if (!allowPings) {
                        this.pingService.clear();
                    }
                }
                this.persistSettings();
                final Map<String, Object> resp = new LinkedHashMap<>();
                resp.put("ok", true);
                resp.put("hideSneaking", hideSneaking);
                resp.put("allowPings", allowPings);
                ex.setStatusCode(200);
                ex.getResponseSender().send(Json.gson().toJson(resp));
            } catch (final IOException e) {
                Logging.logger().warn("Failed to save admin-settings.json", e);
                ex.setStatusCode(500);
                ex.getResponseSender().send("{\"ok\":false,\"error\":\"IO error\"}");
            } catch (final Exception e) {
                ex.setStatusCode(400);
                ex.getResponseSender().send("{\"ok\":false,\"error\":\"Invalid JSON\"}");
            }
        }, StandardCharsets.UTF_8);
    }

    private void handleBroadcast(final HttpServerExchange exchange) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        if (!this.requireAdmin(exchange) || !enforceMaxBody(exchange, MAX_SMALL_BODY_BYTES)) {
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
        if (this.authService.isRateLimited(exchange)) {
            exchange.setStatusCode(429);
            exchange.getResponseSender().send("{\"ok\":false,\"error\":\"Too many attempts, wait 1 minute\"}");
            return;
        }
        if (this.authService.isAuthorized(exchange)) {
            final Map<String, Object> resp = new LinkedHashMap<>();
            resp.put("ok", true);
            resp.put("isDefault", false);
            resp.put("hideSneaking", hideSneaking);
            resp.put("allowPings", allowPings);
            exchange.setStatusCode(200);
            exchange.getResponseSender().send(Json.gson().toJson(resp));
        } else {
            exchange.setStatusCode(401);
            exchange.getResponseSender().send("{\"ok\":false,\"error\":\"Invalid password\"}");
        }
    }

    private void handleChangePassword(final HttpServerExchange exchange) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        if (!this.requireAdmin(exchange) || !enforceMaxBody(exchange, MAX_SMALL_BODY_BYTES)) {
            return;
        }
        exchange.getRequestReceiver().receiveFullString((ex, body) -> {
            try {
                final String newPwd = body == null ? "" : body.trim();
                if (newPwd.length() < AdminAuthService.MIN_PASSWORD_LENGTH
                    || newPwd.length() > AdminAuthService.MAX_PASSWORD_LENGTH) {
                    ex.setStatusCode(400);
                    ex.getResponseSender().send(
                        "{\"ok\":false,\"error\":\"Password must be " + AdminAuthService.MIN_PASSWORD_LENGTH
                            + "-" + AdminAuthService.MAX_PASSWORD_LENGTH + " chars\"}"
                    );
                    return;
                }
                this.authService.updatePassword(newPwd);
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
        if (!this.requireAdmin(exchange) || !enforceMaxBody(exchange, MAX_JSON_BODY_BYTES)) {
            return;
        }
        exchange.getRequestReceiver().receiveFullString(
            (ex, body) -> {
                try {
                    final String trimmed = body == null ? "[]" : body.trim();
                    final JsonElement parsed = JsonParser.parseString(trimmed);
                    if (!parsed.isJsonArray()) {
                        ex.setStatusCode(400);
                        ex.getResponseSender().send("{\"ok\":false,\"error\":\"Expected JSON array\"}");
                        return;
                    }
                    AdminAuthService.writeAtomic(file, Json.gson().toJson(parsed));
                    ex.setStatusCode(200);
                    ex.getResponseSender().send("{\"ok\":true}");
                } catch (final IOException e) {
                    Logging.logger().warn("Failed to save {}", label, e);
                    ex.setStatusCode(500);
                    ex.getResponseSender().send("{\"ok\":false,\"error\":\"IO error\"}");
                } catch (final Exception e) {
                    ex.setStatusCode(400);
                    ex.getResponseSender().send("{\"ok\":false,\"error\":\"Invalid JSON\"}");
                }
            },
            (ex, err) -> {
                ex.setStatusCode(413);
                ex.getResponseSender().send("{\"ok\":false,\"error\":\"Payload too large\"}");
            },
            StandardCharsets.UTF_8
        );
    }
}
