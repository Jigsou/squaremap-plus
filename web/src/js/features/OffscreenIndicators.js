import { S } from "../Squaremap.js";

const OFFSCREEN_KEY = "squaremap_offscreen_indicators";

/* Arrows at the edge of the map that point to players who are outside the view. */
export class OffscreenIndicators {
    constructor() {
        this.enabled = localStorage.getItem(OFFSCREEN_KEY) !== "false";
        this.pills = new Map();
        let el = document.getElementById("mc-offscreen-indicators");
        if (!el) {
            el = document.createElement("div");
            el.id = "mc-offscreen-indicators";
            document.body.appendChild(el);
        }
        this.container = el;
        S.map.on("move zoom", () => {
            this.update();
        });
    }

    // The checkbox shown in Settings.
    buildToggleLabel() {
        const label = document.createElement("label");
        label.innerHTML = `<input type="checkbox" id="mc-offscreen-toggle" ${this.enabled ? "checked" : ""}> Off-screen player arrows`;
        label.querySelector("input").onchange = (e) => {
            this.enabled = e.target.checked;
            localStorage.setItem(OFFSCREEN_KEY, String(this.enabled));
            this.update();
        };
        return label;
    }

    clear() {
        for (const entry of this.pills.values()) {
            entry.btn.remove();
        }
        this.pills.clear();
    }

    update() {
        if (!this.container) {
            return;
        }
        if (!this.enabled || !S.worldList.curWorld || !S.playerList) {
            this.clear();
            return;
        }
        const curWorld = S.worldList.curWorld.name;
        const size = S.map.getSize();
        const padX = 44;
        const padY = 42;
        const cx = size.x / 2;
        const cy = size.y / 2;
        const activeUuids = new Set();

        for (const player of S.playerList.players.values()) {
            if (player.world !== curWorld || player.marker == null || player.position == null) {
                continue;
            }
            const pt = S.map.latLngToContainerPoint(player.marker.getLatLng());
            if (pt.x >= 0 && pt.x <= size.x && pt.y >= 0 && pt.y <= size.y) {
                continue;
            }
            const dx = pt.x - cx;
            const dy = pt.y - cy;
            const angle = Math.atan2(dy, dx);
            const maxX = Math.max(20, cx - padX);
            const maxY = Math.max(20, cy - padY);
            const scale = Math.min(
                dx !== 0 ? Math.abs(maxX / dx) : Infinity,
                dy !== 0 ? Math.abs(maxY / dy) : Infinity,
            );
            const ex = Math.round(Math.min(size.x - padX, Math.max(padX, cx + dx * scale)));
            const ey = Math.round(Math.min(size.y - padY, Math.max(padY, cy + dy * scale)));
            const deg = Math.round((angle * 180) / Math.PI);

            activeUuids.add(player.uuid);
            let entry = this.pills.get(player.uuid);
            if (!entry) {
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = "mc-offscreen-pill";

                const ring = document.createElement("span");
                ring.className = "mc-offscreen-arrow-ring";
                const arrow = document.createElement("span");
                arrow.className = "mc-offscreen-arrow";
                ring.appendChild(arrow);

                const img = document.createElement("img");
                img.className = "mc-offscreen-head";
                img.alt = "";
                img.src = player.getHeadUrl();
                img.onerror = () => {
                    img.onerror = null;
                    img.src = player.getFallbackHeadUrl();
                };

                const name = document.createElement("span");
                name.className = "mc-offscreen-name";
                name.textContent = player.name;

                btn.appendChild(ring);
                btn.appendChild(img);
                btn.appendChild(name);
                btn.onclick = (ev) => {
                    ev.stopPropagation();
                    S.playerList.showPlayer(player.uuid);
                };

                this.container.appendChild(btn);
                entry = { btn, ring, name };
                this.pills.set(player.uuid, entry);
            }

            // keep the whole pill on screen, whatever the width of the name
            const halfWidth = Math.ceil(entry.btn.offsetWidth / 2) + 4;
            entry.btn.style.left = `${Math.min(size.x - halfWidth, Math.max(halfWidth, ex))}px`;
            entry.btn.style.top = `${ey}px`;
            entry.btn.title = `${player.name} — click to center`;
            entry.ring.style.transform = `rotate(${deg}deg)`;
            if (entry.name.textContent !== player.name) {
                entry.name.textContent = player.name;
            }
        }

        for (const [uuid, entry] of this.pills.entries()) {
            if (!activeUuids.has(uuid)) {
                entry.btn.remove();
                this.pills.delete(uuid);
            }
        }
    }
}
