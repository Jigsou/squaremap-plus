import L from "leaflet";
import { S } from "../Squaremap.js";

const GRID_STORAGE_KEY = "squaremap_chunk_grid";

/* Chunk (16 blocks) and region (512 blocks) lines drawn over the map. */
export class ChunkGrid {
    constructor() {
        this.enabled = localStorage.getItem(GRID_STORAGE_KEY) === "true";
        this.layer = L.layerGroup().addTo(S.map);
        S.map.on("moveend zoomend", () => this.redraw());
    }

    setEnabled(enabled) {
        this.enabled = enabled;
        localStorage.setItem(GRID_STORAGE_KEY, String(enabled));
        this.redraw();
    }

    redraw() {
        this.layer.clearLayers();
        if (!this.enabled || !S.scale) {
            return;
        }
        const bounds = S.map.getBounds();
        const nw = S.toPoint(bounds.getNorthWest());
        const se = S.toPoint(bounds.getSouthEast());
        const minX = Math.min(nw.x, se.x);
        const maxX = Math.max(nw.x, se.x);
        const minZ = Math.min(nw.y, se.y);
        const maxZ = Math.max(nw.y, se.y);

        const zoom = S.map.getZoom();

        const rStartX = Math.floor(minX / 512) * 512;
        const rEndX = Math.ceil(maxX / 512) * 512;
        const rStartZ = Math.floor(minZ / 512) * 512;
        const rEndZ = Math.ceil(maxZ / 512) * 512;

        if ((rEndX - rStartX) / 512 <= 40 && (rEndZ - rStartZ) / 512 <= 40) {
            for (let x = rStartX; x <= rEndX; x += 512) {
                L.polyline([S.toLatLng(x, rStartZ), S.toLatLng(x, rEndZ)], {
                    color: "#ff5555",
                    weight: 1.5,
                    opacity: 0.45,
                    interactive: false,
                }).addTo(this.layer);
            }
            for (let z = rStartZ; z <= rEndZ; z += 512) {
                L.polyline([S.toLatLng(rStartX, z), S.toLatLng(rEndX, z)], {
                    color: "#ff5555",
                    weight: 1.5,
                    opacity: 0.45,
                    interactive: false,
                }).addTo(this.layer);
            }
        }

        if (zoom >= 2) {
            const cStartX = Math.floor(minX / 16) * 16;
            const cEndX = Math.ceil(maxX / 16) * 16;
            const cStartZ = Math.floor(minZ / 16) * 16;
            const cEndZ = Math.ceil(maxZ / 16) * 16;
            if ((cEndX - cStartX) / 16 <= 80 && (cEndZ - cStartZ) / 16 <= 80) {
                for (let x = cStartX; x <= cEndX; x += 16) {
                    if (x % 512 === 0) continue;
                    L.polyline([S.toLatLng(x, cStartZ), S.toLatLng(x, cEndZ)], {
                        color: "#ffffff",
                        weight: 1,
                        opacity: 0.2,
                        interactive: false,
                    }).addTo(this.layer);
                }
                for (let z = cStartZ; z <= cEndZ; z += 16) {
                    if (z % 512 === 0) continue;
                    L.polyline([S.toLatLng(cStartX, z), S.toLatLng(cEndX, z)], {
                        color: "#ffffff",
                        weight: 1,
                        opacity: 0.2,
                        interactive: false,
                    }).addTo(this.layer);
                }
            }
        }
    }

    remove() {
        this.layer.remove();
    }
}
