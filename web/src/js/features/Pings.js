import L from "leaflet";
import { S } from "../Squaremap.js";

const PING_COOLDOWN_MS = 3000;

/* Temporary map pings: the "Ping here" menu entry and the pulsing markers other players see. */
export class Pings {
    constructor() {
        this.allowPings = true;
        this.lastPingAt = 0;
        this.lastContextCoords = null;
        this.layerGroup = L.layerGroup().addTo(S.map);
        this.markers = new Map();
        S.map.on("contextmenu", (e) => {
            if (S.worldList.curWorld) {
                const pt = S.toPoint(e.latlng);
                this.lastContextCoords = {
                    world: S.worldList.curWorld.name,
                    x: Math.round(pt.x),
                    z: Math.round(pt.y),
                };
                queueMicrotask(() => this.injectContextMenuOption());
            }
        });
    }

    injectContextMenuOption() {
        const menu = document.getElementById("mc-context-menu");
        if (!menu || !this.allowPings || !this.lastContextCoords) {
            return;
        }
        let btn = menu.querySelector(".mc-ctx-ping");
        if (!btn) {
            btn = document.createElement("button");
            btn.type = "button";
            btn.className = "mc-ctx-item mc-ctx-ping";
            btn.addEventListener("click", async () => {
                const remaining = PING_COOLDOWN_MS - (Date.now() - this.lastPingAt);
                if (remaining > 0) {
                    btn.textContent = `● Ping here (${Math.ceil(remaining / 1000)}s)`;
                    return;
                }
                const coords = this.lastContextCoords;
                menu.style.display = "none";
                if (!coords) {
                    return;
                }
                this.lastPingAt = Date.now();
                try {
                    const res = await fetch("api/pings", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            world: coords.world,
                            x: coords.x,
                            z: coords.z,
                            color: "#ff5555",
                        }),
                    });
                    if (res.ok) {
                        void this.poll();
                    }
                } catch {
                    // ignore
                }
            });
            menu.insertBefore(btn, menu.firstChild);
        }
        const remaining = PING_COOLDOWN_MS - (Date.now() - this.lastPingAt);
        if (remaining > 0) {
            btn.textContent = `● Ping here (${Math.ceil(remaining / 1000)}s)`;
            btn.disabled = true;
        } else {
            btn.textContent = "● Ping here";
            btn.disabled = false;
        }
    }

    clear() {
        this.layerGroup.clearLayers();
        this.markers.clear();
    }

    async poll() {
        try {
            const res = await fetch("api/pings", { cache: "no-store" });
            if (!res.ok) {
                return;
            }
            const data = await res.json();
            this.allowPings = data.allowPings !== false;
            const cb = document.getElementById("mc-admin-allow-pings");
            if (cb && cb.checked !== this.allowPings) {
                cb.checked = this.allowPings;
            }
            const curWorld = S.worldList.curWorld?.name;
            const activeIds = new Set();

            if (this.allowPings && Array.isArray(data.pings) && curWorld) {
                for (const p of data.pings) {
                    if (p.world !== curWorld) {
                        continue;
                    }
                    activeIds.add(p.id);
                    if (!this.markers.has(p.id)) {
                        const icon = L.divIcon({
                            className: "mc-ping-wrapper",
                            html: `<div class="mc-ping-pulse" style="--ping-color:${p.color || "#ff5555"}"><span></span></div>`,
                            iconSize: [32, 32],
                            iconAnchor: [16, 16],
                        });
                        const marker = L.marker(S.toLatLng(p.x, p.z), { icon, interactive: false }).addTo(
                            this.layerGroup,
                        );
                        this.markers.set(p.id, marker);
                    }
                }
            }

            for (const [id, marker] of this.markers.entries()) {
                if (!activeIds.has(id)) {
                    this.layerGroup.removeLayer(marker);
                    this.markers.delete(id);
                }
            }
        } catch {
            // ignore
        }
    }
}
