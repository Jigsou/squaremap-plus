package xyz.jpenilla.squaremap.common.web.httpd;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class AtomicWriteTest {
    @TempDir
    Path dir;

    @Test
    void writesNewFileAndCreatesMissingFolders() throws Exception {
        final Path file = this.dir.resolve("a").resolve("b").resolve("data.json");
        AdminAuthService.writeAtomic(file, "[1,2,3]");
        assertEquals("[1,2,3]", Files.readString(file, StandardCharsets.UTF_8));
    }

    @Test
    void replacesAnExistingFileCompletely() throws Exception {
        final Path file = this.dir.resolve("data.json");
        Files.writeString(file, "a much longer old content that must disappear completely");
        AdminAuthService.writeAtomic(file, "[]");
        assertEquals("[]", Files.readString(file, StandardCharsets.UTF_8));
    }

    @Test
    void keepsAccentsAndLargeContentIntact() throws Exception {
        final Path file = this.dir.resolve("data.json");
        final String content = "[\"é€😀\"]" + "x".repeat(300_000);
        AdminAuthService.writeAtomic(file, content);
        assertEquals(content, Files.readString(file, StandardCharsets.UTF_8));
    }

    @Test
    void leavesNoTemporaryFileBehind() throws Exception {
        final Path file = this.dir.resolve("data.json");
        AdminAuthService.writeAtomic(file, "[]");
        AdminAuthService.writeAtomic(file, "[1]");
        try (Stream<Path> files = Files.list(this.dir)) {
            assertTrue(files.allMatch(p -> p.getFileName().toString().equals("data.json")));
        }
    }
}
