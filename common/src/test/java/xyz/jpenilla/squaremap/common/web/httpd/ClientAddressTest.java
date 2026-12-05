package xyz.jpenilla.squaremap.common.web.httpd;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.net.InetAddress;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import org.junit.jupiter.api.Test;

class ClientAddressTest {
    private static final List<ClientAddress.Network> LOOPBACK = ClientAddress.parseNetworks(
        List.of("127.0.0.0/8", "::1"), bad -> { }
    );

    private static InetAddress ip(final String text) throws Exception {
        return InetAddress.getByName(text);
    }

    private static Function<String, String> headers(final String name, final String value) {
        return Map.of(name, value)::get;
    }

    @Test
    void trustedProxyMayNameTheVisitor() throws Exception {
        assertEquals("203.0.113.9", ClientAddress.resolve(
            ip("127.0.0.1"), headers("CF-Connecting-IP", "203.0.113.9"), LOOPBACK, "CF-Connecting-IP"));
    }

    @Test
    void headerFromAnUntrustedSourceIsIgnored() throws Exception {
        assertEquals("198.51.100.4", ClientAddress.resolve(
            ip("198.51.100.4"), headers("CF-Connecting-IP", "10.9.9.9"), LOOPBACK, "CF-Connecting-IP"));
    }

    @Test
    void dockerNetworkCanBeTrustedWithARange() throws Exception {
        final List<ClientAddress.Network> docker = ClientAddress.parseNetworks(List.of("172.16.0.0/12"), bad -> { });
        assertEquals("203.0.113.9", ClientAddress.resolve(
            ip("172.17.0.1"), headers("CF-Connecting-IP", "203.0.113.9"), docker, "CF-Connecting-IP"));
        assertEquals("172.32.0.1", ClientAddress.resolve(
            ip("172.32.0.1"), headers("CF-Connecting-IP", "203.0.113.9"), docker, "CF-Connecting-IP"));
    }

    @Test
    void missingOrGarbageHeaderFallsBackToTheConnectionAddress() throws Exception {
        assertEquals("127.0.0.1", ClientAddress.resolve(ip("127.0.0.1"), name -> null, LOOPBACK, "CF-Connecting-IP"));
        assertEquals("127.0.0.1", ClientAddress.resolve(
            ip("127.0.0.1"), headers("CF-Connecting-IP", "not an ip\nWARN fake log line"), LOOPBACK, "CF-Connecting-IP"));
        assertEquals("127.0.0.1", ClientAddress.resolve(
            ip("127.0.0.1"), headers("CF-Connecting-IP", "example.com"), LOOPBACK, "CF-Connecting-IP"));
    }

    @Test
    void forwardedForUsesTheLastEntryAddedByTheProxy() throws Exception {
        assertEquals("203.0.113.9", ClientAddress.resolve(
            ip("127.0.0.1"), headers("X-Forwarded-For", "10.1.1.1, 10.2.2.2, 203.0.113.9"), LOOPBACK, "X-Forwarded-For"));
    }

    @Test
    void ipv6IsWrittenInOneCanonicalForm() throws Exception {
        final String a = ClientAddress.resolve(
            ip("127.0.0.1"), headers("CF-Connecting-IP", "2001:db8::1"), LOOPBACK, "CF-Connecting-IP");
        final String b = ClientAddress.resolve(
            ip("127.0.0.1"), headers("CF-Connecting-IP", "2001:0db8:0:0:0:0:0:1"), LOOPBACK, "CF-Connecting-IP");
        assertEquals(a, b);
    }

    @Test
    void invalidTrustedEntriesAreReportedAndSkipped() {
        final List<String> bad = new ArrayList<>();
        final List<ClientAddress.Network> parsed = ClientAddress.parseNetworks(
            List.of("172.17.0.1", "example.com", "10.0.0.0/99", "10.0.0.0/x", ""), bad::add);
        assertEquals(1, parsed.size());
        assertEquals(List.of("example.com", "10.0.0.0/99", "10.0.0.0/x", ""), bad);
    }

    @Test
    void literalParsingNeverAcceptsHostNames() {
        assertNull(ClientAddress.parseLiteral("localhost"));
        assertNull(ClientAddress.parseLiteral("999.1.1.1"));
        assertNull(ClientAddress.parseLiteral("010.1.1.1"));
        assertNotNull(ClientAddress.parseLiteral("192.168.0.1"));
        assertNotNull(ClientAddress.parseLiteral("::1"));
    }
}
