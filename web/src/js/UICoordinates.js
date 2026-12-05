import { S } from "./Squaremap.js";
import L from "leaflet";

function formatBiomeName(raw) {
    if (!raw) {
        return "";
    }
    const clean = raw.includes(":") ? raw.split(":").pop() : raw;
    return clean
        .split("_")
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ");
}

class UICoordinates {
    /**
     * @param {Settings_UI_Coordinates} json
     * @param {boolean} show
     */
    constructor(json, show) {
        const Coords = L.Control.extend({
            _container: null,
            options: {
                position: "bottomleft",
            },
            onAdd: function () {
                const coords = L.DomUtil.create("div", "leaflet-control-layers coordinates");
                this._coords = coords;
                if (!show) {
                    this._coords.style.display = "none";
                }
                return coords;
            },
            update: function (html, point, biome) {
                this.x = point == null ? "---" : Math.floor(point.x);
                this.z = point == null ? "---" : Math.floor(point.y);
                if (html != null) {
                    const base = html.replace(/{x}/g, this.x).replace(/{z}/g, this.z);
                    const biomeHtml = biome ? ` <span class="mc-coord-biome">| ${biome}</span>` : "";
                    this._coords.innerHTML = base + biomeHtml;
                }
            },
        });
        this.showCoordinates = show;
        this.html = json.html == null ? "undefined" : json.html;
        this.coords = new Coords();
        this.lastPoint = null;
        this.currentBiome = "";
        this.biomeCache = new Map();
        this.biomeTimer = null;

        S.map.addControl(this.coords).addEventListener("mousemove", (event) => {
            if (S.worldList.curWorld != null) {
                const pt = S.toPoint(event.latlng);
                this.lastPoint = pt;
                this.coords.update(this.html, pt, this.currentBiome);
                this.scheduleBiomeLookup(S.worldList.curWorld.name, Math.floor(pt.x), Math.floor(pt.y));
            }
        });
        if (!json.enabled) {
            this.coords._coords.style.display = "none";
        }
        this.coords.update(this.html, null, "");
    }

    scheduleBiomeLookup(world, x, z) {
        const key = `${world}:${x >> 2}:${z >> 2}`;
        if (this.biomeCache.has(key)) {
            const cached = this.biomeCache.get(key);
            if (cached !== this.currentBiome) {
                this.currentBiome = cached;
                this.coords.update(this.html, this.lastPoint, this.currentBiome);
            }
            return;
        }
        if (this.biomeTimer != null) {
            clearTimeout(this.biomeTimer);
        }
        this.biomeTimer = setTimeout(async () => {
            try {
                const res = await fetch(`api/biome?world=${encodeURIComponent(world)}&x=${x}&z=${z}`);
                if (!res.ok) {
                    return;
                }
                const data = await res.json();
                const formatted = formatBiomeName(data.biome || "");
                // An empty answer means "chunk not loaded / server busy": do not remember it.
                if (formatted) {
                    this.biomeCache.set(key, formatted);
                    if (this.biomeCache.size > 400) {
                        const first = this.biomeCache.keys().next().value;
                        this.biomeCache.delete(first);
                    }
                }
                this.currentBiome = formatted;
                if (this.lastPoint != null) {
                    this.coords.update(this.html, this.lastPoint, this.currentBiome);
                }
            } catch {
                // ignore transient network errors
            }
        }, 180);
    }
}

export { UICoordinates };
