import L from "leaflet";
import { S } from "../Squaremap.js";

/**
 * Dynamically adjusts the map's minZoom based on the world's rendered/border bounds
 * so users cannot zoom out past the point where the entire map already fits on screen.
 */
export class DynamicMinZoom {
    constructor() {
        this.lastWorld = null;
        this.timer = null;
        this.init();
    }

    init() {
        window.addEventListener("resize", () => this.scheduleUpdate());
        S.map.on("layeradd", () => this.scheduleUpdate());

        // Check periodically for world changes without heavy overhead
        window.setInterval(() => {
            const cur = S.worldList?.curWorld?.name || null;
            if (cur && cur !== this.lastWorld) {
                this.lastWorld = cur;
                this.scheduleUpdate(400);
            }
        }, 1000);

        this.scheduleUpdate(600);
    }

    scheduleUpdate(delayMs = 150) {
        if (this.timer != null) {
            window.clearTimeout(this.timer);
        }
        this.timer = window.setTimeout(() => {
            this.timer = null;
            this.updateMinZoom();
        }, delayMs);
    }

    computeWorldBounds() {
        // 1. Prefer World Border / polygon layer bounds if present on the map
        let combined = null;
        S.map.eachLayer((layer) => {
            if (layer instanceof L.Rectangle || layer instanceof L.Polygon) {
                if (typeof layer.getBounds === "function") {
                    const b = layer.getBounds();
                    if (b && b.isValid()) {
                        combined = combined ? combined.extend(b) : L.latLngBounds(b.getSouthWest(), b.getNorthEast());
                    }
                }
            }
        });
        if (combined && combined.isValid()) {
            return combined;
        }

        // 2. Fallback to tile layer bounds if configured
        const curWorld = S.worldList?.curWorld;
        if (curWorld?.mapLayer?.options?.bounds) {
            const b = L.latLngBounds(curWorld.mapLayer.options.bounds);
            if (b.isValid()) {
                return b;
            }
        }
        return null;
    }

    updateMinZoom() {
        const bounds = this.computeWorldBounds();
        if (!bounds) {
            return;
        }
        const fitZoom = S.map.getBoundsZoom(bounds, false);
        if (!Number.isFinite(fitZoom)) {
            return;
        }
        const maxZoom = S.map.getMaxZoom();
        const clampedMin = Math.max(0, Math.min(maxZoom, Math.floor(fitZoom)));
        if (S.map.getMinZoom() !== clampedMin) {
            S.map.setMinZoom(clampedMin);
        }
        if (S.map.getZoom() < clampedMin) {
            S.map.setZoom(clampedMin);
        }
    }
}
