package xyz.jpenilla.squaremap.common.web.httpd;

import io.undertow.server.HttpServerExchange;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import org.checkerframework.checker.nullness.qual.Nullable;
import xyz.jpenilla.squaremap.common.Logging;

final class AdminAuthService {
    private static final String LEGACY_DEFAULT_PASSWORD = "changeme";
    private static final String PASSWORD_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*";
    private static final int GENERATED_PASSWORD_LENGTH = 16;
    static final int MIN_PASSWORD_LENGTH = 8;
    static final int MAX_PASSWORD_LENGTH = 128;
    private static final long AUTH_WINDOW_MS = 60_000L;
    private static final int MAX_AUTH_FAILURES_PER_WINDOW = 5;
    private static final int MAX_TRACKED_IPS = 2048;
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
            return ClientAddress.resolve(addr.getAddress(), name -> exchange.getRequestHeaders().getFirst(name));
        }
        return "unknown";
    }

    static void writeAtomic(final Path target, final String content) throws IOException {
        final Path parent = target.getParent();
        if (parent != null) {
            Files.createDirectories(parent);
        }
        final Path tmp = Files.createTempFile(parent != null ? parent : Path.of("."), target.getFileName() + ".", ".tmp");
        try {
            writeAndSync(tmp, content.getBytes(StandardCharsets.UTF_8));
            try {
                Files.move(tmp, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (final AtomicMoveNotSupportedException e) {
                Files.move(tmp, target, StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (final IOException e) {
            Files.deleteIfExists(tmp);
            throw e;
        }
        syncDirectory(parent);
    }

    /** Writes the bytes and asks the system to put them on the disk before the file is moved into place. */
    private static void writeAndSync(final Path file, final byte[] bytes) throws IOException {
        try (FileChannel channel = FileChannel.open(file, StandardOpenOption.WRITE, StandardOpenOption.TRUNCATE_EXISTING)) {
            final ByteBuffer buffer = ByteBuffer.wrap(bytes);
            while (buffer.hasRemaining()) {
                channel.write(buffer);
            }
            channel.force(true);
        }
    }

    /** Best effort: makes the rename itself durable. Some systems (for example Windows) cannot open a folder this way. */
    private static void syncDirectory(final @Nullable Path directory) {
        if (directory == null) {
            return;
        }
        try (FileChannel channel = FileChannel.open(directory, StandardOpenOption.READ)) {
            channel.force(true);
        } catch (final IOException | UnsupportedOperationException ignored) {
            // not supported here: the file itself was already synced
        }
    }

    /** True for the legacy default password, ignoring case and surrounding whitespace. */
    static boolean isLegacyDefault(final @Nullable String password) {
        return password != null && password.trim().equalsIgnoreCase(LEGACY_DEFAULT_PASSWORD);
    }

    /**
     * True when every character is printable ASCII (space to ~). The password travels in an HTTP header,
     * and browsers refuse header values with other characters, which would lock the admin out.
     */
    static boolean isHeaderSafePassword(final String password) {
        for (int i = 0; i < password.length(); i++) {
            final char c = password.charAt(i);
            if (c < 0x20 || c > 0x7E) {
                return false;
            }
        }
        return true;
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
                return;
            }
            final String existing = Files.readString(this.passwordFile, StandardCharsets.UTF_8).trim();
            if (existing.isEmpty() || isLegacyDefault(existing)) {
                writeAtomic(this.passwordFile, generateRandomPassword() + "\n");
                Logging.logger().warn(
                    "Replaced insecure legacy admin password in {} with a newly generated random password.",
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
                if (pwd.isEmpty() || isLegacyDefault(pwd)) {
                    return null;
                }
                return pwd;
            }
        } catch (final IOException e) {
            Logging.logger().warn("Failed to read admin password file; denying admin access", e);
        }
        return null;
    }

    private void pruneIfNeeded(final long now) {
        if (this.authFailuresByIp.size() <= MAX_TRACKED_IPS) {
            return;
        }
        this.authFailuresByIp.entrySet().removeIf(e -> now - e.getValue()[0] > AUTH_WINDOW_MS);
        if (this.authFailuresByIp.size() > MAX_TRACKED_IPS) {
            // Many fresh addresses at once (for example a flood of forged ones): keep only the blocked ones.
            this.authFailuresByIp.entrySet().removeIf(e -> e.getValue()[1] < MAX_AUTH_FAILURES_PER_WINDOW);
        }
        if (this.authFailuresByIp.size() > MAX_TRACKED_IPS) {
            // Last resort so memory stays bounded.
            this.authFailuresByIp.clear();
        }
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

    boolean isAuthorized(final HttpServerExchange exchange) {
        final String ip = clientIp(exchange);
        final long now = System.currentTimeMillis();
        this.pruneIfNeeded(now);

        final AtomicBoolean blocked = new AtomicBoolean(false);
        this.authFailuresByIp.compute(ip, (k, state) -> {
            if (state == null || now - state[0] > AUTH_WINDOW_MS) {
                return new long[]{now, 1L, 0L};
            }
            if (state[1] >= MAX_AUTH_FAILURES_PER_WINDOW) {
                blocked.set(true);
                if (state[2] == 0L) {
                    state[2] = 1L;
                    Logging.logger().warn(
                        "Admin login blocked for 1 minute for address {}: too many failed attempts",
                        ip
                    );
                }
                return state;
            }
            state[1]++;
            return state;
        });
        if (blocked.get()) {
            return false;
        }

        final String provided = exchange.getRequestHeaders().getFirst("X-Admin-Password");
        final @Nullable String expected = this.readPassword();
        if (provided == null || provided.isEmpty() || expected == null) {
            return false;
        }
        final boolean match = MessageDigest.isEqual(
            provided.getBytes(StandardCharsets.UTF_8),
            expected.getBytes(StandardCharsets.UTF_8)
        );
        if (match) {
            this.authFailuresByIp.remove(ip);
        }
        return match;
    }

    void updatePassword(final String newPwd) throws IOException {
        writeAtomic(this.passwordFile, newPwd + "\n");
    }
}
