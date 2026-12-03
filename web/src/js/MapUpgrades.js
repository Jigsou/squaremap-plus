import L from "leaflet";
import { S } from "./Squaremap.js";
import {
    buildZoneLabel,
    buildZoneTooltip,
    clearConflict,
    createDraft,
    describeSaveFailure,
    fetchVersioned,
    saveVersioned,
    showConflict,
} from "./util/versioned.js";

const DAY_NIGHT_KEY = "squaremap_day_night_tint";
const OFFSCREEN_KEY = "squaremap_offscreen_indicators";
const ADMIN_COLLAPSED_KEY = "squaremap_admin_collapsed";
const PING_COOLDOWN_MS = 3000;

function getAdminPassword() {
    return S.sidebar?.features?.adminPassword || "";
}

function isAdminLoggedIn() {
    return Boolean(S.sidebar?.features?.isAdmin && S.sidebar?.features?.adminPassword);
}

class MapUpgrades {
    constructor() {
        this.dayNightEnabled = localStorage.getItem(DAY_NIGHT_KEY) !== "false";
        this.offscreenEnabled = localStorage.getItem(OFFSCREEN_KEY) !== "false";
        this.allowPings = true;
        this.lastPingAt = 0;
        this.zones = [];
        this.zonesEtag = null;
        // Draft bound to the zone list snapshot + ETag that existed when the edit started.
        this.zoneDraft = null;
        this.zoneLayerGroup = L.layerGroup().addTo(S.map);
        this.drawLayerGroup = L.layerGroup().addTo(S.map);
        this.pingLayerGroup = L.layerGroup().addTo(S.map);
        this.pingMarkers = new Map();
        this.offscreenPills = new Map();
        this.drawingZone = false;
        this.editingZoneId = null;
        this.drawPoints = [];
        this.cursorLatLng = null;
        this.lastWorld = null;
        this.lastContextCoords = null;
        this.tickCounter = 0;

        this.initOffscreenContainer();
        this.initMobileDoubleTap();
        this.initSettingsObserver();
        this.initAdminObserver();
        this.initChatBroadcastBar();
        this.initEnterToSubmit();
        this.initMapListeners();

        void this.loadZones();
        this.zonesTimer = window.setInterval(() => void this.loadZones(), 10000);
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

    initEnterToSubmit() {
        document.addEventListener("keydown", (e) => {
            if (e.key !== "Enter" || e.defaultPrevented) {
                return;
            }
            const target = e.target;
            if (!(target instanceof HTMLInputElement)) {
                return;
            }
            if (target.type === "checkbox" || target.type === "radio" || target.type === "color") {
                return;
            }
            if (target.id === "mc-chat-broadcast-input") {
                return;
            }
            if (!target.closest("#sidebar")) {
                return;
            }

            const scope =
                target.closest(".mc-input-row") ||
                target.closest(".mc-admin-pwd-box") ||
                target.closest(".mc-admin-upgrades") ||
                target.closest(".mc-tool-body") ||
                target.closest("fieldset");
            if (!scope) {
                return;
            }

            const findSubmitBtn = (root) => {
                const buttons = Array.from(root.querySelectorAll("button:not([disabled])")).filter(
                    (b) =>
                        b.offsetParent !== null &&
                        !b.classList.contains("mc-admin-collapse-btn") &&
                        !b.classList.contains("mc-mini-del") &&
                        !b.classList.contains("mc-mini-edit") &&
                        b.id !== "mc-zone-undo-btn",
                );
                if (buttons.length === 0) {
                    return null;
                }
                return (
                    buttons.find((b) => b.classList.contains("active")) ||
                    buttons.find((b) => /login|unlock|save|update|set|add|go|send|apply|confirm/i.test(b.textContent || "")) ||
                    buttons[buttons.length - 1]
                );
            };

            const btn = findSubmitBtn(scope) || (scope.parentElement ? findSubmitBtn(scope.parentElement) : null);
            if (btn) {
                e.preventDefault();
                btn.click();
            }
        });
    }

    injectPingOptionIntoContextMenu() {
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
                        void this.pollPings();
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

    initMapListeners() {
        S.map.on("move zoom", () => {
            this.updateOffscreenIndicators();
        });
        S.map.on("mousemove", (e) => {
            if (this.drawingZone) {
                this.cursorLatLng = e.latlng;
                this.renderDrawPreview();
            }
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
                queueMicrotask(() => this.injectPingOptionIntoContextMenu());
            }
        });
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && this.drawingZone) {
                this.cancelZoneDrawing();
            }
        });
    }

    initMobileDoubleTap() {
        // Mobile double-tap opens the context menu instead of zooming
        const mapEl = document.getElementById("map");
        if (!mapEl) {
            return;
        }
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

    initChatBroadcastBar() {
        let obs = null;
        const tryInject = () => {
            const chatBox = document.getElementById("mc-chat-box");
            if (!chatBox) {
                return;
            }
            let bar = document.getElementById("mc-chat-admin-bar");
            if (!bar) {
                bar = document.createElement("div");
                bar.id = "mc-chat-admin-bar";
                bar.className = "mc-chat-admin-bar";
                bar.style.display = "none";
                bar.innerHTML = `
                    <input type="text" id="mc-chat-broadcast-input" class="mc-input" placeholder="Broadcast as [Server]..." maxlength="256">
                    <button type="button" id="mc-chat-broadcast-btn" class="mc-btn mc-btn-compact">Send</button>
                `;
                chatBox.appendChild(bar);

                const sendBroadcast = async () => {
                    const input = bar.querySelector("#mc-chat-broadcast-input");
                    const msg = input.value.trim();
                    if (!msg || !isAdminLoggedIn()) {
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
                    if (res.ok) {
                        input.value = "";
                    }
                };
                bar.querySelector("#mc-chat-broadcast-btn").onclick = sendBroadcast;
                bar.querySelector("#mc-chat-broadcast-input").onkeydown = (e) => {
                    if (e.key === "Enter") {
                        void sendBroadcast();
                    }
                };
            }
            bar.style.display = isAdminLoggedIn() ? "flex" : "none";
            if (obs) {
                obs.disconnect();
                obs = null;
            }
        };
        obs = new MutationObserver(tryInject);
        obs.observe(document.body, { childList: true, subtree: true });
        this.updateChatAdminBar = tryInject;
        tryInject();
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
        if (this.updateChatAdminBar) {
            this.updateChatAdminBar();
        }
        const zoneListEl = document.getElementById("mc-admin-zone-list");
        if (zoneListEl && zoneListEl.childElementCount === 0 && this.zones.length > 0) {
            this.renderAdminZoneList();
        }
        if (this.tickCounter % 4 === 0) {
            void this.pollPings();
        }
        if (this.tickCounter % 12 === 0) {
            void this.updateDayNightTint();
        }
    }

    /* ========================
     * 1. Off-Screen Indicators (reused DOM nodes — zero flicker)
     * ======================== */
    clearOffscreenPills() {
        for (const entry of this.offscreenPills.values()) {
            entry.btn.remove();
        }
        this.offscreenPills.clear();
    }

    updateOffscreenIndicators() {
        if (!this.offscreenContainer) {
            return;
        }
        if (!this.offscreenEnabled || !S.worldList.curWorld || !S.playerList) {
            this.clearOffscreenPills();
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
            let entry = this.offscreenPills.get(player.uuid);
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

                this.offscreenContainer.appendChild(btn);
                entry = { btn, ring, name };
                this.offscreenPills.set(player.uuid, entry);
            }

            entry.btn.style.left = `${ex}px`;
            entry.btn.style.top = `${ey}px`;
            entry.btn.title = `${player.name} — click to center`;
            entry.ring.style.transform = `rotate(${deg}deg)`;
            if (entry.name.textContent !== player.name) {
                entry.name.textContent = player.name;
            }
        }

        for (const [uuid, entry] of this.offscreenPills.entries()) {
            if (!activeUuids.has(uuid)) {
                entry.btn.remove();
                this.offscreenPills.delete(uuid);
            }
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
     * 3. Day / Night Visual Tint (deeper night)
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
                const brightness = (1 - nightFactor * 0.48).toFixed(2);
                const saturate = (1 - nightFactor * 0.25).toFixed(2);
                const hue = Math.round(-nightFactor * 14);
                tilePane.style.filter = `brightness(${brightness}) saturate(${saturate}) hue-rotate(${hue}deg)`;
            }
        } catch {
            // ignore
        }
    }

    /* ========================
     * 4. Admin Zones / Territories (legacy ID normalization + live preview + undo + edit)
     * ======================== */
    // Background refresh: updates the displayed list and latest version only. Never touches zoneDraft.
    async loadZones() {
        const snap = await fetchVersioned("api/zones");
        if (!snap) {
            return;
        }
        // Legacy zones without id get a deterministic id; it is persisted on the next successful save.
        this.zones = snap.items.map((z, idx) => ({
            ...z,
            id: z.id || `zone-${idx}-${String(z.name || "z").replace(/\W+/g, "")}`,
        }));
        this.zonesEtag = snap.etag;
        this.renderZones();
        this.renderAdminZoneList();
    }

    beginZoneDraft(editingId) {
        this.zoneDraft = createDraft(this.zones, this.zonesEtag, editingId);
        this.editingZoneId = editingId;
        clearConflict(document.getElementById("mc-zone-conflict"));
    }

    ensureZoneDraft() {
        if (!this.zoneDraft) {
            this.beginZoneDraft(null);
        }
    }

    setZoneStatus(text, color) {
        const el = document.getElementById("mc-zone-status");
        if (el) {
            el.textContent = text;
            el.style.color = color;
        }
    }

    async saveZoneDraft() {
        const nameInput = document.getElementById("mc-zone-name-input");
        const colorInput = document.getElementById("mc-zone-color-input");
        if (!S.worldList.curWorld || !nameInput || !colorInput || !isAdminLoggedIn()) {
            return;
        }
        const draft = this.zoneDraft;
        if (!draft) {
            this.setZoneStatus("Click Draw (or ✎) to start an edit", "#ff5555");
            return;
        }
        const name = nameInput.value.trim() || "Zone";
        const color = colorInput.value || "#55aa55";
        let nextList;
        if (draft.editingId) {
            const base = draft.baseItems.find((z) => z.id === draft.editingId);
            if (!base) {
                this.setZoneStatus("Zone not found in your starting version", "#ff5555");
                return;
            }
            const points = this.drawPoints.length >= 3 ? this.drawPoints.map((p) => [...p]) : base.points;
            nextList = draft.baseItems.map((z) => (z.id === draft.editingId ? { ...z, name, color, points } : z));
        } else {
            if (this.drawPoints.length < 3) {
                this.setZoneStatus("A zone needs at least 3 points", "#ff5555");
                return;
            }
            nextList = [
                ...draft.baseItems,
                {
                    id: Date.now().toString(36),
                    world: S.worldList.curWorld.name,
                    name,
                    color,
                    points: this.drawPoints.map((p) => [...p]),
                },
            ];
        }
        const result = await saveVersioned("api/zones", nextList, draft.baseEtag, getAdminPassword());
        if (this.zoneDraft !== draft) {
            return; // another edit was started while saving
        }
        if (result.status === "ok") {
            this.zones = nextList;
            this.zonesEtag = result.etag;
            nameInput.value = "";
            this.cancelZoneDrawing();
            this.setZoneStatus("Zone saved for all users", "#55ff55");
            this.renderZones();
            this.renderAdminZoneList();
            return;
        }
        this.setZoneStatus(describeSaveFailure(result), "#ff5555");
        if (result.status === "conflict" || result.status === "no-base") {
            const conflictEl = document.getElementById("mc-zone-conflict");
            if (conflictEl) {
                showConflict(conflictEl, {
                    message:
                        "Keep or copy your draft, or restart it on the latest version (nothing is merged automatically).",
                    draftJson: () =>
                        JSON.stringify(
                            {
                                id: draft.editingId,
                                name: nameInput.value.trim() || "Zone",
                                color: colorInput.value,
                                points: this.drawPoints,
                            },
                            null,
                            2,
                        ),
                    onRebase: () => void this.rebaseZoneDraft(),
                    onDiscard: () => {
                        nameInput.value = "";
                        this.cancelZoneDrawing();
                        this.setZoneStatus("", "");
                    },
                });
            }
        }
    }

    // Explicit user action: keep drawn points / form values, bind them to the latest version. User must Save again.
    async rebaseZoneDraft() {
        await this.loadZones();
        if (!this.zonesEtag) {
            this.setZoneStatus("Could not load the latest version", "#ff5555");
            return;
        }
        const oldId = this.zoneDraft?.editingId || null;
        const latest = oldId ? this.zones.find((z) => z.id === oldId) : null;
        this.beginZoneDraft(latest ? oldId : null);
        this.drawingZone = true;
        const saveBtn = document.getElementById("mc-zone-finish-btn");
        if (saveBtn) saveBtn.textContent = latest ? "Update" : "Save";
        this.renderDrawPreview();
        if (oldId && !latest) {
            this.setZoneStatus("This zone was deleted meanwhile: saving will add it as new.", "#ffaa00");
        } else if (latest) {
            this.setZoneStatus(`Latest saved name: "${latest.name}". Your draft is kept: review, then Save.`, "#ffaa00");
        } else {
            this.setZoneStatus("Draft moved onto the latest list: review, then Save.", "#ffaa00");
        }
    }

    async deleteZone(id) {
        if (!isAdminLoggedIn()) {
            return;
        }
        const nextList = this.zones.filter((item) => item.id !== id);
        const result = await saveVersioned("api/zones", nextList, this.zonesEtag, getAdminPassword());
        if (result.status === "ok") {
            this.zones = nextList;
            this.zonesEtag = result.etag;
            if (this.editingZoneId === id) {
                this.cancelZoneDrawing();
            }
            this.setZoneStatus("Zone deleted for all users", "#55ff55");
            this.renderZones();
            this.renderAdminZoneList();
            return;
        }
        this.setZoneStatus(
            result.status === "conflict" ? "Zones changed meanwhile: check the list and delete again." : describeSaveFailure(result),
            "#ff5555",
        );
        if (result.status === "conflict") {
            void this.loadZones();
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
            poly.bindTooltip(buildZoneTooltip(document, z), {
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
            drawBtn.textContent = `Drawing (${this.drawPoints.length})`;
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
        if (latlngs.length >= 2) {
            L.polyline(latlngs, {
                color: "#ffdd55",
                weight: 2,
                interactive: false,
            }).addTo(this.drawLayerGroup);
        }
        if (latlngs.length >= 3) {
            L.polygon(latlngs, {
                color: "#ffdd55",
                weight: 1.5,
                dashArray: "4, 4",
                fillColor: "#ffdd55",
                fillOpacity: 0.16,
                interactive: false,
            }).addTo(this.drawLayerGroup);
        }
        if (this.drawingZone && this.cursorLatLng && latlngs.length >= 1) {
            L.polyline([latlngs[latlngs.length - 1], this.cursorLatLng], {
                color: "#ffdd55",
                weight: 1.5,
                dashArray: "4, 4",
                opacity: 0.75,
                interactive: false,
            }).addTo(this.drawLayerGroup);
        }
    }

    cancelZoneDrawing() {
        this.drawingZone = false;
        this.editingZoneId = null;
        this.zoneDraft = null;
        clearConflict(document.getElementById("mc-zone-conflict"));
        this.drawPoints = [];
        this.cursorLatLng = null;
        this.drawLayerGroup.clearLayers();
        const drawBtn = document.getElementById("mc-zone-draw-btn");
        if (drawBtn) {
            drawBtn.classList.remove("active");
            drawBtn.textContent = "Draw";
        }
        const saveBtn = document.getElementById("mc-zone-finish-btn");
        if (saveBtn) {
            saveBtn.textContent = "Save";
        }
    }

    /* ========================
     * 5. Settings & Simplified Collapsible Admin UI (collapsed by default)
     * ======================== */
    initSettingsObserver() {
        let obs = null;
        const tryInject = () => {
            const container = document.getElementById("settings-content");
            if (!container) {
                return;
            }
            if (!document.getElementById("mc-day-night-toggle")) {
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
            }
            if (obs) {
                obs.disconnect();
                obs = null;
            }
        };
        obs = new MutationObserver(tryInject);
        obs.observe(document.body, { childList: true, subtree: true });
        tryInject();
    }

    initAdminObserver() {
        let obs = null;
        const tryInject = () => {
            const editor = document.querySelector(".mc-admin-editor");
            if (!editor) {
                return;
            }

            // Collapse Admin panel by default unless explicitly expanded
            const fs = editor.closest("fieldset");
            if (fs && !fs.querySelector(".mc-admin-collapse-btn")) {
                const legend = fs.querySelector("legend");
                const body = fs.querySelector(".mc-tool-body");
                if (legend && body) {
                    const collapsed = localStorage.getItem(ADMIN_COLLAPSED_KEY) !== "false";
                    body.style.display = collapsed ? "none" : "";
                    const btn = document.createElement("button");
                    btn.type = "button";
                    btn.className = "mc-admin-collapse-btn";
                    btn.textContent = collapsed ? "▸" : "▾";
                    btn.title = "Collapse / Expand Admin panel";
                    btn.onclick = (e) => {
                        e.stopPropagation();
                        const isHidden = body.style.display === "none";
                        body.style.display = isHidden ? "" : "none";
                        btn.textContent = isHidden ? "▾" : "▸";
                        localStorage.setItem(ADMIN_COLLAPSED_KEY, String(!isHidden));
                    };
                    legend.appendChild(btn);
                }
            }

            if (!document.getElementById("mc-admin-upgrades")) {
                const wrap = document.createElement("div");
                wrap.id = "mc-admin-upgrades";
                wrap.className = "mc-admin-upgrades";
                wrap.innerHTML = `
                    <label class="mc-admin-check">
                        <input type="checkbox" id="mc-admin-allow-pings" ${this.allowPings ? "checked" : ""}>
                        <span>Allow Map Pings</span>
                    </label>
                    <div class="mc-admin-subhead">Zones</div>
                    <div class="mc-input-row">
                        <input type="text" id="mc-zone-name-input" class="mc-input" placeholder="Zone name...">
                        <input type="color" id="mc-zone-color-input" class="mc-color-input" value="#55aa55">
                    </div>
                    <div class="mc-btn-row">
                        <button type="button" id="mc-zone-draw-btn" class="mc-btn">Draw</button>
                        <button type="button" id="mc-zone-undo-btn" class="mc-btn mc-btn-compact" title="Undo last point">↩</button>
                        <button type="button" id="mc-zone-finish-btn" class="mc-btn active">Save</button>
                    </div>
                    <div id="mc-zone-status" class="mc-shortcuts-hint"></div>
                    <div id="mc-zone-conflict" class="mc-tool-body" style="display:none"></div>
                    <div id="mc-admin-zone-list" class="mc-admin-list"></div>
                `;
                for (const id of ["#mc-zone-name-input", "#mc-zone-color-input"]) {
                    const el = wrap.querySelector(id);
                    el.addEventListener("input", () => this.ensureZoneDraft());
                    el.addEventListener("change", () => this.ensureZoneDraft());
                }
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

                const drawBtn = wrap.querySelector("#mc-zone-draw-btn");
                drawBtn.onclick = () => {
                    if (this.drawingZone) {
                        this.cancelZoneDrawing();
                    } else {
                        this.ensureZoneDraft();
                        this.drawingZone = true;
                        if (!this.editingZoneId) {
                            this.drawPoints = [];
                        }
                        drawBtn.classList.add("active");
                        this.renderDrawPreview();
                    }
                };

                wrap.querySelector("#mc-zone-undo-btn").onclick = () => {
                    if (this.drawPoints.length > 0) {
                        this.drawPoints.pop();
                        this.renderDrawPreview();
                    }
                };

                wrap.querySelector("#mc-zone-finish-btn").onclick = () => void this.saveZoneDraft();

                this.renderAdminZoneList();
                void this.loadZones();
            }

            if (obs) {
                obs.disconnect();
                obs = null;
            }
        };

        obs = new MutationObserver(tryInject);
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
            // Zone names/colors are user data: build with text nodes only, never innerHTML.
            const actions = document.createElement("span");
            actions.className = "mc-zone-actions";
            const editBtn = document.createElement("button");
            editBtn.type = "button";
            editBtn.className = "mc-mini-edit";
            editBtn.title = "Edit zone";
            editBtn.textContent = "✎";
            const delBtn = document.createElement("button");
            delBtn.type = "button";
            delBtn.className = "mc-mini-del";
            delBtn.title = "Delete zone";
            delBtn.textContent = "✕";
            actions.append(editBtn, delBtn);
            row.append(buildZoneLabel(document, z), actions);
            editBtn.onclick = () => {
                const nameInput = document.getElementById("mc-zone-name-input");
                const colorInput = document.getElementById("mc-zone-color-input");
                const drawBtn = document.getElementById("mc-zone-draw-btn");
                const saveBtn = document.getElementById("mc-zone-finish-btn");
                this.beginZoneDraft(z.id);
                this.drawingZone = true;
                this.drawPoints = Array.isArray(z.points) ? z.points.map((p) => [...p]) : [];
                if (nameInput) nameInput.value = z.name || "";
                if (colorInput) colorInput.value = z.color || "#55aa55";
                if (drawBtn) drawBtn.classList.add("active");
                if (saveBtn) saveBtn.textContent = "Update";
                this.renderDrawPreview();
            };
            delBtn.onclick = () => void this.deleteZone(z.id);
            list.appendChild(row);
        }
    }
}

export { MapUpgrades };
