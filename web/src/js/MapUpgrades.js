import L from "leaflet";
import { S } from "./Squaremap.js";

const DAY_NIGHT_KEY = "squaremap_day_night_tint";
const OFFSCREEN_KEY = "squaremap_offscreen_indicators";

function getAdminPassword() {
    return S.sidebar?.features?.adminPassword || "";
}

class MapUpgrades {
    constructor() {
        this.dayNightEnabled = localStorage.getItem(DAY_NIGHT_KEY) !== "false";
        this.offscreenEnabled = localStorage.getItem(OFFSCREEN_KEY) !== "false";
        this.allowPings = true;
        this.zones = [];
        this.zoneLayerGroup = L.layerGroup().addTo(S.map);
        this.drawLayerGroup = L.layerGroup().addTo(S.map);
        this.pingLayerGroup = L.layerGroup().addTo(S.map);
        this.pingMarkers = new Map();
        this.drawingZone = false;
        this.drawPoints = [];
        this.lastWorld = null;
        this.lastContextCoords = null;
        this.tickCounter = 0;

        this.initOffscreenContainer();
        this.initContextMenuPingAndMobileDoubleTap();
        this.initSettingsObserver();
        this.initAdminObserver();
        this.initMapListeners();

        void this.loadZones();
        void this.pollPings();
        void this.updateDayNightTint();
    }

    initOffscreenContainer() {
        let el = document.getElementById("mc-offscreen-indicators");
        if (!el) {
            el = document.createElement("div");
            el.id = "mc-offscreen-indicators";
            document.body.appendChild(el);
        }
        this.offscreenContainer = el;
    }

