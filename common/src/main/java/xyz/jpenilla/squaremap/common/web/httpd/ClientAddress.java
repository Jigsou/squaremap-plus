package xyz.jpenilla.squaremap.common.web.httpd;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.regex.Pattern;
import org.checkerframework.checker.nullness.qual.Nullable;
import xyz.jpenilla.squaremap.common.Logging;
import xyz.jpenilla.squaremap.common.config.Config;

/**
 * Works out the address of the visitor.
 *
 * <p>A header such as {@code CF-Connecting-IP} is only believed when the connection itself comes from a
 * trusted proxy address (see {@code settings.internal-webserver.trusted-proxies}). Anyone else could
 * write any value in that header and escape the rate limits.</p>
 */
final class ClientAddress {
    private static final int MAX_IP_TEXT_LENGTH = 45;
    private static final Pattern IPV4 = Pattern.compile("\\d{1,3}(\\.\\d{1,3}){3}");
    private static final Pattern IPV6 = Pattern.compile("[0-9a-fA-F:.]{2,45}");

    private static volatile @Nullable List<String> parsedFrom;
    private static volatile List<Network> parsed = List.of();

    private ClientAddress() {
    }

    /** An address range such as {@code 172.16.0.0/12}. */
    record Network(byte[] address, int prefixBits) {
        boolean contains(final InetAddress other) {
            final byte[] bytes = other.getAddress();
            if (bytes.length != this.address.length) {
                return false;
            }
            int bits = this.prefixBits;
            for (int i = 0; i < bytes.length && bits > 0; i++) {
                final int take = Math.min(8, bits);
                final int mask = (0xFF << (8 - take)) & 0xFF;
                if ((bytes[i] & mask) != (this.address[i] & mask)) {
                    return false;
                }
                bits -= take;
            }
            return true;
        }
    }

    /** Address of the visitor, using the configured trusted proxies and header. */
    static String resolve(final InetAddress source, final Function<String, @Nullable String> header) {
        return resolve(source, header, trustedNetworks(), Config.HTTPD_CLIENT_IP_HEADER);
    }

    static String resolve(
        final InetAddress source,
        final Function<String, @Nullable String> header,
        final List<Network> trusted,
        final String headerName
    ) {
        if (isTrusted(source, trusted)) {
            final @Nullable String fromHeader = fromHeader(header.apply(headerName), headerName);
            if (fromHeader != null) {
                return fromHeader;
            }
        }
        return source.getHostAddress();
    }

    private static boolean isTrusted(final InetAddress source, final List<Network> trusted) {
        for (final Network network : trusted) {
            if (network.contains(source)) {
                return true;
            }
        }
        return false;
    }

    private static @Nullable String fromHeader(final @Nullable String raw, final String headerName) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String value = raw;
        if (headerName.equalsIgnoreCase("X-Forwarded-For")) {
            // Each proxy adds the address it saw at the END of the list; the first ones can be forged.
            value = value.substring(value.lastIndexOf(',') + 1);
        }
        final @Nullable InetAddress parsedAddress = parseLiteral(value.trim());
        return parsedAddress == null ? null : parsedAddress.getHostAddress();
    }

    /**
     * Parses an IP address written in digits. A host name is never accepted, so no DNS lookup can happen
     * (IPv4 is built by hand because {@code InetAddress.getByName} would turn a malformed one into a lookup).
     */
    static @Nullable InetAddress parseLiteral(final String text) {
        if (text.isEmpty() || text.length() > MAX_IP_TEXT_LENGTH) {
            return null;
        }
        try {
            if (IPV4.matcher(text).matches()) {
                final String[] parts = text.split("\\.", -1);
                final byte[] bytes = new byte[4];
                for (int i = 0; i < 4; i++) {
                    final String part = parts[i];
                    if (part.length() > 1 && part.charAt(0) == '0') {
                        return null;
                    }
                    final int value = Integer.parseInt(part);
                    if (value > 255) {
                        return null;
                    }
                    bytes[i] = (byte) value;
                }
                return InetAddress.getByAddress(bytes);
            }
            if (text.indexOf(':') >= 0 && IPV6.matcher(text).matches()) {
                // Contains a colon, so Java parses it as an IPv6 address and never asks DNS.
                return InetAddress.getByName(text);
            }
        } catch (final UnknownHostException | NumberFormatException e) {
            return null;
        }
        return null;
    }

    static @Nullable Network parseNetwork(final String entry) {
        final String trimmed = entry.trim();
        final int slash = trimmed.indexOf('/');
        final String addressText = slash >= 0 ? trimmed.substring(0, slash) : trimmed;
        final @Nullable InetAddress address = parseLiteral(addressText);
        if (address == null) {
            return null;
        }
        final byte[] bytes = address.getAddress();
        int prefix = bytes.length * 8;
        if (slash >= 0) {
            try {
                prefix = Integer.parseInt(trimmed.substring(slash + 1).trim());
            } catch (final NumberFormatException e) {
                return null;
            }
            if (prefix < 0 || prefix > bytes.length * 8) {
                return null;
            }
        }
        return new Network(bytes, prefix);
    }

    static List<Network> parseNetworks(final List<String> entries, final Consumer<String> onInvalid) {
        final List<Network> networks = new ArrayList<>();
        for (final String entry : entries) {
            final @Nullable Network network = parseNetwork(entry);
            if (network == null) {
                onInvalid.accept(entry);
            } else {
                networks.add(network);
            }
        }
        return List.copyOf(networks);
    }

    /** The configured trusted proxies, parsed again only when the configuration list changes. */
    private static List<Network> trustedNetworks() {
        final List<String> raw = Config.HTTPD_TRUSTED_PROXIES;
        if (raw != parsedFrom) {
            parsed = parseNetworks(raw, bad -> Logging.logger().warn(
                "Ignoring invalid entry '{}' in settings.internal-webserver.trusted-proxies "
                    + "(use an IP address like 172.17.0.1 or a range like 172.16.0.0/12)",
                bad.length() > 64 ? bad.substring(0, 64) : bad
            ));
            parsedFrom = raw;
        }
        return parsed;
    }
}
