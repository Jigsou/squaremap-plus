package xyz.jpenilla.squaremap.common.updatechecker;

import java.util.Arrays;
import org.checkerframework.checker.nullness.qual.NonNull;
import org.checkerframework.checker.nullness.qual.Nullable;
import org.checkerframework.framework.qual.DefaultQualifier;

/**
 * A release number such as {@code 2.5.0}, {@code v2.5.0} or {@code 2.5.0-rc1} (only the numbers before the first
 * {@code -} or {@code +} count). Missing parts count as 0, so {@code 2.5} equals {@code 2.5.0}.
 */
@DefaultQualifier(NonNull.class)
final class VersionNumber implements Comparable<VersionNumber> {
    private static final int MAX_DIGITS = 9;

    private final int[] parts;

    private VersionNumber(final int[] parts) {
        this.parts = parts;
    }

    /** @return the number, or null when the text is not a dotted number */
    static @Nullable VersionNumber parse(final @Nullable String text) {
        if (text == null) {
            return null;
        }
        String value = text.trim();
        if (value.startsWith("v") || value.startsWith("V")) {
            value = value.substring(1);
        }
        final int cut = firstIndexOfAny(value, '-', '+');
        if (cut >= 0) {
            value = value.substring(0, cut);
        }
        if (value.isEmpty()) {
            return null;
        }
        final String[] pieces = value.split("\\.", -1);
        final int[] parts = new int[pieces.length];
        for (int i = 0; i < pieces.length; i++) {
            final String piece = pieces[i];
            if (piece.isEmpty() || piece.length() > MAX_DIGITS) {
                return null;
            }
            for (int c = 0; c < piece.length(); c++) {
                if (piece.charAt(c) < '0' || piece.charAt(c) > '9') {
                    return null;
                }
            }
            parts[i] = Integer.parseInt(piece);
        }
        return new VersionNumber(parts);
    }

    private static int firstIndexOfAny(final String text, final char a, final char b) {
        for (int i = 0; i < text.length(); i++) {
            if (text.charAt(i) == a || text.charAt(i) == b) {
                return i;
            }
        }
        return -1;
    }

    @Override
    public int compareTo(final VersionNumber other) {
        final int length = Math.max(this.parts.length, other.parts.length);
        for (int i = 0; i < length; i++) {
            final int mine = i < this.parts.length ? this.parts[i] : 0;
            final int theirs = i < other.parts.length ? other.parts[i] : 0;
            if (mine != theirs) {
                return Integer.compare(mine, theirs);
            }
        }
        return 0;
    }

    @Override
    public boolean equals(final @Nullable Object o) {
        return o instanceof VersionNumber other && this.compareTo(other) == 0;
    }

    @Override
    public int hashCode() {
        int end = this.parts.length;
        while (end > 0 && this.parts[end - 1] == 0) {
            end--;
        }
        return Arrays.hashCode(Arrays.copyOf(this.parts, end));
    }
}
