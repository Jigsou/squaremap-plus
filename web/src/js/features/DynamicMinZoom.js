import L from "leaflet";
import { S } from "../Squaremap.js";

/**
 * Dynamically prevents zooming out further once the entire rendered map
 * (World Border or loaded tiles) already fits inside the viewport.
 */
export class DynamicMinZoom {
    constructor() {
        this.lastWorld = null;
        this.timer = null;
        this.init();
    }

    init() {
        window.addEventListener("resize", () => this.scheduleUpdate(150));
        S.map.on("zoomend moveend layeradd", () => this.scheduleUpdate(200));

        window.setInterval(() => {
            const cur = S.worldList?.curWorld?.name || null;
            if (cur && cur !== this.lastWorld) {
                this.lastWorld = cur;
                S.map.setMinZoom(0);
                this.scheduleUpdate(600);
            }
        }, 1000);

        this.scheduleUpdate(700);
    }

    scheduleUpdate(delayMs = 200) {
        if (this.timer != null) {
            window.clearTimeout(this.timer);
        }
        this.timer = window.setTimeout(() => {
            this.timer = null;
            this.updateMinZoom();
        }, delayMs);
    }

    collectVectorBounds(layer, acc) {
        if (!layer) return acc;
        if (typeof layer.eachLayer === "function") {
            layer.eachLayer((child) => {
                acc = this.collectVectorBounds(child, acc);
            });
            return acc;
        }
        if (
            (layer instanceof L.Rectangle ||
                layer instanceof L.Polygon ||
                layer instanceof L.Polyline) &&
            typeof layer.getBounds === "function"
        ) {
            const b = layer.getBounds();
            if (b && b.isValid()) {
                return acc
                    ? acc.extend(b)
                    : L.latLngBounds(b.getSouthWest(), b.getNorthEast());
            }
        }
        return acc;
    }

    computeLoadedTilesBounds() {
        const imgs = Array.from(
            document.querySelectorAll("#map .leaflet-tile-pane img.leaflet-tile"),
        ).filter((img) => img.complete && img.naturalWidth > 0);
        if (imgs.length === 0) {
            return null;
        }
        const mapRect = S.map.getContainer().getBoundingClientRect();
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        imgs.forEach((img) => {
            const r = img.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) return;
            minX = Math.min(minX, r.left - mapRect.left);
            minY = Math.min(minY, r.top - mapRect.top);
            maxX = Math.max(maxX, r.right - mapRect.left);
            maxY = Math.max(maxY, r.bottom - mapRect.top);
        });
        if (!Number.isFinite(minX)) {
            return null;
        }
        const nw = S.map.containerPointToLatLng([minX, minY]);
        const se = S.map.containerPointToLatLng([maxX, maxY]);
        return L.latLngBounds(nw, se);
    }

    updateMinZoom() {
        let bounds = null;
        S.map.eachLayer((layer) => {
            bounds = this.collectVectorBounds(layer, bounds);
        });
        if (!bounds || !bounds.isValid()) {
            bounds = this.computeLoadedTilesBounds();
        }
        if (!bounds || !bounds.isValid()) {
            return;
        }

        const fitZoom = S.map.getBoundsZoom(bounds, false);
        if (!Number.isFinite(fitZoom)) {
            return;
        }
        const maxZoom = S.map.getMaxZoom();
        const clampedMin = Math.max(0, Math.min(maxZoom, Math.ceil(fitZoom)));
        if (S.map.getMinZoom() !== clampedMin) {
            S.map.setMinZoom(clampedMin);
        }
        if (S.map.getZoom() < clampedMin) {
            S.map.setZoom(clampedMin);
        }
    }
}
