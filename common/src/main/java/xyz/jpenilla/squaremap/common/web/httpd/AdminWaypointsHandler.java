package xyz.jpenilla.squaremap.common.web.httpd;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import io.undertow.server.HttpServerExchange;
import io.undertow.util.Headers;
import io.undertow.util.Methods;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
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
    private static final String PASSWORD_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*";
    private static final int GENERATED_PASSWORD_LENGTH = 16;
    private static final int MIN_PASSWORD_LENGTH = 8;
    private static final int MAX_PASSWORD_LENGTH = 128;
    private static final int MAX_JSON_BODY_BYTES = 512 * 1024;
    private static final int MAX_PING_BODY_BYTES = 512;
    private static final long PING_TTL_MS = 12_000L;
    private static final long PING_COOLDOWN_MS = 3_000L;
    private static final int MAX_ACTIVE_PINGS = 16;
    private static final long AUTH_WINDOW_MS = 60_000L;
    private static final int MAX_AUTH_FAILURES_PER_WINDOW = 5;
    private static final long BIOME_RATE_WINDOW_MS = 1_000L;
    private static final int MAX_BIOME_REQ_PER_WINDOW = 15;
    private static final int BIOME_CACHE_MAX = 2048;
    private static final Pattern HEX_COLOR_PATTERN = Pattern.compile("^#[0-9a-fA-F]{6}$");
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private static volatile boolean hideSneaking = true;
    private static volatile boolean allowPings = true;
    private static volatile @Nullable ServerAccess serverAccess;

    private final Path passwordFile;
    private final Path settingsFile;
    private final Path waypointsFile;
    private final Path zonesFile;
    private final List<Map<String, Object>> activePings = new CopyOnWriteArrayList<>();
    private final ConcurrentHashMap<String, Long> pingCooldownByIp = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, long[]> authFailuresByIp = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, long[]> biomeRateByIp = new ConcurrentHashMap<>();
    private final Map<String, String> biomeCache = Collections.synchronizedMap(
        new LinkedHashMap<>(256, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(final Map.Entry<String, String> eldest) {
                return this.size() > BIOME_CACHE_MAX;
            }
        }
    );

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

    private static String generateRandomPassword() {
        final StringBuilder sb = new StringBuilder(GENERATED_PASSWORD_LENGTH);
        for (int i = 0; i < GENERATED_PASSWORD_LENGTH; i++) {
            sb.append(PASSWORD_CHARS.charAt(SECURE_RANDOM.nextInt(PASSWORD_CHARS.length())));
        }
        return sb.toString();
    }

    private static void writeAtomic(final Path target, final String content) throws IOException {
        final Path parent = target.getParent();
        if (parent != null) {
            Files.createDirectories(parent);
        }
        final Path tmp = target.resolveSibling(target.getFileName() + ".tmp");
        Files.writeString(tmp, content, StandardCharsets.UTF_8);
        try {
            Files.move(tmp, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (final AtomicMoveNotSupportedException e) {
            Files.move(tmp, target, StandardCopyOption.REPLACE_EXISTING);
        }
    }

    private void ensureFiles() {
        try {
            if (!Files.exists(this.passwordFile)) {
                final String generated = generateRandomPassword();
                writeAtomic(this.passwordFile, generated + "\n");
                Logging.logger().info(
                    "Generated random squaremap-plus admin password at {} (open this file to view or change it).",
                    this.passwordFile
                );
            }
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
                writeAtomic(this.waypointsFile, "[]");
            }
            if (!Files.exists(this.zonesFile)) {
                writeAtomic(this.zonesFile, "[]");
            }
        } catch (final IOException e) {
            Logging.logger().warn("Failed to initialize admin files", e);
        }
    }

    private void persistSettings() throws IOException {
        final Map<String, Object> map = new LinkedHashMap<>();
        map.put("hideSneaking", hideSneaking);
        map.put("allowPings", allowPings);
        writeAtomic(this.settingsFile, Json.gson().toJson(map) + "\n");
    }

    private @Nullable String readPassword() {
        try {
            if (Files.exists(this.passwordFile)) {
                final String pwd = Files.readString(this.passwordFile, StandardCharsets.UTF_8).trim();
                return pwd.isEmpty() ? null : pwd;
            }
        } catch (final IOException e) {
            Logging.logger().warn("Failed to read admin password file; denying admin access", e);
        }
        return null;
    }

    private static String clientIp(final HttpServerExchange exchange) {
        final InetSocketAddress addr = exchange.getSourceAddress();
        if (addr != null && addr.getAddress() != null) {
            return addr.getAddress().getHostAddress();
        }
        return "unknown";
    }

    private boolean isAuthRateLimited(final String ip) {
        final long now = System.currentTimeMillis();
        final long[] state = this.authFailuresByIp.get(ip);
        if (state == null) {
            return false;
        }
        if (now - state[0] > AUTH_WINDOW_MS) {
            this.authFailuresByIp.remove(ip);
            return false;
        }
        return state[1] >= MAX_AUTH_FAILURES_PER_WINDOW;
    }

    private void recordAuthFailure(final String ip) {
        final long now = System.currentTimeMillis();
        this.authFailuresByIp.compute(ip, (k, state) -> {
            if (state == null || now - state[0] > AUTH_WINDOW_MS) {
                return new long[]{now, 1L};
            }
            state[1]++;
            return state;
        });
    }

    private void clearAuthFailures(final String ip) {
        this.authFailuresByIp.remove(ip);
    }

    private boolean isAuthorized(final HttpServerExchange exchange) {
        final String ip = clientIp(exchange);
        if (this.isAuthRateLimited(ip)) {
            return false;
        }
        final String provided = exchange.getRequestHeaders().getFirst("X-Admin-Password");
        final @Nullable String expected = this.readPassword();
        if (provided == null || provided.isEmpty() || expected == null) {
            this.recordAuthFailure(ip);
            return false;
        }
        final boolean match = MessageDigest.isEqual(
            provided.getBytes(StandardCharsets.UTF_8),
            expected.getBytes(StandardCharsets.UTF_8)
        );
        if (match) {
            this.clearAuthFailures(ip);
        } else {
            this.recordAuthFailure(ip);
        }
        return match;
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
        final Map<String, Object> resp = new LinkedHashMap<>();
        resp.put("hideSneaking", hideSneaking);
        resp.put("allowPings", allowPings);
        resp.put("isDefault", false);
        exchange.setStatusCode(200);
        exchange.getResponseSender().send(Json.gson().toJson(resp));
    }

    private void handleSaveSettings(final HttpServerExchange exchange) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        if (!this.isAuthorized(exchange)) {
            exchange.setStatusCode(this.isAuthRateLimited(clientIp(exchange)) ? 429 : 401);
            exchange.getResponseSender().send("{\"ok\":false,\"error\":\"Unauthorized\"}");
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
                        this.activePings.clear();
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
        if (!this.isAuthorized(exchange)) {
            exchange.setStatusCode(this.isAuthRateLimited(clientIp(exchange)) ? 429 : 401);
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
        final String ip = clientIp(exchange);
        final long now = System.currentTimeMillis();
        final Long lastPing = this.pingCooldownByIp.get(ip);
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
                this.pingCooldownByIp.put(ip, System.currentTimeMillis());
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

    private boolean isBiomeRateLimited(final String ip) {
        final long now = System.currentTimeMillis();
        final long[] state = this.biomeRateByIp.compute(ip, (k, cur) -> {
            if (cur == null || now - cur[0] > BIOME_RATE_WINDOW_MS) {
                return new long[]{now, 1L};
            }
            cur[1]++;
            return cur;
        });
        return state[1] > MAX_BIOME_REQ_PER_WINDOW;
    }

    private void handleGetBiome(final HttpServerExchange exchange) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        exchange.getResponseHeaders().put(Headers.CACHE_CONTROL, "no-cache");
        if (this.isBiomeRateLimited(clientIp(exchange))) {
            exchange.setStatusCode(429);
            exchange.getResponseSender().send("{\"biome\":\"\"}");
            return;
        }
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
            final String cacheKey = worldParam + ":" + (x >> 2) + ":" + (z >> 2);
            final String cached = this.biomeCache.get(cacheKey);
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
                        try {
                            if (!level.hasChunk(x >> 4, z >> 4)) {
                                future.complete("");
                                return;
                            }
                            final String biome = level.getNoiseBiome(x >> 2, 16, z >> 2).unwrapKey().map(key -> {
                                final String raw = key.toString();
                                final int slash = raw.lastIndexOf('/');
                                if (slash >= 0 && raw.endsWith("]")) {
                                    return raw.substring(slash + 1, raw.length() - 1).trim();
                                }
                                return raw;
                            }).orElse("").replace("\"", "");
                            future.complete(biome);
                        } catch (final Exception e) {
                            future.complete("");
                        }
                    });
                    final String biome = future.get(250, TimeUnit.MILLISECONDS);
                    if (!biome.isEmpty()) {
                        this.biomeCache.put(cacheKey, biome);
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
        final String ip = clientIp(exchange);
        if (this.isAuthRateLimited(ip)) {
            exchange.setStatusCode(429);
            exchange.getResponseSender().send("{\"ok\":false,\"error\":\"Too many attempts, wait 1 minute\"}");
            return;
        }
        if (this.isAuthorized(exchange)) {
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
        if (!this.isAuthorized(exchange)) {
            exchange.setStatusCode(this.isAuthRateLimited(clientIp(exchange)) ? 429 : 401);
            exchange.getResponseSender().send("{\"ok\":false,\"error\":\"Unauthorized\"}");
            return;
        }
        exchange.getRequestReceiver().receiveFullString((ex, body) -> {
            try {
                final String newPwd = body == null ? "" : body.trim();
                if (newPwd.length() < MIN_PASSWORD_LENGTH || newPwd.length() > MAX_PASSWORD_LENGTH) {
                    ex.setStatusCode(400);
                    ex.getResponseSender().send(
                        "{\"ok\":false,\"error\":\"Password must be " + MIN_PASSWORD_LENGTH + "-" + MAX_PASSWORD_LENGTH + " chars\"}"
                    );
                    return;
                }
                writeAtomic(this.passwordFile, newPwd + "\n");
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
            exchange.setStatusCode(this.isAuthRateLimited(clientIp(exchange)) ? 429 : 401);
            exchange.getResponseSender().send("{\"ok\":false,\"error\":\"Unauthorized\"}");
            return;
        }
        exchange.getRequestReceiver().receiveFullString((ex, body) -> {
            try {
                final String trimmed = body == null ? "[]" : body.trim();
                if (trimmed.length() > MAX_JSON_BODY_BYTES) {
                    ex.setStatusCode(413);
                    ex.getResponseSender().send("{\"ok\":false,\"error\":\"Payload too large\"}");
                    return;
                }
                final JsonElement parsed = JsonParser.parseString(trimmed);
                if (!parsed.isJsonArray()) {
                    ex.setStatusCode(400);
                    ex.getResponseSender().send("{\"ok\":false,\"error\":\"Expected JSON array\"}");
                    return;
                }
                writeAtomic(file, Json.gson().toJson(parsed));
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
        }, StandardCharsets.UTF_8);
    }
}
