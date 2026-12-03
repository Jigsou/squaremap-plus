package xyz.jpenilla.squaremap.common.web.httpd;

import io.undertow.server.HttpServerExchange;
import io.undertow.util.Headers;
import io.undertow.util.Methods;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import xyz.jpenilla.squaremap.common.Logging;
import xyz.jpenilla.squaremap.common.SquaremapDirectories;

public final class AdminWaypointsHandler {
    private static final String DEFAULT_PASSWORD = "changeme";
    private static volatile boolean hideSneaking = true;

    private final Path passwordFile;
    private final Path settingsFile;
    private final Path waypointsFile;

    public AdminWaypointsHandler(final SquaremapDirectories directories) {
        this.passwordFile = directories.dataDirectory().resolve("admin-password.txt");
        this.settingsFile = directories.dataDirectory().resolve("admin-settings.json");
        this.waypointsFile = directories.webDirectory().resolve("tiles").resolve("waypoints.json");
        this.ensureFiles();
    }

    public static boolean isHideSneaking() {
        return hideSneaking;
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
                Files.writeString(this.settingsFile, "{\"hideSneaking\":true}\n", StandardCharsets.UTF_8);
                hideSneaking = true;
            } else {
                final String raw = Files.readString(this.settingsFile, StandardCharsets.UTF_8);
                hideSneaking = !raw.contains("\"hideSneaking\":false") && !raw.contains("\"hideSneaking\": false");
            }
            if (!Files.exists(this.waypointsFile)) {
                Files.createDirectories(this.waypointsFile.getParent());
                Files.writeString(this.waypointsFile, "[]", StandardCharsets.UTF_8);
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
            this.handleGetWaypoints(exchange);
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
        if (path.equals("/api/waypoints") && exchange.getRequestMethod().equals(Methods.POST)) {
            this.handleSaveWaypoints(exchange);
            return true;
        }
        return false;
    }

    private void handleGetSettings(final HttpServerExchange exchange) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        exchange.getResponseHeaders().put(Headers.CACHE_CONTROL, "no-cache, no-store, must-revalidate");
        final boolean isDefault = this.readPassword().equals(DEFAULT_PASSWORD);
        exchange.setStatusCode(200);
        exchange.getResponseSender().send("{\"hideSneaking\":" + hideSneaking + ",\"isDefault\":" + isDefault + "}");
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
                hideSneaking = raw.contains("\"hideSneaking\":true") || raw.contains("\"hideSneaking\": true");
                final String json = "{\"hideSneaking\":" + hideSneaking + "}\n";
                Files.createDirectories(this.settingsFile.getParent());
                Files.writeString(this.settingsFile, json, StandardCharsets.UTF_8);
                ex.setStatusCode(200);
                ex.getResponseSender().send("{\"ok\":true,\"hideSneaking\":" + hideSneaking + "}");
            } catch (final IOException e) {
                Logging.logger().warn("Failed to save admin-settings.json", e);
                ex.setStatusCode(500);
                ex.getResponseSender().send("{\"ok\":false,\"error\":\"IO error\"}");
            }
        }, StandardCharsets.UTF_8);
    }

    private void handleGetWaypoints(final HttpServerExchange exchange) {
        exchange.getResponseHeaders().put(Headers.CONTENT_TYPE, "application/json; charset=utf-8");
        exchange.getResponseHeaders().put(Headers.CACHE_CONTROL, "no-cache, no-store, must-revalidate");
        try {
            final String content = Files.exists(this.waypointsFile)
                ? Files.readString(this.waypointsFile, StandardCharsets.UTF_8)
                : "[]";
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
            exchange.getResponseSender().send("{\"ok\":true,\"isDefault\":" + isDefault + ",\"hideSneaking\":" + hideSneaking + "}");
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

    private void handleSaveWaypoints(final HttpServerExchange exchange) {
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
                Files.createDirectories(this.waypointsFile.getParent());
                Files.writeString(this.waypointsFile, trimmed, StandardCharsets.UTF_8);
                ex.setStatusCode(200);
                ex.getResponseSender().send("{\"ok\":true}");
            } catch (final IOException e) {
                Logging.logger().warn("Failed to save waypoints.json", e);
                ex.setStatusCode(500);
                ex.getResponseSender().send("{\"ok\":false,\"error\":\"IO error\"}");
            }
        }, StandardCharsets.UTF_8);
    }
}
