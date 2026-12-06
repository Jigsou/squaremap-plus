import L from "leaflet";
import { S } from "../Squaremap.js";
import { lowestZoom } from "../util/zoomFit.js";

// Id of the server's world border layer (WorldBorderLayer.KEY in the Java code).
const WORLD_BORDER_LAYER_ID = "squaremap-worldborder";

// The lowest zoom level the tiles offer (the same value World.load gives the map).
const MIN_ZOOM = -3;
// The whole border may be this many zoom levels smaller than the view, so it is never glued to the screen edges.
const ZOOM_OUT_SLACK = 1;

/**
 * Prevents zooming out further once the whole world border already fits inside the viewport (plus one level).
 * Only the world border counts: the chunk grid, the ruler, zones and player trails only cover what
 * is on screen, so using them used to lock the zoom-out limit at the current (zoomed in) level.
 * Without a visible world border, or with one that is bigger than the lowest zoom level can show (the default
 * overworld border), the limit is the lowest zoom level of the tiles, whatever the size of the screen.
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
                S.map.setMinZoom(MIN_ZOOM);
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
            (layer instanceof L.Rectangle || layer instanceof L.Polygon || layer instanceof L.Polyline) &&
            typeof layer.getBounds === "function"
        ) {
            const b = layer.getBounds();
            if (b && b.isValid()) {
                return acc ? acc.extend(b) : L.latLngBounds(b.getSouthWest(), b.getNorthEast());
            }
        }
        return acc;
    }

    updateMinZoom() {
        const border = S.worldList?.curWorld?.markerLayers?.get(WORLD_BORDER_LAYER_ID);
        const bounds = border && S.map.hasLayer(border) ? this.collectVectorBounds(border, null) : null;

        let min = MIN_ZOOM;
        if (bounds?.isValid()) {
            const zoom = S.map.getZoom();
            const size = S.map.getSize();
            const nw = S.map.project(bounds.getNorthWest(), zoom);
            const se = S.map.project(bounds.getSouthEast(), zoom);
            min = lowestZoom(zoom, size.x, size.y, Math.abs(se.x - nw.x), Math.abs(se.y - nw.y), {
                floor: MIN_ZOOM,
                ceiling: S.map.getMaxZoom(),
                slack: ZOOM_OUT_SLACK,
            });
            if (!Number.isFinite(min)) {
                return;
            }
        }
        if (S.map.getMinZoom() !== min) {
            S.map.setMinZoom(min);
        }
        if (S.map.getZoom() < min) {
            S.map.setZoom(min);
        }
    }
}