    initMapListeners() {
        S.map.on("move zoom", () => {
            this.updateOffscreenIndicators();
        });
        S.map.on("click", (e) => {
            if (!this.drawingZone || !S.worldList.curWorld) {
                return;
            }
            const pt = S.toPoint(e.latlng);
            this.drawPoints.push([Math.round(pt.x), Math.round(pt.y)]);
            this.renderDrawPreview();
        });
        S.map.on("contextmenu", (e) => {
            if (S.worldList.curWorld) {
                const pt = S.toPoint(e.latlng);
                this.lastContextCoords = {
                    world: S.worldList.curWorld.name,
                    x: Math.round(pt.x),
                    z: Math.round(pt.y),
                };
            }
        });
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && this.drawingZone) {
                this.cancelZoneDrawing();
            }
        });
    }

    initContextMenuPingAndMobileDoubleTap() {
        // Inject red "Ping here" into the right-click context menu when allowPings is enabled
        const injectPingOption = () => {
            const menu = document.getElementById("mc-context-menu");
            if (!menu || !this.allowPings || !this.lastContextCoords) {
                return;
            }
            if (menu.querySelector(".mc-ctx-ping")) {
                return;
            }
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "mc-ctx-item mc-ctx-ping";
            btn.textContent = "● Ping here";
            btn.addEventListener("click", async () => {
                const coords = this.lastContextCoords;
                menu.style.display = "none";
                if (!coords) {
                    return;
                }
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
                        void this.pollPings();
                    }
                } catch {
                    // ignore
                }
            });
            menu.insertBefore(btn, menu.firstChild);
        };

        const menuObs = new MutationObserver(injectPingOption);
        menuObs.observe(document.body, { childList: true, subtree: true });

        // Mobile double-tap opens the context menu instead of zooming
        const mapEl = document.getElementById("map");
        if (mapEl) {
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
    }

    tick() {
        this.tickCounter++;
        const curWorld = S.worldList.curWorld?.name || null;
        if (curWorld !== this.lastWorld) {
            this.lastWorld = curWorld;
            this.renderZones();
            this.clearPings();
            void this.pollPings();
            void this.updateDayNightTint();
        }
        this.updateOffscreenIndicators();
        if (this.tickCounter % 4 === 0) {
            void this.pollPings();
        }
        if (this.tickCounter % 12 === 0) {
            void this.updateDayNightTint();
        }
    }

    /* ========================
     * 1. Off-Screen Indicators (clean head + small name + minimal arrow)
     * ======================== */
    updateOffscreenIndicators() {
        if (!this.offscreenContainer) {
            return;
        }
        if (!this.offscreenEnabled || !S.worldList.curWorld || !S.playerList) {
            this.offscreenContainer.innerHTML = "";
            return;
        }
        const curWorld = S.worldList.curWorld.name;
        const size = S.map.getSize();
        const padX = 48;
        const padY = 44;
        const cx = size.x / 2;
        const cy = size.y / 2;
        const items = [];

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
            const ex = Math.min(size.x - padX, Math.max(padX, cx + dx * scale));
            const ey = Math.min(size.y - padY, Math.max(padY, cy + dy * scale));
            const deg = Math.round((angle * 180) / Math.PI);
            items.push({ player, ex, ey, deg });
        }

        this.offscreenContainer.innerHTML = "";
        for (const item of items) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "mc-offscreen-pill";
            btn.style.left = `${Math.round(item.ex)}px`;
            btn.style.top = `${Math.round(item.ey)}px`;
            btn.title = `${item.player.name} — click to center`;
            btn.innerHTML = `
                <span class="mc-offscreen-arrow-ring" style="transform:rotate(${item.deg}deg)"><span class="mc-offscreen-arrow"></span></span>
                <img class="head" src="${item.player.getHeadUrl()}" alt="${item.player.name}" />
                <span class="mc-offscreen-name">${item.player.name}</span>
            `;
            btn.onclick = (ev) => {
                ev.stopPropagation();
                S.playerList.showPlayer(item.player.uuid);
            };
            this.offscreenContainer.appendChild(btn);
        }
    }

    /* ========================
     * 2. Temporary Map Pings
     * ======================== */
    clearPings() {
        this.pingLayerGroup.clearLayers();
        this.pingMarkers.clear();
    }

    async pollPings() {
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
                    if (!this.pingMarkers.has(p.id)) {
                        const icon = L.divIcon({
                            className: "mc-ping-wrapper",
                            html: `<div class="mc-ping-pulse" style="--ping-color:${p.color || "#ff5555"}"><span></span></div>`,
                            iconSize: [32, 32],
                            iconAnchor: [16, 16],
                        });
                        const marker = L.marker(S.toLatLng(p.x, p.z), { icon, interactive: false }).addTo(
                            this.pingLayerGroup,
                        );
                        this.pingMarkers.set(p.id, marker);
                    }
                }
            }

            for (const [id, marker] of this.pingMarkers.entries()) {
                if (!activeIds.has(id)) {
                    this.pingLayerGroup.removeLayer(marker);
                    this.pingMarkers.delete(id);
                }
            }
        } catch {
            // ignore
        }
    }

    /* ========================
     * 3. Day / Night Visual Tint
     * ======================== */
    async updateDayNightTint() {
        const tilePane = document.querySelector("#map .leaflet-tile-pane");
        if (!tilePane) {
            return;
        }
        const curWorld = S.worldList.curWorld?.name || "";
        const lower = curWorld.toLowerCase();
        const isOverworld = !lower.includes("nether") && !lower.includes("the_end") && !lower.includes("_end");
        if (!this.dayNightEnabled || !isOverworld) {
            tilePane.style.filter = "";
            return;
        }
        try {
            const res = await fetch("tiles/stats.json", { cache: "no-store" });
            if (!res.ok) {
                return;
            }
            const data = await res.json();
            const wStats = data.worlds?.[curWorld];
            if (!wStats || typeof wStats.time !== "number") {
                tilePane.style.filter = "";
                return;
            }
            const t = ((wStats.time % 24000) + 24000) % 24000;
            let nightFactor = 0;
            if (t >= 13000 && t <= 23000) {
                nightFactor = 1;
            } else if (t > 12000 && t < 13000) {
                nightFactor = (t - 12000) / 1000;
            } else if (t > 23000 && t < 24000) {
                nightFactor = 1 - (t - 23000) / 1000;
            }
            if (nightFactor <= 0.02) {
                tilePane.style.filter = "";
            } else {
                const brightness = (1 - nightFactor * 0.34).toFixed(2);
                const saturate = (1 - nightFactor * 0.18).toFixed(2);
                const hue = Math.round(-nightFactor * 12);
                tilePane.style.filter = `brightness(${brightness}) saturate(${saturate}) hue-rotate(${hue}deg)`;
            }
        } catch {
            // ignore
        }
    }

    /* ========================
     * 4. Admin Zones / Territories
     * ======================== */
    async loadZones() {
        try {
            const res = await fetch("api/zones", { cache: "no-store" });
            if (!res.ok) {
                return;
            }
            const data = await res.json();
            this.zones = Array.isArray(data) ? data : [];
            this.renderZones();
            this.renderAdminZoneList();
        } catch {
            // ignore
        }
    }

    renderZones() {
        this.zoneLayerGroup.clearLayers();
        const curWorld = S.worldList.curWorld?.name;
        if (!curWorld) {
            return;
        }
        for (const z of this.zones) {
            if (z.world !== curWorld || !Array.isArray(z.points) || z.points.length < 3) {
                continue;
            }
            const latlngs = z.points.map(([x, zz]) => S.toLatLng(x, zz));
            const color = z.color || "#55aa55";
            const poly = L.polygon(latlngs, {
                color,
                weight: 2,
                fillColor: color,
                fillOpacity: 0.22,
            });
            poly.bindTooltip(z.name || "Zone", {
                sticky: true,
                direction: "top",
                className: "mc-zone-tooltip",
            });
            poly.addTo(this.zoneLayerGroup);
        }
    }

    renderDrawPreview() {
        this.drawLayerGroup.clearLayers();
        const drawBtn = document.getElementById("mc-zone-draw-btn");
        if (drawBtn && this.drawingZone) {
            drawBtn.textContent = `Drawing (${this.drawPoints.length})... Esc`;
        }
        if (this.drawPoints.length === 0) {
            return;
        }
        const latlngs = this.drawPoints.map(([x, z]) => S.toLatLng(x, z));
        for (const ll of latlngs) {
            L.circleMarker(ll, {
                radius: 5,
                color: "#000000",
                weight: 1.5,
                fillColor: "#ffdd55",
                fillOpacity: 1,
                interactive: false,
            }).addTo(this.drawLayerGroup);
        }
        if (latlngs.length === 2) {
            L.polyline(latlngs, {
                color: "#ffdd55",
                weight: 2,
                dashArray: "5, 5",
                interactive: false,
            }).addTo(this.drawLayerGroup);
        } else if (latlngs.length >= 3) {
            L.polygon(latlngs, {
                color: "#ffdd55",
                weight: 2,
                dashArray: "5, 5",
                fillColor: "#ffdd55",
                fillOpacity: 0.18,
                interactive: false,
            }).addTo(this.drawLayerGroup);
        }
    }

    cancelZoneDrawing() {
        this.drawingZone = false;
        this.drawPoints = [];
        this.drawLayerGroup.clearLayers();
        const drawBtn = document.getElementById("mc-zone-draw-btn");
        if (drawBtn) {
            drawBtn.classList.remove("active");
            drawBtn.textContent = "Draw Zone";
        }
    }

    async saveZones() {
        const res = await fetch("api/zones", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-Admin-Password": getAdminPassword(),
            },
            body: JSON.stringify(this.zones),
        });
        return res.ok;
    }

    /* ========================
     * 5. Settings & Admin UI Injection
     * ======================== */
    initSettingsObserver() {
        const tryInject = () => {
            const container = document.getElementById("settings-content");
            if (!container || document.getElementById("mc-day-night-toggle")) {
                return;
            }
            const dnLabel = document.createElement("label");
            dnLabel.innerHTML = `<input type="checkbox" id="mc-day-night-toggle" ${this.dayNightEnabled ? "checked" : ""}> Day/Night visual tint`;
            dnLabel.querySelector("input").onchange = (e) => {
                this.dayNightEnabled = e.target.checked;
                localStorage.setItem(DAY_NIGHT_KEY, String(this.dayNightEnabled));
                void this.updateDayNightTint();
            };

            const osLabel = document.createElement("label");
            osLabel.innerHTML = `<input type="checkbox" id="mc-offscreen-toggle" ${this.offscreenEnabled ? "checked" : ""}> Off-screen player arrows`;
            osLabel.querySelector("input").onchange = (e) => {
                this.offscreenEnabled = e.target.checked;
                localStorage.setItem(OFFSCREEN_KEY, String(this.offscreenEnabled));
                this.updateOffscreenIndicators();
            };

            container.appendChild(dnLabel);
            container.appendChild(osLabel);
        };
        const obs = new MutationObserver(tryInject);
        obs.observe(document.body, { childList: true, subtree: true });
        tryInject();
    }

    initAdminObserver() {
        const tryInject = () => {
            const editor = document.querySelector(".mc-admin-editor");
            if (!editor || document.getElementById("mc-admin-upgrades")) {
                return;
            }
            const wrap = document.createElement("div");
            wrap.id = "mc-admin-upgrades";
            wrap.className = "mc-admin-upgrades";
            wrap.innerHTML = `
                <label class="mc-admin-check">
                    <input type="checkbox" id="mc-admin-allow-pings" ${this.allowPings ? "checked" : ""}>
                    <span>Allow Map Pings</span>
                </label>
                <div class="mc-admin-subhead">Server Broadcast</div>
                <div class="mc-input-row">
                    <input type="text" id="mc-admin-broadcast-input" class="mc-input" placeholder="Send message to chat..." maxlength="256">
                    <button type="button" id="mc-admin-broadcast-btn" class="mc-btn mc-btn-compact">Send</button>
                </div>
                <div id="mc-admin-broadcast-status" class="mc-shortcuts-hint" style="display:none"></div>
                <div class="mc-admin-subhead">Zones / Territories</div>
                <div class="mc-input-row">
                    <input type="text" id="mc-zone-name-input" class="mc-input" placeholder="Zone name...">
                    <input type="color" id="mc-zone-color-input" class="mc-color-input" value="#55aa55">
                </div>
                <div class="mc-btn-row">
                    <button type="button" id="mc-zone-draw-btn" class="mc-btn">Draw Zone</button>
                    <button type="button" id="mc-zone-finish-btn" class="mc-btn">Save Zone</button>
                </div>
                <div id="mc-admin-zone-list" class="mc-admin-list"></div>
            `;
            editor.appendChild(wrap);

            wrap.querySelector("#mc-admin-allow-pings").onchange = async (e) => {
                const allowPings = e.target.checked;
                const res = await fetch("api/admin/settings", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "X-Admin-Password": getAdminPassword(),
                    },
                    body: JSON.stringify({ allowPings }),
                });
                if (res.ok) {
                    this.allowPings = allowPings;
                    void this.pollPings();
                } else {
                    e.target.checked = this.allowPings;
                }
            };

            const statusEl = wrap.querySelector("#mc-admin-broadcast-status");
            const sendBroadcast = async () => {
                const input = wrap.querySelector("#mc-admin-broadcast-input");
                const msg = input.value.trim();
                if (!msg) {
                    return;
                }
                const res = await fetch("api/admin/broadcast", {
                    method: "POST",
                    headers: {
                        "Content-Type": "text/plain; charset=utf-8",
                        "X-Admin-Password": getAdminPassword(),
                    },
                    body: msg,
                });
                statusEl.style.display = "block";
                if (res.ok) {
                    input.value = "";
                    statusEl.textContent = "Broadcast sent!";
                    statusEl.style.color = "#55ff55";
                } else {
                    statusEl.textContent = "Failed to send broadcast";
                    statusEl.style.color = "#ff5555";
                }
                setTimeout(() => {
                    statusEl.style.display = "none";
                }, 2000);
            };
            wrap.querySelector("#mc-admin-broadcast-btn").onclick = sendBroadcast;
            wrap.querySelector("#mc-admin-broadcast-input").onkeydown = (e) => {
                if (e.key === "Enter") {
                    void sendBroadcast();
                }
            };

            const drawBtn = wrap.querySelector("#mc-zone-draw-btn");
            drawBtn.onclick = () => {
                if (this.drawingZone) {
                    this.cancelZoneDrawing();
                } else {
                    this.drawingZone = true;
                    this.drawPoints = [];
                    drawBtn.classList.add("active");
                    drawBtn.textContent = "Drawing (0)... Esc";
                }
            };

            wrap.querySelector("#mc-zone-finish-btn").onclick = async () => {
                if (!this.drawingZone || this.drawPoints.length < 3 || !S.worldList.curWorld) {
                    return;
                }
                const nameInput = wrap.querySelector("#mc-zone-name-input");
                const colorInput = wrap.querySelector("#mc-zone-color-input");
                this.zones.push({
                    id: Date.now().toString(36),
                    world: S.worldList.curWorld.name,
                    name: nameInput.value.trim() || "Zone",
                    color: colorInput.value || "#55aa55",
                    points: [...this.drawPoints],
                });
                const ok = await this.saveZones();
                if (ok) {
                    nameInput.value = "";
                    this.cancelZoneDrawing();
                    this.renderZones();
                    this.renderAdminZoneList();
                }
            };

            this.renderAdminZoneList();
        };

        const obs = new MutationObserver(tryInject);
        obs.observe(document.body, { childList: true, subtree: true });
        tryInject();
    }

    renderAdminZoneList() {
        const list = document.getElementById("mc-admin-zone-list");
        if (!list) {
            return;
        }
        list.innerHTML = "";
        for (const z of this.zones) {
            const row = document.createElement("div");
            row.className = "mc-stat-row";
            row.innerHTML = `
                <span><span style="color:${z.color || "#55aa55"}">■</span> ${z.name}</span>
                <button type="button" class="mc-mini-del">✕</button>
            `;
            row.querySelector("button").onclick = async () => {
                this.zones = this.zones.filter((item) => item.id !== z.id);
                await this.saveZones();
                this.renderZones();
                this.renderAdminZoneList();
            };
            list.appendChild(row);
        }
    }
}

export { MapUpgrades };
