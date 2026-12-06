package xyz.jpenilla.squaremap.common.web.httpd;

import com.google.gson.JsonParser;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import org.checkerframework.checker.nullness.qual.Nullable;

/** One-time moves of the waypoint and zone files at startup. */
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
}
