package xyz.jpenilla.squaremap.common.web.httpd;

import io.undertow.server.HttpServerExchange;
import io.undertow.util.Headers;
import java.nio.charset.StandardCharsets;
import org.checkerframework.checker.nullness.qual.Nullable;

/**
 * Request body size rules shared by every POST route that reads a body.
 *
 * <p>A body must declare its size with a valid Content-Length header. Requests using
 * Transfer-Encoding (for example chunked) are refused with 411, because Undertow then reads
 * the chunked stream even when a Content-Length header is also present. The real length is
 * checked again after reading, so nothing is processed or written past the limit.</p>
 */
final class BodyLimits {
    static final String LENGTH_REQUIRED_JSON = "{\"ok\":false,\"error\":\"Content-Length required\"}";
    static final String TOO_LARGE_JSON = "{\"ok\":false,\"error\":\"Payload too large\"}";

    private BodyLimits() {
    }

    /**
     * Checks the declared body size before reading. Sends 411 or 413 and returns false when the
     * request must be refused; otherwise sets the max entity size and returns true.
     */
    static boolean checkDeclaredLength(final HttpServerExchange exchange, final int maxBytes) {
        if (exchange.getRequestHeaders().contains(Headers.TRANSFER_ENCODING)) {
            sendLengthRequired(exchange);
            return false;
        }
        final long declared = declaredLength(exchange);
        if (declared < 0) {
            sendLengthRequired(exchange);
            return false;
        }
        if (declared > maxBytes) {
            sendTooLarge(exchange);
            return false;
        }
        exchange.setMaxEntitySize(maxBytes);
        return true;
    }

    /** True when the body actually read is larger than the limit, in UTF-8 bytes. */
    static boolean exceeds(final @Nullable String body, final int maxBytes) {
        return body != null && body.getBytes(StandardCharsets.UTF_8).length > maxBytes;
    }

    static void sendTooLarge(final HttpServerExchange exchange) {
        exchange.setStatusCode(413);
        exchange.getResponseSender().send(TOO_LARGE_JSON);
    }

    private static void sendLengthRequired(final HttpServerExchange exchange) {
        exchange.setStatusCode(411);
        exchange.getResponseSender().send(LENGTH_REQUIRED_JSON);
    }

    private static long declaredLength(final HttpServerExchange exchange) {
        try {
            return exchange.getRequestContentLength();
        } catch (final NumberFormatException e) {
            return -1L;
        }
    }
}
