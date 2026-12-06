package xyz.jpenilla.squaremap.common.updatechecker;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class VersionNumberTest {
    private static VersionNumber v(final String text) {
        final VersionNumber number = VersionNumber.parse(text);
        assertNotNull(number, text);
        return number;
    }

    @Test
    void theLetterVAndMissingPartsDoNotMatter() {
        assertEquals(v("2.5.0"), v("v2.5.0"));
        assertEquals(v("2.5"), v("2.5.0"));
        assertEquals(v("2.5.0").hashCode(), v("2.5").hashCode());
    }

    @Test
    void comparesNumbersNotText() {
        assertTrue(v("2.10.0").compareTo(v("2.9.9")) > 0);
        assertTrue(v("2.5.1").compareTo(v("2.5.0")) > 0);
        assertTrue(v("3.0.0").compareTo(v("2.99.99")) > 0);
        assertTrue(v("2.4.0").compareTo(v("v2.5.0")) < 0);
    }

    @Test
    void textAfterADashOrPlusIsIgnored() {
        assertEquals(v("2.5.0"), v("2.5.0-rc1"));
        assertEquals(v("2.5.0"), v("2.5.0+abc1234"));
    }

    @Test
    void notANumberGivesNull() {
        assertNull(VersionNumber.parse(null));
        assertNull(VersionNumber.parse(""));
        assertNull(VersionNumber.parse("v"));
        assertNull(VersionNumber.parse("latest"));
        assertNull(VersionNumber.parse("2..5"));
        assertNull(VersionNumber.parse("2.x.0"));
        assertNull(VersionNumber.parse("99999999999.0"));
    }
}
