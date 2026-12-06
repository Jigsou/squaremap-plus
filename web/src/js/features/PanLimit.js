import L from "leaflet";
import { S } from "../Squaremap.js";
import { SquaremapTileLayer } from "../SquaremapTileLayer.js";
import { extendRect, padRect, sameRect, tileBlockRect } from "../util/exploredBounds.js";

// How far (in blocks) the view may go beyond the explored part of the map.
const MARGIN_BLOCKS = 1024;

/**
 * Keeps the view near the part of the world that has been generated, so it is not possible to drift away
 * into the empty void and lose the map. The explored part is learned from the tiles that really exist
 * (blank tiles do not count) and grows by itself when the view reaches new tiles. Leaflet's maxBounds does the
 * pulling back, with a soft edge (maxBoundsViscosity) so that it feels like an elastic wall.
 *
 * Each world has its own tile layer, so the explored part starts again from nothing on every world change.
 */
export class PanLimit {
    constructor() {
        /** @type {import("../util/exploredBounds.js").Rect | null} */
        this.explored = null;
        /** @type {import("../util/exploredBounds.js").Rect | null} */
        this.applied = null;
        this.timer = null;
        /** @type {L.TileLayer | null} */
        this.layer = null;
        S.map.options.maxBoundsViscosity = 0.8;
        // players are always allowed to be reached, also in a part that is not rendered yet
        window.setInterval(() => this.includePlayers(), 2000);
        S.map.on("layeradd", (e) => {
            if (e.layer instanceof SquaremapTileLayer) {
                this.watch(e.layer);
            }
        });
    }

    /**
     * @param {L.TileLayer} layer  the tile layer of the world that was just shown
     */
    watch(layer) {
        if (layer === this.layer) {
            return;
        }
        this.layer = layer;
        this.explored = null;
        this.applied = null;
        S.map.setMaxBounds(null);
        const maxZoom = layer.options.maxNativeZoom ?? 0;
        layer.on("squaremap:realtile", (e) => {
            const { x, y, z } = e.coords;
            this.explored = extendRect(this.explored, tileBlockRect(x, y, z, maxZoom));
            this.scheduleApply();
        });
    }

    includePlayers() {
        const world = S.worldList?.curWorld?.name;
        if (this.explored === null || !world || !S.playerList) {
            return;
        }
        let rect = this.explored;
        for (const player of S.playerList.players.values()) {
            if (player.world === world && player.position != null) {
                const { x, z } = player.position;
                rect = extendRect(rect, { minX: x, minZ: z, maxX: x, maxZ: z });
            }
        }
        if (!sameRect(rect, this.explored)) {
            this.explored = rect;
            this.scheduleApply();
        }
    }

    scheduleApply() {
        if (this.timer !== null) {
            return;
        }
        this.timer = window.setTimeout(() => {
            this.timer = null;
            this.apply();
        }, 300);
    }

    apply() {
        if (this.explored === null) {
            return;
        }
        const rect = padRect(this.explored, MARGIN_BLOCKS);
        if (sameRect(rect, this.applied)) {
            return;
        }
        this.applied = rect;
        S.map.setMaxBounds(L.latLngBounds(S.toLatLng(rect.minX, rect.minZ), S.toLatLng(rect.maxX, rect.maxZ)));
    }
}
