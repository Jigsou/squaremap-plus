package xyz.jpenilla.squaremap.common.web.httpd;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Pattern;
import org.checkerframework.checker.nullness.qual.Nullable;

/** Validates waypoint and zone lists before they are written to disk. */
final class AdminDataValidator {
    static final int MAX_NAME_LENGTH = 128;
    static final int MAX_WORLD_LENGTH = 256;
    static final int MAX_TEXT_LENGTH = 1024;
    static final int MAX_ZONE_POINTS = 4096;
    /** #rgb, #rgba, #rrggbb or #rrggbbaa. Anything else could add CSS (for example a remote image) in the page. */
    private static final Pattern HEX_COLOR = Pattern.compile("#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})");

    private AdminDataValidator() {
    }

    /** @return an error message, or {@code null} if the list is valid */
    static @Nullable String validateWaypoints(final JsonArray array) {
        final Set<String> ids = new HashSet<>();
        for (int i = 0; i < array.size(); i++) {
            final String prefix = "waypoint #" + i + ": ";
            final JsonElement el = array.get(i);
            if (!el.isJsonObject()) {
                return prefix + "must be an object";
            }
            final JsonObject o = el.getAsJsonObject();
            String err = requireText(o, "id", MAX_TEXT_LENGTH);
            if (err == null) {
                err = uniqueId(o, ids);
            }
            if (err == null) {
                err = requireText(o, "name", MAX_NAME_LENGTH);
            }
            if (err == null) {
                err = requireText(o, "world", MAX_WORLD_LENGTH);
            }
            if (err == null) {
                err = requireFinite(o, "x");
            }
            if (err == null) {
                err = requireFinite(o, "z");
            }
            if (err == null) {
                err = optionalStrings(o, "icon", "color", "description");
            }
            if (err == null) {
                err = optionalColor(o);
            }
            if (err == null && o.has("visible") && !o.get("visible").isJsonNull()
                && !(o.get("visible").isJsonPrimitive() && o.get("visible").getAsJsonPrimitive().isBoolean())) {
                err = "visible must be a boolean";
            }
            if (err != null) {
                return prefix + err;
            }
        }
        return null;
    }

    /**
     * @return an error message, or {@code null} if the list is valid. Zones without {@code id} are accepted (legacy),
     *     but an id that is present must be unique.
     */
    static @Nullable String validateZones(final JsonArray array) {
        final Set<String> ids = new HashSet<>();
        for (int i = 0; i < array.size(); i++) {
            final String prefix = "zone #" + i + ": ";
            final JsonElement el = array.get(i);
            if (!el.isJsonObject()) {
                return prefix + "must be an object";
            }
            final JsonObject o = el.getAsJsonObject();
            String err = requireText(o, "name", MAX_NAME_LENGTH);
            if (err == null) {
                err = requireText(o, "world", MAX_WORLD_LENGTH);
            }
            if (err == null) {
                err = optionalStrings(o, "id", "color");
            }
            if (err == null) {
                err = uniqueId(o, ids);
            }
            if (err == null) {
                err = optionalColor(o);
            }
            if (err == null) {
                err = validatePoints(o.get("points"));
            }
            if (err != null) {
                return prefix + err;
            }
        }
        return null;
    }

    private static @Nullable String validatePoints(final @Nullable JsonElement points) {
        if (points == null || !points.isJsonArray()) {
            return "points must be an array";
        }
        final JsonArray arr = points.getAsJsonArray();
        if (arr.size() < 3) {
            return "a zone needs at least 3 points";
        }
        if (arr.size() > MAX_ZONE_POINTS) {
            return "too many points";
        }
        for (final JsonElement p : arr) {
            if (!p.isJsonArray() || p.getAsJsonArray().size() != 2
                || !isFiniteNumber(p.getAsJsonArray().get(0)) || !isFiniteNumber(p.getAsJsonArray().get(1))) {
                return "each point must be [x, z] with finite numbers";
            }
        }
        return null;
    }

    /** A non-empty id must not be used by an earlier entry: deleting or editing by id would hit several entries. */
    private static @Nullable String uniqueId(final JsonObject o, final Set<String> seen) {
        final JsonElement el = o.get("id");
        if (el == null || !el.isJsonPrimitive() || !el.getAsJsonPrimitive().isString() || el.getAsString().isBlank()) {
            return null;
        }
        return seen.add(el.getAsString()) ? null : "id \"" + abbreviate(el.getAsString()) + "\" is used more than once";
    }

    private static String abbreviate(final String text) {
        return text.length() <= 40 ? text : text.substring(0, 40) + "...";
    }

    private static @Nullable String requireText(final JsonObject o, final String key, final int maxLength) {
        final JsonElement el = o.get(key);
        if (el == null || !el.isJsonPrimitive() || !el.getAsJsonPrimitive().isString()) {
            return key + " must be a string";
        }
        final String value = el.getAsString();
        if (value.isBlank()) {
            return key + " must not be empty";
        }
        if (value.length() > maxLength) {
            return key + " is too long";
        }
        return null;
    }

    private static @Nullable String requireFinite(final JsonObject o, final String key) {
        return isFiniteNumber(o.get(key)) ? null : key + " must be a finite number";
    }

    private static @Nullable String optionalStrings(final JsonObject o, final String... keys) {
        for (final String key : keys) {
            final JsonElement el = o.get(key);
            if (el == null || el.isJsonNull()) {
                continue;
            }
            if (!el.isJsonPrimitive() || !el.getAsJsonPrimitive().isString()) {
                return key + " must be a string";
            }
            if (el.getAsString().length() > MAX_TEXT_LENGTH) {
                return key + " is too long";
            }
        }
        return null;
    }

    /** The color, when present, must be a plain hex color (an empty text is still accepted for old data). */
    private static @Nullable String optionalColor(final JsonObject o) {
        final JsonElement el = o.get("color");
        if (el == null || el.isJsonNull()) {
            return null;
        }
        final String value = el.getAsString();
        return value.isEmpty() || HEX_COLOR.matcher(value).matches() ? null : "color must be a hex color like #ffaa00";
    }

    static boolean isFiniteNumber(final @Nullable JsonElement el) {
        if (el == null || !el.isJsonPrimitive() || !el.getAsJsonPrimitive().isNumber()) {
            return false;
        }
        try {
            return Double.isFinite(el.getAsDouble());
        } catch (final NumberFormatException e) {
            return false;
        }
    }
}
