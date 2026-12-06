package xyz.jpenilla.squaremap.common.updatechecker;

import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import org.apache.logging.log4j.Logger;
import org.checkerframework.checker.nullness.qual.NonNull;
import org.checkerframework.checker.nullness.qual.Nullable;
import org.checkerframework.framework.qual.DefaultQualifier;
import xyz.jpenilla.squaremap.common.config.Messages;

/** Compares the running version with the releases published on GitHub (release builds, not development builds). */
@DefaultQualifier(NonNull.class)
record GitHubReleaseUpdateChecker(Logger logger, String githubRepo, String currentVersion) {
    public void checkVersion() {
        final @Nullable VersionNumber current = VersionNumber.parse(this.currentVersion);
        if (current == null) {
            this.logger.warn("Cannot compare version '{}' with the published releases, cannot check for updates.", this.currentVersion);
            return;
        }

        final GitHubReleases.Summary summary;
        try {
            summary = GitHubReleases.summarize(this.fetchReleases(), this.githubRepo, current);
        } catch (final IOException e) {
            this.logger.warn("Failed to list releases, cannot check for updates.", e);
            return;
        }

        if (summary.newerCount() == 0 || summary.latestTag() == null) {
            return;
        }
        this.logger.info(Messages.UPDATE_CHECKER_BEHIND_RELEASES.replace("<behind>", String.valueOf(summary.newerCount())));
        this.logger.info(
            Messages.UPDATE_CHECKER_DOWNLOAD_RELEASE
                .replace("<latest>", summary.latestTag())
                .replace("<link>", summary.latestUrl())
        );
    }

    private String fetchReleases() throws IOException {
        final URI uri = URI.create("https://api.github.com/repos/%s/releases?per_page=30".formatted(this.githubRepo));
        final HttpRequest request = HttpRequest.newBuilder(uri)
            .timeout(UpdateChecker.REQUEST_TIMEOUT)
            .header("Accept", "application/vnd.github+json")
            .header("User-Agent", UpdateChecker.userAgent(this.currentVersion))
            .GET()
            .build();

        final HttpResponse<InputStream> response;
        try {
            response = UpdateChecker.HTTP_CLIENT.send(request, HttpResponse.BodyHandlers.ofInputStream());
        } catch (final InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("Interrupted while fetching releases from GitHub", e);
        }

        final byte[] responseBytes;
        try (InputStream body = response.body()) {
            if (response.statusCode() != HttpURLConnection.HTTP_OK) {
                throw new IOException("GitHub returned HTTP " + response.statusCode());
            }
            responseBytes = body.readNBytes(UpdateChecker.MAX_RESPONSE_SIZE + 1);
        }
        if (responseBytes.length > UpdateChecker.MAX_RESPONSE_SIZE) {
            throw new IOException("GitHub response exceeded maximum size of " + UpdateChecker.MAX_RESPONSE_SIZE + " bytes");
        }
        return new String(responseBytes, StandardCharsets.UTF_8);
    }
}
