package xyz.jpenilla.squaremap.common.web.httpd;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.google.gson.JsonArray;
import com.google.gson.JsonParser;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashSet;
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

    private static JsonArray repaired(final String json, final boolean idRequired) {
        final String fixed = AdminDataMigration.repairIds(json, idRequired, "wp_");
        assertNotNull(fixed, "should have been repaired");
        return JsonParser.parseString(fixed).getAsJsonArray();
    }

    @Test
    void repairKeepsValidIdsAndFixesMissingOnesAndRepeats() {
        final JsonArray out = repaired(
            "[{\"id\":\"a\",\"name\":\"1\"},{\"name\":\"2\"},{\"id\":\"a\",\"name\":\"3\"},{\"id\":\"b\",\"name\":\"4\"},"
                + "{\"id\":\"\",\"name\":\"5\"},{\"id\":7,\"name\":\"6\"}]",
            true
        );
        assertEquals("a", out.get(0).getAsJsonObject().get("id").getAsString(), "the first one keeps its id");
        assertEquals("b", out.get(3).getAsJsonObject().get("id").getAsString(), "a unique id is never changed");
        final HashSet<String> ids = new HashSet<>();
        for (int i = 0; i < out.size(); i++) {
            final String id = out.get(i).getAsJsonObject().get("id").getAsString();
            assertFalse(id.isBlank());
            assertTrue(ids.add(id), "ids must be unique: " + id);
            assertEquals(String.valueOf(i + 1), out.get(i).getAsJsonObject().get("name").getAsString(), "order and data kept");
        }
    }

    @Test
    void repairedWaypointsPassTheValidator() {
        final JsonArray out = repaired(
            "[{\"name\":\"a\",\"world\":\"w\",\"x\":1,\"z\":1},{\"id\":\"x\",\"name\":\"b\",\"world\":\"w\",\"x\":1,\"z\":1},"
                + "{\"id\":\"x\",\"name\":\"c\",\"world\":\"w\",\"x\":1,\"z\":1}]",
            true
        );
        assertNull(AdminDataValidator.validateWaypoints(out));
    }

    @Test
    void legacyZonesWithoutIdAreLeftAloneButRepeatedIdsAreFixed() {
        assertNull(AdminDataMigration.repairIds("[{\"name\":\"a\"},{\"name\":\"b\"}]", false, "zone_"));
        final JsonArray out = repaired("[{\"id\":\"z\",\"name\":\"a\"},{\"id\":\"z\",\"name\":\"b\"},{\"name\":\"c\"}]", false);
        assertFalse(out.get(1).getAsJsonObject().get("id").getAsString().equals("z"));
        assertFalse(out.get(2).getAsJsonObject().has("id"), "a legacy zone without id stays without id");
    }

    @Test
    void repairDoesNothingWhenIdsAreFineOrTheTextIsNotAList() {
        assertNull(AdminDataMigration.repairIds("[]", true, "wp_"));
        assertNull(AdminDataMigration.repairIds("[{\"id\":\"a\"},{\"id\":\"b\"}]", true, "wp_"));
        assertNull(AdminDataMigration.repairIds("", true, "wp_"));
        assertNull(AdminDataMigration.repairIds("{\"id\":1}", true, "wp_"));
        assertNull(AdminDataMigration.repairIds("[1,", true, "wp_"));
    }
}
