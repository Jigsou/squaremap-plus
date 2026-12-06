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
            "[{\"id\":\"a\",\"world\":\"w\",\"x\":1,\"z\":1}]",
            "[{\"id\":\"a\",\"name\":\"  \",\"world\":\"w\",\"x\":1,\"z\":1}]",
            "[{\"id\":\"a\",\"name\":5,\"world\":\"w\",\"x\":1,\"z\":1}]",
            "[{\"id\":\"a\",\"name\":\"a\",\"world\":\"w\",\"x\":\"1\",\"z\":1}]",
            "[{\"id\":\"a\",\"name\":\"a\",\"world\":\"w\",\"x\":1e999,\"z\":1}]",
            "[{\"id\":\"a\",\"name\":\"a\",\"world\":\"w\",\"x\":NaN,\"z\":1}]",
            "[{\"id\":\"a\",\"name\":\"a\",\"world\":\"w\",\"x\":1}]",
            "[{\"id\":\"a\",\"name\":\"a\",\"world\":\"w\",\"x\":1,\"z\":1,\"visible\":\"yes\"}]",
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

    @Test
    void refusesColorsThatAreNotPlainHex() {
        final String css = "red;background:url(https://example.invalid/x)";
        assertNotNull(AdminDataValidator.validateWaypoints(arr(
            "[{\"id\":\"a\",\"name\":\"A\",\"world\":\"w\",\"x\":1,\"z\":1,\"color\":\"" + css + "\"}]")));
        assertNotNull(AdminDataValidator.validateZones(arr(
            "[{\"name\":\"Z\",\"world\":\"w\",\"color\":\"" + css + "\",\"points\":[[0,0],[1,0],[0,1]]}]")));
    }

    @Test
    void acceptsHexColorsAndOldDataWithoutColor() {
        assertNull(AdminDataValidator.validateWaypoints(arr(
            "[{\"id\":\"a\",\"name\":\"A\",\"world\":\"w\",\"x\":1,\"z\":1,\"color\":\"#ffaa00\"},"
                + "{\"id\":\"b\",\"name\":\"B\",\"world\":\"w\",\"x\":1,\"z\":1,\"color\":\"#fa0\"},"
                + "{\"id\":\"c\",\"name\":\"C\",\"world\":\"w\",\"x\":1,\"z\":1,\"color\":\"\"},"
                + "{\"id\":\"d\",\"name\":\"D\",\"world\":\"w\",\"x\":1,\"z\":1}]")));
    }

    private static String wp(final String id) {
        return "{" + id + "\"name\":\"a\",\"world\":\"w\",\"x\":1,\"z\":1}";
    }

    @Test
    void waypointsNeedAnIdThatIsText() {
        for (final String missing : new String[]{"", "\"id\":\"\",", "\"id\":\"  \",", "\"id\":null,", "\"id\":5,"}) {
            assertNotNull(AdminDataValidator.validateWaypoints(arr("[" + wp(missing) + "]")), missing);
        }
        assertNull(AdminDataValidator.validateWaypoints(arr("[" + wp("\"id\":\"wp_1\",") + "]")));
    }

    @Test
    void waypointIdsMustBeUnique() {
        final String error = AdminDataValidator.validateWaypoints(
            arr("[" + wp("\"id\":\"wp_1\",") + "," + wp("\"id\":\"wp_2\",") + "," + wp("\"id\":\"wp_1\",") + "]"));
        assertNotNull(error);
        assertTrue(error.contains("waypoint #2"), error);
        assertTrue(error.contains("wp_1"), error);
        assertNull(AdminDataValidator.validateWaypoints(
            arr("[" + wp("\"id\":\"wp_1\",") + "," + wp("\"id\":\"WP_1\",") + "]")), "ids are case sensitive");
    }

    private static String zone(final String id) {
        return "{" + id + "\"name\":\"z\",\"world\":\"w\",\"points\":[[0,0],[1,0],[1,1]]}";
    }

    @Test
    void zoneIdsMustBeUniqueButMayBeMissing() {
        assertNull(AdminDataValidator.validateZones(arr("[" + zone("") + "," + zone("") + "]")), "legacy zones without id");
        assertNull(AdminDataValidator.validateZones(arr("[" + zone("\"id\":\"a\",") + "," + zone("\"id\":\"b\",") + "]")));
        final String error = AdminDataValidator.validateZones(arr("[" + zone("\"id\":\"a\",") + "," + zone("\"id\":\"a\",") + "]"));
        assertNotNull(error);
        assertTrue(error.contains("zone #1"), error);
    }
}
