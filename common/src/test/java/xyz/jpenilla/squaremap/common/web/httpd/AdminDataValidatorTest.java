package xyz.jpenilla.squaremap.common.web.httpd;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.google.gson.JsonArray;
import com.google.gson.JsonParser;
import org.junit.jupiter.api.Test;

class AdminDataValidatorTest {
    private static JsonArray arr(final String json) {
        return JsonParser.parseString(json).getAsJsonArray();
    }

    @Test
    void acceptsValidWaypoints() {
        assertNull(AdminDataValidator.validateWaypoints(arr("[]")));
        assertNull(AdminDataValidator.validateWaypoints(arr(
            "[{\"id\":\"wp_1\",\"name\":\"Base\",\"world\":\"minecraft:overworld\",\"x\":10,\"z\":-5.5,"
                + "\"icon\":\"star\",\"color\":\"#ffaa00\",\"description\":\"\",\"visible\":true}]")));
    }

    @Test
    void rejectsBadWaypoints() {
        final String[] bad = {
            "[1]",
            "[{\"world\":\"w\",\"x\":1,\"z\":1}]",
            "[{\"name\":\"  \",\"world\":\"w\",\"x\":1,\"z\":1}]",
            "[{\"name\":5,\"world\":\"w\",\"x\":1,\"z\":1}]",
            "[{\"name\":\"a\",\"world\":\"w\",\"x\":\"1\",\"z\":1}]",
            "[{\"name\":\"a\",\"world\":\"w\",\"x\":1e999,\"z\":1}]",
            "[{\"name\":\"a\",\"world\":\"w\",\"x\":NaN,\"z\":1}]",
            "[{\"name\":\"a\",\"world\":\"w\",\"x\":1}]",
            "[{\"name\":\"a\",\"world\":\"w\",\"x\":1,\"z\":1,\"visible\":\"yes\"}]",
        };
        for (final String json : bad) {
            assertNotNull(AdminDataValidator.validateWaypoints(arr(json)), json);
        }
    }

    @Test
    void acceptsLegacyZoneWithoutId() {
        assertNull(AdminDataValidator.validateZones(arr(
            "[{\"name\":\"Old\",\"world\":\"minecraft:overworld\",\"color\":\"#55aa55\",\"points\":[[0,0],[10,0],[10,10]]}]")));
    }

    @Test
    void rejectsBadZones() {
        final String[] bad = {
            "[{\"name\":\"z\",\"world\":\"w\",\"points\":[[0,0],[1,1]]}]",
            "[{\"name\":\"z\",\"world\":\"w\",\"points\":[[0,0],[1,1],[2,\"x\"]]}]",
            "[{\"name\":\"z\",\"world\":\"w\",\"points\":[[0,0],[1,1],[2]]}]",
            "[{\"name\":\"z\",\"world\":\"w\",\"points\":[[0,0],[1,1],[1e999,2]]}]",
            "[{\"name\":\"z\",\"world\":7,\"points\":[[0,0],[1,1],[2,2]]}]",
            "[{\"world\":\"w\",\"points\":[[0,0],[1,1],[2,2]]}]",
            "[{\"name\":\"z\",\"world\":\"w\"}]",
            "[{\"name\":\"z\",\"world\":\"w\",\"id\":3,\"points\":[[0,0],[1,1],[2,2]]}]",
        };
        for (final String json : bad) {
            assertNotNull(AdminDataValidator.validateZones(arr(json)), json);
        }
    }

    @Test
    void legacyDefaultPasswordDetectionIgnoresCaseAndSpaces() {
        assertTrue(AdminAuthService.isLegacyDefault("changeme"));
        assertTrue(AdminAuthService.isLegacyDefault("  ChangeMe \n"));
        assertTrue(AdminAuthService.isLegacyDefault("CHANGEME"));
        assertFalse(AdminAuthService.isLegacyDefault("changeme1"));
        assertFalse(AdminAuthService.isLegacyDefault(null));
    }
}
