package xyz.jpenilla.squaremap.common.updatechecker;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.io.IOException;
import org.junit.jupiter.api.Test;

class GitHubReleasesTest {
    private static final String REPO = "Jigsou/squaremap-plus";

    private static GitHubReleases.Summary run(final String json, final String current) throws IOException {
        return GitHubReleases.summarize(json, REPO, VersionNumber.parse(current));
    }

    private static String release(final String tag, final String extra) {
        return "{\"tag_name\":\"" + tag + "\",\"html_url\":\"https://github.com/" + REPO + "/releases/tag/" + tag + "\"" + extra + "}";
    }

    @Test
    void upToDateReportsNothing() throws IOException {
        final var summary = run("[" + release("v2.5.0", "") + "," + release("2.4.0", "") + "]", "2.5.0");
        assertEquals(0, summary.newerCount());
        assertNull(summary.latestTag());
    }

    @Test
    void reportsHowManyAreNewerAndTheBestOne() throws IOException {
        final var summary = run("[" + release("v2.6.0", "") + "," + release("v2.5.0", "") + "," + release("2.4.0", "") + "]", "2.4.0");
        assertEquals(2, summary.newerCount());
        assertEquals("v2.6.0", summary.latestTag());
        assertEquals("https://github.com/" + REPO + "/releases/tag/v2.6.0", summary.latestUrl());
    }

    @Test
    void ordersByNumberNotByPosition() throws IOException {
        final var summary = run("[" + release("v2.5.0", "") + "," + release("v2.10.0", "") + "]", "2.4.0");
        assertEquals("v2.10.0", summary.latestTag());
    }

    @Test
    void draftsPreReleasesAndOddTagsAreIgnored() throws IOException {
        final var summary = run("[" + release("v9.0.0", ",\"draft\":true") + "," + release("v8.0.0", ",\"prerelease\":true") + ","
            + release("nightly", "") + "," + release("v2.5.0", ",\"draft\":false,\"prerelease\":false") + "]", "2.4.0");
        assertEquals(1, summary.newerCount());
        assertEquals("v2.5.0", summary.latestTag());
    }

    @Test
    void aLinkToAnotherSiteIsReplacedByTheReleasesPage() throws IOException {
        final var summary = run("[{\"tag_name\":\"v2.5.0\",\"html_url\":\"https://evil.example/download\"}]", "2.4.0");
        assertEquals("https://github.com/" + REPO + "/releases", summary.latestUrl());
    }

    @Test
    void tagsWithControlCharactersAreIgnored() throws IOException {
        final var summary = run("[{\"tag_name\":\"v2.5.0\\n[ERROR] fake\"}]", "2.4.0");
        assertNull(VersionNumber.parse("v2.5.0\n[ERROR] fake"));
        assertEquals(0, summary.newerCount());
    }

    @Test
    void badAnswersAreErrors() {
        assertThrows(IOException.class, () -> run("not json", "2.4.0"));
        assertThrows(IOException.class, () -> run("{\"message\":\"rate limited\"}", "2.4.0"));
        assertThrows(IOException.class, () -> run("[{\"no_tag\":1}]", "2.4.0"));
    }
}
