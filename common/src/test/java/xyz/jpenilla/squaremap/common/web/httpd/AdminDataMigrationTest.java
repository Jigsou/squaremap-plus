package xyz.jpenilla.squaremap.common.web.httpd;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import xyz.jpenilla.squaremap.common.web.httpd.AdminDataMigration.CopyResult;

class AdminDataMigrationTest {
    @TempDir
    Path dir;

    @Test
    void copiesTheOldFileExactlyAndLeavesItInPlace() throws Exception {
        final Path legacy = this.dir.resolve("web").resolve("tiles").resolve("waypoints.json");
        Files.createDirectories(legacy.getParent());
        final String content = "[ {\"id\":\"wp_1\",\"name\":\"Café\"} ]\n";
        Files.writeString(legacy, content, StandardCharsets.UTF_8);
        final Path target = this.dir.resolve("data").resolve("waypoints.json");

        assertEquals(CopyResult.COPIED, AdminDataMigration.copyLegacyIfMissing(target, legacy));

        assertArrayEquals(Files.readAllBytes(legacy), Files.readAllBytes(target));
        assertEquals(content, Files.readString(legacy, StandardCharsets.UTF_8));
        assertEquals(
            VersionedJsonFile.etagOf(Files.readAllBytes(legacy)),
            VersionedJsonFile.etagOf(Files.readAllBytes(target)),
            "the version of the list does not change, so an open page can still save"
        );
    }

    @Test
    void neverOverwritesAnExistingNewFile() throws Exception {
        final Path legacy = this.dir.resolve("old.json");
        final Path target = this.dir.resolve("new.json");
        Files.writeString(legacy, "[1]");
        Files.writeString(target, "[2]");
        assertEquals(CopyResult.TARGET_EXISTS, AdminDataMigration.copyLegacyIfMissing(target, legacy));
        assertEquals("[2]", Files.readString(target));
    }

    @Test
    void doesNothingWithoutAnOldFile() throws Exception {
        final Path target = this.dir.resolve("new.json");
        assertEquals(CopyResult.NO_OLD_FILE, AdminDataMigration.copyLegacyIfMissing(target, this.dir.resolve("missing.json")));
        assertFalse(Files.exists(target));
    }

    @Test
    void doesNotCopyAnEmptyOrBrokenOldFile() throws Exception {
        for (final String broken : new String[]{"", "   ", "{\"a\":1}", "[1,", "not json"}) {
            final Path legacy = this.dir.resolve("old.json");
            final Path target = this.dir.resolve("new.json");
            Files.writeString(legacy, broken);
            assertEquals(CopyResult.OLD_FILE_INVALID, AdminDataMigration.copyLegacyIfMissing(target, legacy), broken);
            assertFalse(Files.exists(target), broken);
        }
    }

    @Test
    void doesNotCopyBytesThatAreNotValidUtf8() throws Exception {
        final Path legacy = this.dir.resolve("old.json");
        final Path target = this.dir.resolve("new.json");
        Files.write(legacy, new byte[]{'[', '"', (byte) 0xC3, (byte) 0x28, '"', ']'});
        assertEquals(CopyResult.OLD_FILE_INVALID, AdminDataMigration.copyLegacyIfMissing(target, legacy));
        assertFalse(Files.exists(target));
    }
}
