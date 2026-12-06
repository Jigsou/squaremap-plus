package xyz.jpenilla.squaremap.common.web.httpd;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import io.undertow.server.HttpServerExchange;
import io.undertow.util.Headers;
import io.undertow.util.Methods;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.Function;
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
    private final Path legacyWaypointsFile;
    private final Path legacyZonesFile;
    private final VersionedJsonFile waypointsStore;
    private final VersionedJsonFile zonesStore;

    public AdminWaypointsHandler(final SquaremapDirectories directories) {
        this.authService = new AdminAuthService(directories.dataDirectory().resolve("admin-password.txt"));
        this.pingService = new PingService();
        this.biomeService = new BiomeLookupService();
        this.settingsFile = directories.dataDirectory().resolve("admin-settings.json");
        // Kept with the password and the settings, so that deleting or moving the web folder cannot erase them.
        this.waypointsFile = directories.dataDirectory().resolve("waypoints.json");
        this.zonesFile = directories.dataDirectory().resolve("zones.json");
        // Where versions up to 2.3.1 kept them.
        this.legacyWaypointsFile = directories.webDirectory().resolve("tiles").resolve("waypoints.json");
        this.legacyZonesFile = directories.webDirectory().resolve("tiles").resolve("zones.json");
        this.waypointsStore = new VersionedJsonFile(this.waypointsFile);
        this.zonesStore = new VersionedJsonFile(this.zonesFile);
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
            this.ensureListFile(this.waypointsFile, this.legacyWaypointsFile);
            this.ensureListFile(this.zonesFile, this.legacyZonesFile);
            this.repairIds(this.waypointsFile, true, "wp_", "waypoints");
            this.repairIds(this.zonesFile, false, "zone_", "zones");
        } catch (final IOException e) {
            Logging.logger().warn("Failed to initialize admin data files", e);
        }
    }

    /**
     * Saving now refuses repeated ids (and waypoints without one), so old data is repaired once at startup:
     * the first entry keeps its id, the others get a new one. Valid ids are never changed.
     */
    private void repairIds(final Path file, final boolean idRequired, final String prefix, final String label) {
        try {
            final @Nullable String fixed = AdminDataMigration.repairIds(Files.readString(file, StandardCharsets.UTF_8), idRequired, prefix);
            if (fixed != null) {
                AdminAuthService.writeAtomic(file, fixed);
                Logging.logger().info("Gave a new id to some {} that had a missing or repeated id.", label);
            }
        } catch (final IOException e) {
            Logging.logger().warn("Could not check the ids in {}", file, e);
        }
    }

    /** Creates the list file if needed: copied from its old place when that exists, otherwise an empty list. */
    private void ensureListFile(final Path file, final Path legacyFile) throws IOException {
        if (Files.exists(file)) {
            return;
        }
        final AdminDataMigration.CopyResult result = AdminDataMigration.copyLegacyIfMissing(file, legacyFile);
        switch (result) {
            case COPIED -> Logging.logger().info(
                "Copied {} to {}. The old file was left in place and can be deleted.", legacyFile, file
            );
            case OLD_FILE_INVALID -> {
                Logging.logger().warn("Not copying {}: it does not hold a valid JSON list. It was left in place.", legacyFile);
                AdminAuthService.writeAtomic(file, "[]");
            }
            default -> AdminAuthService.writeAtomic(file, "[]");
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
        return BodyLimits.checkDeclaredLength(exchange, maxBytes);
    }

    public boolean handle(final HttpServerExchange exchange) {
        final String path = exchange.getRelativePath();
        final var method = exchange.getRequestMethod();
        if (path.equals("/api/waypoints") && method.equals(Methods.GET)) {
            this.handleGetJsonFile(exchange, this.waypointsStore);
            return true;
        }
        if (path.equals("/api/waypoints") && method.equals(Methods.POST)) {
            this.handleSaveJsonArray(exchange, this.waypointsStore, "waypoints.json", AdminDataValidator::validateWaypoints);
            return true;
        }
        if (path.equals("/api/zones") && method.equals(Methods.GET)) {
            this.handleGetJsonFile(exchange, this.zonesStore);
            return true;
        }
        if (path.equals("/api/zones") && method.equals(Methods.POST)) {
            this.handleSaveJsonArray(exchange, this.zonesStore, "zones.json", AdminDataValidator::validateZones);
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
            if (BodyLimits.exceeds(body, MAX_SMALL_BODY_BYTES)) {
                BodyLimits.sendTooLarge(ex);
                return;
            }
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
        }, (ex, err) -> BodyLimits.sendTooLarge(ex), StandardCharsets.UTF_8);
    }

    private void handleBroadcast(final HttpServerExchange exchange) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        if (!this.requireAdmin(exchange) || !enforceMaxBody(exchange, MAX_SMALL_BODY_BYTES)) {
            return;
        }
        exchange.getRequestReceiver().receiveFullString((ex, body) -> {
            if (BodyLimits.exceeds(body, MAX_SMALL_BODY_BYTES)) {
                BodyLimits.sendTooLarge(ex);
                return;
            }
            final String msg = body == null ? "" : body.trim();
            if (msg.isEmpty() || msg.length() > 256) {
                ex.setStatusCode(400);
                ex.getResponseSender().send("{\"ok\":false,\"error\":\"Message must be 1-256 characters\"}");
                return;
            }
            Logging.logger().info("Admin broadcast ({} characters) sent from address {}", msg.length(), AdminAuthService.clientIp(ex));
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
        }, (ex, err) -> BodyLimits.sendTooLarge(ex), StandardCharsets.UTF_8);
    }

    private void handleGetJsonFile(final HttpServerExchange exchange, final VersionedJsonFile store) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        exchange.getResponseHeaders().put(Headers.CACHE_CONTROL, "no-cache, no-store, must-revalidate");
        try {
            final VersionedJsonFile.Snapshot snapshot = store.read();
            exchange.getResponseHeaders().put(Headers.ETAG, snapshot.etag());
            exchange.setStatusCode(200);
            exchange.getResponseSender().send(ByteBuffer.wrap(snapshot.bytes()));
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
            if (BodyLimits.exceeds(body, MAX_SMALL_BODY_BYTES)) {
                BodyLimits.sendTooLarge(ex);
                return;
            }
            try {
                final String newPwd = body == null ? "" : body.trim();
                if (AdminAuthService.isLegacyDefault(newPwd)) {
                    ex.setStatusCode(400);
                    ex.getResponseSender().send("{\"ok\":false,\"error\":\"This password is not allowed\"}");
                    return;
                }
                if (newPwd.length() < AdminAuthService.MIN_PASSWORD_LENGTH
                    || newPwd.length() > AdminAuthService.MAX_PASSWORD_LENGTH) {
                    ex.setStatusCode(400);
                    ex.getResponseSender().send(
                        "{\"ok\":false,\"error\":\"Password must be " + AdminAuthService.MIN_PASSWORD_LENGTH
                            + "-" + AdminAuthService.MAX_PASSWORD_LENGTH + " chars\"}"
                    );
                    return;
                }
                if (!AdminAuthService.isHeaderSafePassword(newPwd)) {
                    ex.setStatusCode(400);
                    ex.getResponseSender().send(
                        "{\"ok\":false,\"error\":\"Password may only use plain ASCII characters (no accents, emoji or other alphabets)\"}"
                    );
                    return;
                }
                this.authService.updatePassword(newPwd);
                Logging.logger().info("Admin password was changed from address {}", AdminAuthService.clientIp(ex));
                ex.setStatusCode(200);
                ex.getResponseSender().send("{\"ok\":true}");
            } catch (final IOException e) {
                Logging.logger().warn("Failed to update admin-password.txt", e);
                ex.setStatusCode(500);
                ex.getResponseSender().send("{\"ok\":false,\"error\":\"IO error\"}");
            }
        }, (ex, err) -> BodyLimits.sendTooLarge(ex), StandardCharsets.UTF_8);
    }

    private static void sendError(final HttpServerExchange ex, final int status, final String error) {
        final Map<String, Object> resp = new LinkedHashMap<>();
        resp.put("ok", false);
        resp.put("error", error);
        ex.setStatusCode(status);
        ex.getResponseSender().send(Json.gson().toJson(resp));
    }

    private void handleSaveJsonArray(
        final HttpServerExchange exchange,
        final VersionedJsonFile store,
        final String label,
        final Function<JsonArray, @Nullable String> validator
    ) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        exchange.getResponseHeaders().put(Headers.CACHE_CONTROL, "no-cache, no-store, must-revalidate");
        if (!this.requireAdmin(exchange) || !enforceMaxBody(exchange, MAX_JSON_BODY_BYTES)) {
            return;
        }
        final String ifMatch = exchange.getRequestHeaders().getFirst(Headers.IF_MATCH);
        exchange.getRequestReceiver().receiveFullString(
            (ex, body) -> {
                if (BodyLimits.exceeds(body, MAX_JSON_BODY_BYTES)) {
                    sendError(ex, 413, "Payload too large");
                    return;
                }
                final JsonArray array;
                try {
                    final JsonElement parsed = JsonParser.parseString(body == null ? "" : body.trim());
                    if (!parsed.isJsonArray()) {
                        sendError(ex, 400, "Expected JSON array");
                        return;
                    }
                    array = parsed.getAsJsonArray();
                } catch (final Exception e) {
                    sendError(ex, 400, "Invalid JSON");
                    return;
                }
                final @Nullable String invalid = validator.apply(array);
                if (invalid != null) {
                    sendError(ex, 400, "Invalid data: " + invalid);
                    return;
                }
                try {
                    final VersionedJsonFile.WriteResult result = store.writeIfMatch(ifMatch, Json.gson().toJson(array));
                    switch (result.outcome()) {
                        case PRECONDITION_REQUIRED -> sendError(ex, 428, "If-Match with the exact version is required");
                        case PRECONDITION_FAILED -> {
                            ex.getResponseHeaders().put(Headers.ETAG, result.etag());
                            sendError(ex, 412, "Data was changed by someone else");
                        }
                        case OK -> {
                            ex.getResponseHeaders().put(Headers.ETAG, result.etag());
                            final Map<String, Object> resp = new LinkedHashMap<>();
                            resp.put("ok", true);
                            resp.put("etag", result.etag());
                            ex.setStatusCode(200);
                            ex.getResponseSender().send(Json.gson().toJson(resp));
                        }
                    }
                } catch (final IOException e) {
                    Logging.logger().warn("Failed to save {}", label, e);
                    sendError(ex, 500, "IO error");
                }
            },
            (ex, err) -> sendError(ex, 413, "Payload too large"),
            StandardCharsets.UTF_8
        );
    }
}
