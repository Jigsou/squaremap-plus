package xyz.jpenilla.squaremap.common.web.httpd;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class AdminAuthServiceTest {
    @Test
    void acceptsPrintableAsciiPasswords() {
        assertTrue(AdminAuthService.isHeaderSafePassword("Abcdef12!@#$%^&*"));
        assertTrue(AdminAuthService.isHeaderSafePassword("with some spaces ~"));
    }

    @Test
    void refusesCharactersABrowserCannotPutInAHeader() {
        assertFalse(AdminAuthService.isHeaderSafePassword("mot€depasse"));
        assertFalse(AdminAuthService.isHeaderSafePassword("pépépass1"));
        assertFalse(AdminAuthService.isHeaderSafePassword("password\n1234"));
        assertFalse(AdminAuthService.isHeaderSafePassword("emoji😀pass"));
    }
}
