package xyz.jpenilla.squaremap.common.web.httpd;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.concurrent.locks.ReentrantLock;
import org.checkerframework.checker.nullness.qual.Nullable;

/**
 * A JSON file guarded by optimistic concurrency control (strong ETag + If-Match).
 *
 * <p>The ETag is the SHA-256 of the exact bytes stored on disk, which are also the exact
 * bytes sent to clients. Version check and write happen under the same lock.</p>
 */
final class VersionedJsonFile {
    private static final byte[] EMPTY_ARRAY = "[]".getBytes(StandardCharsets.UTF_8);

    enum Outcome { OK, PRECONDITION_REQUIRED, PRECONDITION_FAILED }

    record Snapshot(byte[] bytes, String etag) {
    }

    record WriteResult(Outcome outcome, @Nullable String etag) {
    }

    private final Path file;
    private final ReentrantLock lock = new ReentrantLock();

    VersionedJsonFile(final Path file) {
        this.file = file;
    }

    Path file() {
        return this.file;
    }

    static String etagOf(final byte[] bytes) {
        try {
            final byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
            return "\"" + HexFormat.of().formatHex(digest) + "\"";
        } catch (final NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    private byte[] readBytesUnlocked() throws IOException {
        try {
            return Files.readAllBytes(this.file);
        } catch (final NoSuchFileException e) {
            return EMPTY_ARRAY;
        }
    }

    Snapshot read() throws IOException {
        this.lock.lock();
        try {
            final byte[] bytes = this.readBytesUnlocked();
            return new Snapshot(bytes, etagOf(bytes));
        } finally {
            this.lock.unlock();
        }
    }

    /**
     * Writes {@code content} only if {@code ifMatch} names the current version exactly.
     * A missing/blank header or the {@code *} wildcard is refused (precondition required).
     */
    WriteResult writeIfMatch(final @Nullable String ifMatch, final String content) throws IOException {
        final String expected = ifMatch == null ? "" : ifMatch.trim();
        if (expected.isEmpty() || expected.contains("*")) {
            return new WriteResult(Outcome.PRECONDITION_REQUIRED, null);
        }
        this.lock.lock();
        try {
            final String current = etagOf(this.readBytesUnlocked());
            if (!MessageDigest.isEqual(
                current.getBytes(StandardCharsets.UTF_8),
                expected.getBytes(StandardCharsets.UTF_8)
            )) {
                return new WriteResult(Outcome.PRECONDITION_FAILED, current);
            }
            final byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
            AdminAuthService.writeAtomic(this.file, content);
            return new WriteResult(Outcome.OK, etagOf(bytes));
        } finally {
            this.lock.unlock();
        }
    }
}
