const POLL_ENDPOINTS = [
    "tiles/chat.json",
    "tiles/stats.json",
    "api/pings",
    "api/waypoints",
    "api/zones",
];

let installed = false;

/**
 * Prevents redundant background HTTP polling when the browser tab is hidden
 * and deduplicates overlapping in-flight GET requests to the same polling endpoint.
 */
export function installPollingGuard() {
    if (installed || typeof window === "undefined" || typeof window.fetch !== "function") {
        return;
    }
    installed = true;

    const nativeFetch = window.fetch.bind(window);
    const inFlight = new Map();

    window.fetch = (input, init) => {
        const method = (init?.method || "GET").toUpperCase();
        const url = typeof input === "string" ? input : input instanceof Request ? input.url : "";

        if (method === "GET") {
            const matched = POLL_ENDPOINTS.find((ep) => url.includes(ep));
            if (matched) {
                // Skip background polling while tab is hidden (return 204-like empty response)
                if (document.visibilityState === "hidden") {
                    return Promise.resolve(new Response(null, { status: 204 }));
                }
                // Deduplicate concurrent identical GET requests
                if (inFlight.has(matched)) {
                    return inFlight.get(matched).then((res) => res.clone());
                }
                const req = nativeFetch(input, init).finally(() => {
                    inFlight.delete(matched);
                });
                inFlight.set(matched, req);
                return req.then((res) => res.clone());
            }
        }

        return nativeFetch(input, init);
    };
}
