package xyz.jpenilla.squaremap.common.web.httpd;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class VersionedJsonFileTest {
    @TempDir
    Path dir;

    @Test
    void etagMatchesExactBytesServed() throws Exception {
        final Path file = this.dir.resolve("zones.json");
        Files.writeString(file, "[{\"a\":1}]", StandardCharsets.UTF_8);
        final VersionedJsonFile store = new VersionedJsonFile(file);
        final VersionedJsonFile.Snapshot snap = store.read();
        assertArrayEquals(Files.readAllBytes(file), snap.bytes());
        assertEquals(VersionedJsonFile.etagOf(snap.bytes()), snap.etag());
        assertTrue(snap.etag().matches("\"[0-9a-f]{64}\""), "strong quoted ETag");
    }

    @Test
    void missingOrWildcardIfMatchIsRefusedAndFileUntouched() throws Exception {
        final Path file = this.dir.resolve("w.json");
        Files.writeString(file, "[1]");
        final VersionedJsonFile store = new VersionedJsonFile(file);
        for (final String h : new String[]{null, "", "  ", "*", " * "}) {
            assertEquals(VersionedJsonFile.Outcome.PRECONDITION_REQUIRED, store.writeIfMatch(h, "[]").outcome());
        }
        assertEquals("[1]", Files.readString(file));
    }

    @Test
    void staleVersionIsRejectedAndNewEtagReturnedOnSuccess() throws Exception {
        final Path file = this.dir.resolve("w.json");
        Files.writeString(file, "[]");
        final VersionedJsonFile store = new VersionedJsonFile(file);
        final String base = store.read().etag();

        final VersionedJsonFile.WriteResult b = store.writeIfMatch(base, "[\"B\"]");
        assertEquals(VersionedJsonFile.Outcome.OK, b.outcome());
        assertEquals(store.read().etag(), b.etag());
        assertNotEquals(base, b.etag());

        final VersionedJsonFile.WriteResult a = store.writeIfMatch(base, "[\"A\"]");
        assertEquals(VersionedJsonFile.Outcome.PRECONDITION_FAILED, a.outcome());
        assertEquals(b.etag(), a.etag());
        assertEquals("[\"B\"]", Files.readString(file));

        assertEquals(VersionedJsonFile.Outcome.PRECONDITION_FAILED, store.writeIfMatch("W/" + b.etag(), "[]").outcome());
    }

    @Test
    void concurrentWritersWithSameBaseOnlyOneWins() throws Exception {
        final Path file = this.dir.resolve("w.json");
        Files.writeString(file, "[]");
        final VersionedJsonFile store = new VersionedJsonFile(file);
        final String base = store.read().etag();
        final ExecutorService pool = Executors.newFixedThreadPool(8);
        final CountDownLatch go = new CountDownLatch(1);
        final AtomicInteger ok = new AtomicInteger();
        final Future<?>[] futures = new Future<?>[16];
        for (int i = 0; i < futures.length; i++) {
            final int n = i;
            futures[i] = pool.submit(() -> {
                go.await();
                if (store.writeIfMatch(base, "[" + n + "]").outcome() == VersionedJsonFile.Outcome.OK) {
                    ok.incrementAndGet();
                }
                return null;
            });
        }
        go.countDown();
        for (final Future<?> f : futures) {
            f.get(10, TimeUnit.SECONDS);
        }
        pool.shutdown();
        assertEquals(1, ok.get());
    }
}
