import L from "leaflet";
import { S } from "../Squaremap.js";

/**
 * @param {{ isDrawingZone: () => boolean }} options
 */
export function initMobileDoubleTap({ isDrawingZone }) {
    // Mobile double-tap opens the context menu instead of zooming (not while a zone is being drawn)
    const mapEl = document.getElementById("map");
    if (!mapEl) {
        return;
    }
    let lastTapTime = 0;
    let lastTapX = 0;
    let lastTapY = 0;
    mapEl.addEventListener(
        "touchend",
        (e) => {
            if (e.changedTouches.length !== 1) {
                return;
            }
            const touch = e.changedTouches[0];
            const now = Date.now();
            const dt = now - lastTapTime;
            const dist = Math.hypot(touch.clientX - lastTapX, touch.clientY - lastTapY);
            if (dt > 0 && dt < 320 && dist < 35) {
                e.preventDefault();
                lastTapTime = 0;
                if (isDrawingZone()) {
                    // While a zone is drawn the second tap of a double-tap is ignored: no menu, no extra point.
                    return;
                }
                const rect = mapEl.getBoundingClientRect();
                const containerPoint = L.point(touch.clientX - rect.left, touch.clientY - rect.top);
                const latlng = S.map.containerPointToLatLng(containerPoint);
                S.map.fire("contextmenu", {
                    latlng,
                    containerPoint,
                    originalEvent: {
                        preventDefault() {},
                        clientX: touch.clientX,
                        clientY: touch.clientY,
                    },
                });
            } else {
                lastTapTime = now;
                lastTapX = touch.clientX;
                lastTapY = touch.clientY;
            }
        },
        { passive: false },
    );
}
