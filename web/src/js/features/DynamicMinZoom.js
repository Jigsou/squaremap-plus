import L from "leaflet";
import { S } from "../Squaremap.js";
import { fitZoomFloor } from "../util/zoomFit.js";

// Id of the server's world border layer (WorldBorderLayer.KEY in the Java code).
const WORLD_BORDER_LAYER_ID = "squaremap-worldborder";

/**
 * Prevents zooming out further once the whole world border already fits inside the viewport.
 * Only the world border counts: the chunk grid, the ruler, zones and player trails only cover what
 * is on screen, so using them used to lock the zoom-out limit at the current (zoomed in) level.
 * Without a visible world border there is no limit beyond the lowest zoom level.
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

    updateMinZoom() {
        const border = S.worldList?.curWorld?.markerLayers?.get(WORLD_BORDER_LAYER_ID);
        const bounds = border && S.map.hasLayer(border) ? this.collectVectorBounds(border, null) : null;

        let min = 0;
        if (bounds?.isValid()) {
            const zoom = S.map.getZoom();
            const size = S.map.getSize();
            const nw = S.map.project(bounds.getNorthWest(), zoom);
            const se = S.map.project(bounds.getSouthEast(), zoom);
            const fitZoom = fitZoomFloor(zoom, size.x, size.y, Math.abs(se.x - nw.x), Math.abs(se.y - nw.y));
            if (!Number.isFinite(fitZoom)) {
                return;
            }
            min = Math.max(0, Math.min(S.map.getMaxZoom(), fitZoom));
        }
        if (S.map.getMinZoom() !== min) {
            S.map.setMinZoom(min);
        }
        if (S.map.getZoom() < min) {
            S.map.setZoom(min);
        }
    }
}
