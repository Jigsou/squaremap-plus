package xyz.jpenilla.squaremap.common.web.httpd;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.checkerframework.checker.nullness.qual.Nullable;
import xyz.jpenilla.squaremap.common.util.Json;

/** One-time moves and repairs of the waypoint and zone files at startup. */
final class AdminDataMigration {
    private AdminDataMigration() {
    }

    enum CopyResult { COPIED, TARGET_EXISTS, NO_OLD_FILE, OLD_FILE_INVALID }

    /**
     * Copies the file from its old place (inside the web folder) to its new place, unless the new file already exists.
     * The bytes are copied exactly, so the version (ETag) of the list does not change. The old file is not touched.
     * A file that is not a valid JSON list is not copied.
     */
    static CopyResult copyLegacyIfMissing(final Path target, final Path legacy) throws IOException {
        if (Files.exists(target)) {
            return CopyResult.TARGET_EXISTS;
        }
        if (!Files.isRegularFile(legacy)) {
            return CopyResult.NO_OLD_FILE;
        }
        final @Nullable String text = decodeJsonList(Files.readAllBytes(legacy));
        if (text == null) {
            return CopyResult.OLD_FILE_INVALID;
        }
        AdminAuthService.writeAtomic(target, text);
        return CopyResult.COPIED;
    }

    /** The text if the bytes are valid UTF-8 holding a JSON array, otherwise null. */
    private static @Nullable String decodeJsonList(final byte[] bytes) {
        try {
            final String text = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
            return JsonParser.parseString(text).isJsonArray() ? text : null;
        } catch (final IOException | RuntimeException e) {
            return null;
        }
    }

    /**
     * Gives a new id to every entry whose id is not a text, is repeated (the first one keeps it), or is missing
     * when {@code idRequired}. Entries with a valid, unique id are never changed.
     *
     * @param json       the content of the file
     * @param idRequired false for legacy zones: they may have no id at all (the page makes one up)
     * @param prefix     start of the new ids
     * @return the repaired JSON text, or null when nothing needed repair or the text is not a JSON list
     */
    static @Nullable String repairIds(final String json, final boolean idRequired, final String prefix) {
        final JsonElement parsed;
        try {
            parsed = JsonParser.parseString(json);
        } catch (final RuntimeException e) {
            return null;
        }
        if (!parsed.isJsonArray()) {
            return null;
        }
        final JsonArray array = parsed.getAsJsonArray();
        final Set<String> used = new HashSet<>();
        final List<JsonObject> toFix = new ArrayList<>();
        for (final JsonElement el : array) {
            if (!el.isJsonObject()) {
                continue;
            }
            final JsonObject o = el.getAsJsonObject();
            final @Nullable JsonElement id = o.get("id");
            if (id == null || id.isJsonNull()) {
                if (idRequired) {
                    toFix.add(o);
                }
            } else if (!id.isJsonPrimitive() || !id.getAsJsonPrimitive().isString()) {
                toFix.add(o);
            } else if (id.getAsString().isBlank()) {
                if (idRequired) {
                    toFix.add(o);
                }
            } else if (!used.add(id.getAsString())) {
                toFix.add(o);
            }
        }
        if (toFix.isEmpty()) {
            return null;
        }
        final String stamp = Long.toString(System.currentTimeMillis(), 36);
        int counter = 0;
        for (final JsonObject o : toFix) {
            String candidate;
            do {
                candidate = prefix + stamp + "_" + (++counter);
            } while (!used.add(candidate));
            o.addProperty("id", candidate);
        }
        return Json.gson().toJson(array);
    }
}
