package xyz.jpenilla.squaremap.common.updatechecker;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonSyntaxException;
import java.io.IOException;
import org.checkerframework.checker.nullness.qual.NonNull;
import org.checkerframework.checker.nullness.qual.Nullable;
import org.checkerframework.framework.qual.DefaultQualifier;
import xyz.jpenilla.squaremap.common.util.Json;

/** Reads the list of releases returned by the GitHub API. Kept apart from the network code so it can be tested. */
@DefaultQualifier(NonNull.class)
final class GitHubReleases {
    private GitHubReleases() {
    }

    /**
     * @param newerCount how many published releases are newer than the running version
     * @param latestTag  the tag of the newest one, or null when there is none
     * @param latestUrl  where to download it
     */
    record Summary(int newerCount, @Nullable String latestTag, String latestUrl) {
    }

    /**
     * Drafts and pre-releases are ignored, and so are tags that are not a dotted number.
     *
     * @param json    the answer of {@code /repos/{repo}/releases}
     * @param repo    for example {@code Jigsou/squaremap-plus}
     * @param current the running version
     */
    static Summary summarize(final String json, final String repo, final VersionNumber current) throws IOException {
        final String defaultUrl = "https://github.com/%s/releases".formatted(repo);
        final JsonArray releases;
        try {
            releases = Json.gson().fromJson(json, JsonArray.class);
        } catch (final JsonSyntaxException e) {
            throw new IOException("Invalid response from GitHub", e);
        }
        if (releases == null) {
            throw new IOException("Empty response from GitHub");
        }

        int newer = 0;
        @Nullable VersionNumber best = null;
        @Nullable String bestTag = null;
        String bestUrl = defaultUrl;
        try {
            for (final JsonElement element : releases) {
                final JsonObject release = element.getAsJsonObject();
                if (isTrue(release, "draft") || isTrue(release, "prerelease")) {
                    continue;
                }
                final String tag = release.get("tag_name").getAsString();
                final @Nullable VersionNumber number = VersionNumber.parse(tag);
                if (number == null || number.compareTo(current) <= 0) {
                    continue;
                }
                newer++;
                if (best == null || number.compareTo(best) > 0) {
                    best = number;
                    bestTag = printable(tag);
                    bestUrl = releaseUrl(release, repo, defaultUrl);
                }
            }
        } catch (final RuntimeException e) {
            throw new IOException("Invalid response from GitHub", e);
        }
        return new Summary(newer, bestTag, bestUrl);
    }

    private static boolean isTrue(final JsonObject object, final String key) {
        final @Nullable JsonElement value = object.get(key);
        return value != null && value.isJsonPrimitive() && value.getAsJsonPrimitive().isBoolean() && value.getAsBoolean();
    }

    /** Only a link to a page of this repository is shown; anything else is replaced by the releases page. */
    private static String releaseUrl(final JsonObject release, final String repo, final String fallback) {
        final @Nullable JsonElement url = release.get("html_url");
        if (url != null && url.isJsonPrimitive() && url.getAsJsonPrimitive().isString()) {
            final String text = url.getAsString();
            if (text.startsWith("https://github.com/" + repo + "/") && text.chars().allMatch(c -> c > 0x20 && c < 0x7F)) {
                return text;
            }
        }
        return fallback;
    }

    /** Removes control characters so a tag name can never break a log line. */
    private static String printable(final String text) {
        return text.replaceAll("\\p{Cntrl}", "");
    }
}
