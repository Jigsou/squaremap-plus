package xyz.jpenilla.squaremap.common.web.httpd;

import io.undertow.server.HttpServerExchange;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.concurrent.ConcurrentHashMap;
import org.checkerframework.checker.nullness.qual.Nullable;
import xyz.jpenilla.squaremap.common.Logging;

final class AdminAuthService {
    private static final String PASSWORD_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*";
    private static final int GENERATED_PASSWORD_LENGTH = 16;
    static final int MIN_PASSWORD_LENGTH = 8;
    static final int MAX_PASSWORD_LENGTH = 128;
    private static final long AUTH_WINDOW_MS = 60_000L;
    private static final int MAX_AUTH_FAILURES_PER_WINDOW = 5;
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private final Path passwordFile;
    private final ConcurrentHashMap<String, long[]> authFailuresByIp = new ConcurrentHashMap<>();

    AdminAuthService(final Path passwordFile) {
        this.passwordFile = passwordFile;
        this.ensurePasswordFile();
    }

    static String clientIp(final HttpServerExchange exchange) {
        final InetSocketAddress addr = exchange.getSourceAddress();
        if (addr != null && addr.getAddress() != null) {
            return addr.getAddress().getHostAddress();
        }
        return "unknown";
    }

    static void writeAtomic(final Path target, final String content) throws IOException {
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

    private static String generateRandomPassword() {
        final StringBuilder sb = new StringBuilder(GENERATED_PASSWORD_LENGTH);
        for (int i = 0; i < GENERATED_PASSWORD_LENGTH; i++) {
            sb.append(PASSWORD_CHARS.charAt(SECURE_RANDOM.nextInt(PASSWORD_CHARS.length())));
        }
        return sb.toString();
    }

    private void ensurePasswordFile() {
        try {
            if (!Files.exists(this.passwordFile)) {
                writeAtomic(this.passwordFile, generateRandomPassword() + "\n");
                Logging.logger().info(
                    "Generated random squaremap-plus admin password at {} (open this file to view or change it).",
                    this.passwordFile
                );
            }
        } catch (final IOException e) {
            Logging.logger().warn("Failed to initialize admin-password.txt", e);
        }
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

    boolean isRateLimited(final HttpServerExchange exchange) {
        final String ip = clientIp(exchange);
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

    private void recordFailure(final String ip) {
        final long now = System.currentTimeMillis();
        this.authFailuresByIp.compute(ip, (k, state) -> {
            if (state == null || now - state[0] > AUTH_WINDOW_MS) {
                return new long[]{now, 1L};
            }
            state[1]++;
            return state;
        });
    }

    boolean isAuthorized(final HttpServerExchange exchange) {
        final String ip = clientIp(exchange);
        if (this.isRateLimited(exchange)) {
            return false;
        }
        final String provided = exchange.getRequestHeaders().getFirst("X-Admin-Password");
        final @Nullable String expected = this.readPassword();
        if (provided == null || provided.isEmpty() || expected == null) {
            this.recordFailure(ip);
            return false;
        }
        final boolean match = MessageDigest.isEqual(
            provided.getBytes(StandardCharsets.UTF_8),
            expected.getBytes(StandardCharsets.UTF_8)
        );
        if (match) {
            this.authFailuresByIp.remove(ip);
        } else {
            this.recordFailure(ip);
        }
        return match;
    }

    void updatePassword(final String newPwd) throws IOException {
        writeAtomic(this.passwordFile, newPwd + "\n");
    }
}
