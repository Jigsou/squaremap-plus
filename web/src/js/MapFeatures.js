import L from "leaflet";
import { S } from "./Squaremap.js";
import { fetchJSON } from "./util/fetch.ts";

const GRID_STORAGE_KEY = "squaremap_chunk_grid";
const WAYPOINTS_VISIBLE_KEY = "squaremap_waypoints_visible";

const WAYPOINT_ICONS = [
    { value: "★", label: "★ Star" },
    { value: "🏠", label: "🏠 Base" },
    { value: "🌾", label: "🌾 Farm" },
    { value: "🟣", label: "🟣 Portal" },
    { value: "🏰", label: "🏰 Fortress" },
    { value: "⚔", label: "⚔ Arena / Boss" },
    { value: "📦", label: "📦 Storage" },
    { value: "⚓", label: "⚓ Spawn" },
    { value: "💎", label: "💎 Mine / Shop" },
    { value: "📍", label: "📍 Pin" },
];

function escapeHtml(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function formatChatTime(ms) {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

class MapFeatures {
    constructor(sidebar) {
        this.sidebar = sidebar;
        this.gridEnabled = localStorage.getItem(GRID_STORAGE_KEY) === "true";
        this.waypointsVisible = localStorage.getItem(WAYPOINTS_VISIBLE_KEY) !== "false";
        this.adminPassword = null;
        this.isAdmin = false;
        this.waypoints = [];
        this.editingId = null;
        this.pickingWaypoint = false;

        this.gridLayer = L.layerGroup().addTo(S.map);
        this.waypointsLayer = L.layerGroup().addTo(S.map);

        this.buildChatUI();
        this.buildContextMenu();

        S.map.on("moveend zoomend", () => this.redrawGrid());
        S.map.on("click", (e) => {
            this.hideContextMenu();
            if (this.pickingWaypoint && this.wpInputX && this.wpInputZ) {
                const pt = S.toPoint(e.latlng);
                this.wpInputX.value = String(Math.floor(pt.x));
                this.wpInputZ.value = String(Math.floor(pt.y));
                this.setPickingWaypoint(false);
            }
        });
        S.map.on("contextmenu", (e) => {
            e.originalEvent.preventDefault();
            const pt = S.toPoint(e.latlng);
            this.showContextMenu(e.originalEvent.clientX, e.originalEvent.clientY, Math.floor(pt.x), Math.floor(pt.y), e.latlng);
        });
        document.addEventListener("click", () => this.hideContextMenu());

        this.chatTimer = window.setInterval(() => this.refreshChat(), 2000);
        this.waypointsTimer = window.setInterval(() => this.refreshWaypoints(), 10000);
        this.refreshChat();
        this.refreshWaypoints();
    }

    // --- Live Chat ---
    buildChatUI() {
        this.chatToggle = document.createElement("button");
        this.chatToggle.id = "mc-chat-toggle";
        this.chatToggle.type = "button";
        this.chatToggle.textContent = "Chat";
        this.chatToggle.addEventListener("click", (e) => {
            e.stopPropagation();
            this.chatBox.classList.toggle("open");
            this.chatToggle.classList.toggle("active", this.chatBox.classList.contains("open"));
            if (this.chatBox.classList.contains("open")) {
                this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
            }
        });

        this.chatBox = document.createElement("div");
        this.chatBox.id = "mc-chat-box";
        this.chatBox.addEventListener("click", (e) => e.stopPropagation());

        const header = document.createElement("div");
        header.className = "mc-chat-header";
        header.innerHTML = '<span>SERVER CHAT</span>';
        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "mc-icon-btn";
        closeBtn.textContent = "✕";
        closeBtn.addEventListener("click", () => {
            this.chatBox.classList.remove("open");
            this.chatToggle.classList.remove("active");
        });
        header.appendChild(closeBtn);

        this.chatMessages = document.createElement("div");
        this.chatMessages.className = "mc-chat-messages";
        this.chatMessages.innerHTML = '<div class="mc-chat-empty">No recent messages</div>';

        this.chatBox.appendChild(header);
        this.chatBox.appendChild(this.chatMessages);

        document.body.appendChild(this.chatToggle);
        document.body.appendChild(this.chatBox);
    }

    refreshChat() {
        void fetchJSON("tiles/chat.json").then((json) => {
            if (!json || !Array.isArray(json.messages)) {
                return;
            }
            if (json.messages.length === 0) {
                this.chatMessages.innerHTML = '<div class="mc-chat-empty">No recent messages</div>';
                return;
            }
            const wasAtBottom =
                this.chatMessages.scrollHeight - this.chatMessages.scrollTop - this.chatMessages.clientHeight < 24;
            this.chatMessages.innerHTML = json.messages
                .map((m) => {
                    const t = formatChatTime(m.time);
                    if (m.type === "join" || m.type === "leave") {
                        return `<div class="mc-chat-line mc-chat-sys"><span class="mc-chat-time">${t}</span> ${escapeHtml(m.sender)} ${escapeHtml(m.message)}</div>`;
                    }
                    return `<div class="mc-chat-line"><span class="mc-chat-time">${t}</span> <strong>&lt;${escapeHtml(m.sender)}&gt;</strong> ${escapeHtml(m.message)}</div>`;
                })
                .join("");
            if (wasAtBottom) {
                this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
            }
        });
    }

    // --- Right-Click Context Menu ---
    buildContextMenu() {
        this.contextMenu = document.createElement("div");
        this.contextMenu.id = "mc-context-menu";
        this.contextMenu.addEventListener("click", (e) => e.stopPropagation());
        document.body.appendChild(this.contextMenu);
    }

    showContextMenu(clientX, clientY, x, z, latlng) {
        const items = [
            {
                label: `Copy coords (${x}, ${z})`,
                action: () => void navigator.clipboard?.writeText(`${x} ${z}`),
            },
            {
                label: `Copy /tp @s ${x} ~ ${z}`,
                action: () => void navigator.clipboard?.writeText(`/tp @s ${x} ~ ${z}`),
            },
            {
                label: "Send to Nether Calc",
                action: () => {
                    this.sidebar.tools.inputX.value = String(x);
                    this.sidebar.tools.inputZ.value = String(z);
                    this.sidebar.tools.updatePortalCalc();
                    this.sidebar.openTab("Tools");
                },
            },
            {
                label: "Measure from here",
                action: () => {
                    this.sidebar.tools.clearMeasure();
                    this.sidebar.tools.setMeasuring(true);
                    this.sidebar.tools.onMapClick({ latlng });
                    this.sidebar.openTab("Tools");
                },
            },
        ];

        if (this.isAdmin) {
            items.push({
                label: "+ Add Waypoint here (Admin)",
                action: () => {
                    this.sidebar.openSettings();
                    if (this.wpInputX && this.wpInputZ) {
                        this.wpInputX.value = String(x);
                        this.wpInputZ.value = String(z);
                        this.wpInputName?.focus();
                    }
                },
            });
        }

        this.contextMenu.innerHTML = "";
        items.forEach((item) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "mc-ctx-item";
            btn.textContent = item.label;
            btn.addEventListener("click", () => {
                item.action();
                this.hideContextMenu();
            });
            this.contextMenu.appendChild(btn);
        });

        this.contextMenu.style.display = "flex";
        const rect = this.contextMenu.getBoundingClientRect();
        const left = Math.min(clientX, window.innerWidth - rect.width - 8);
        const top = Math.min(clientY, window.innerHeight - rect.height - 8);
        this.contextMenu.style.left = `${Math.max(8, left)}px`;
        this.contextMenu.style.top = `${Math.max(8, top)}px`;
    }

    hideContextMenu() {
        if (this.contextMenu) {
            this.contextMenu.style.display = "none";
        }
    }

    // --- Chunk & Region Grid ---
    setGridEnabled(enabled) {
        this.gridEnabled = enabled;
        localStorage.setItem(GRID_STORAGE_KEY, String(enabled));
        this.redrawGrid();
    }

    redrawGrid() {
        this.gridLayer.clearLayers();
        if (!this.gridEnabled || !S.scale) {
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

        // Region grid (512x512)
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
                }).addTo(this.gridLayer);
            }
            for (let z = rStartZ; z <= rEndZ; z += 512) {
                L.polyline([S.toLatLng(rStartX, z), S.toLatLng(rEndX, z)], {
                    color: "#ff5555",
                    weight: 1.5,
                    opacity: 0.45,
                    interactive: false,
                }).addTo(this.gridLayer);
            }
        }

        // Chunk grid (16x16) when zoomed in close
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
                    }).addTo(this.gridLayer);
                }
                for (let z = cStartZ; z <= cEndZ; z += 16) {
                    if (z % 512 === 0) continue;
                    L.polyline([S.toLatLng(cStartX, z), S.toLatLng(cEndX, z)], {
                        color: "#ffffff",
                        weight: 1,
                        opacity: 0.2,
                        interactive: false,
                    }).addTo(this.gridLayer);
                }
            }
        }
    }

    // --- Shared Waypoints ---
    setWaypointsVisible(visible) {
        this.waypointsVisible = visible;
        localStorage.setItem(WAYPOINTS_VISIBLE_KEY, String(visible));
        this.renderWaypoints();
    }

    async refreshWaypoints() {
        try {
            const res = await fetch("api/waypoints", { cache: "no-store" });
            if (!res.ok) return;
            const data = await res.json();
            if (Array.isArray(data)) {
                this.waypoints = data;
                this.renderWaypoints();
                this.renderAdminList();
            }
        } catch {
            // ignore network errors
        }
    }

    renderWaypoints() {
        this.waypointsLayer.clearLayers();
        if (!this.waypointsVisible || !S.worldList?.curWorld) {
            return;
        }
        const curWorld = S.worldList.curWorld.name;
        this.waypoints
            .filter((wp) => wp.world === curWorld && wp.visible !== false)
            .forEach((wp) => {
                const latlng = S.toLatLng(Number(wp.x), Number(wp.z));
                const color = wp.color || "#ffaa00";
                const iconChar = wp.icon || "★";
                const icon = L.divIcon({
                    className: "mc-waypoint-wrapper",
                    html: `<div class="mc-waypoint-pin" style="border-color:${escapeHtml(color)}"><span class="mc-wp-icon" style="color:${escapeHtml(color)}">${escapeHtml(iconChar)}</span><span class="mc-wp-name">${escapeHtml(wp.name)}</span></div>`,
                    iconSize: [0, 0],
                    iconAnchor: [0, 0],
                });
                const popupHtml = `
                    <div class="mc-wp-popup">
                        <strong>${escapeHtml(iconChar)} ${escapeHtml(wp.name)}</strong>
                        <div>X: ${wp.x}, Z: ${wp.z}</div>
                        ${wp.description ? `<div class="mc-wp-desc">${escapeHtml(wp.description)}</div>` : ""}
                    </div>
                `;
                L.marker(latlng, { icon }).bindPopup(popupHtml).addTo(this.waypointsLayer);
            });
    }

    // --- Admin Waypoint Editor (mounted in Settings panel) ---
    buildAdminSection(parent) {
        const fs = document.createElement("fieldset");
        const legend = document.createElement("legend");
        legend.textContent = "Admin";
        fs.appendChild(legend);

        const body = document.createElement("div");
        body.className = "mc-tool-body";

        this.adminAuthBox = document.createElement("div");
        this.adminAuthBox.className = "mc-tool-body";

        const passInput = document.createElement("input");
        passInput.type = "password";
        passInput.placeholder = "Admin password";
        passInput.className = "mc-input";

        const authStatus = document.createElement("div");
        authStatus.className = "mc-shortcuts-hint";
        authStatus.textContent = "Default: changeme (in admin-password.txt)";

        const unlockBtn = document.createElement("button");
        unlockBtn.type = "button";
        unlockBtn.className = "mc-btn";
        unlockBtn.textContent = "Unlock Admin Mode";
        unlockBtn.addEventListener("click", async () => {
            const pwd = passInput.value;
            if (!pwd) return;
            unlockBtn.textContent = "Checking...";
            try {
                const res = await fetch("api/admin/auth", {
                    method: "POST",
                    headers: { "X-Admin-Password": pwd },
                });
                if (res.ok) {
                    this.adminPassword = pwd;
                    this.isAdmin = true;
                    this.adminAuthBox.style.display = "none";
                    this.adminEditorBox.style.display = "flex";
                    this.renderAdminList();
                } else {
                    authStatus.textContent = "Invalid password";
                    authStatus.style.color = "#ff5555";
                }
            } catch {
                authStatus.textContent = "Connection error";
                authStatus.style.color = "#ff5555";
            }
            unlockBtn.textContent = "Unlock Admin Mode";
        });

        this.adminAuthBox.appendChild(passInput);
        this.adminAuthBox.appendChild(unlockBtn);
        this.adminAuthBox.appendChild(authStatus);

        // Unlocked editor
        this.adminEditorBox = document.createElement("div");
        this.adminEditorBox.className = "mc-admin-editor";
        this.adminEditorBox.style.display = "none";

        this.wpInputName = document.createElement("input");
        this.wpInputName.type = "text";
        this.wpInputName.placeholder = "Waypoint name";
        this.wpInputName.className = "mc-input";

        const coordRow = document.createElement("div");
        coordRow.className = "mc-input-row";
        this.wpInputX = document.createElement("input");
        this.wpInputX.type = "number";
        this.wpInputX.placeholder = "X";
        this.wpInputX.className = "mc-input";
        this.wpInputZ = document.createElement("input");
        this.wpInputZ.type = "number";
        this.wpInputZ.placeholder = "Z";
        this.wpInputZ.className = "mc-input";
        coordRow.appendChild(this.wpInputX);
        coordRow.appendChild(this.wpInputZ);

        const styleRow = document.createElement("div");
        styleRow.className = "mc-input-row";
        this.wpIconSelect = document.createElement("select");
        this.wpIconSelect.className = "mc-select";
        WAYPOINT_ICONS.forEach((ic) => {
            const o = document.createElement("option");
            o.value = ic.value;
            o.textContent = ic.label;
            this.wpIconSelect.appendChild(o);
        });
        this.wpColorInput = document.createElement("input");
        this.wpColorInput.type = "color";
        this.wpColorInput.value = "#ffaa00";
        this.wpColorInput.className = "mc-color-input";
        styleRow.appendChild(this.wpIconSelect);
        styleRow.appendChild(this.wpColorInput);

        this.wpDescInput = document.createElement("input");
        this.wpDescInput.type = "text";
        this.wpDescInput.placeholder = "Description (optional)";
        this.wpDescInput.className = "mc-input";

        const btnRow = document.createElement("div");
        btnRow.className = "mc-btn-row";
        this.wpPickBtn = document.createElement("button");
        this.wpPickBtn.type = "button";
        this.wpPickBtn.className = "mc-btn";
        this.wpPickBtn.textContent = "Pick Map";
        this.wpPickBtn.addEventListener("click", () => this.setPickingWaypoint(!this.pickingWaypoint));

        this.wpSaveBtn = document.createElement("button");
        this.wpSaveBtn.type = "button";
        this.wpSaveBtn.className = "mc-btn active";
        this.wpSaveBtn.textContent = "Save Waypoint";
        this.wpSaveBtn.addEventListener("click", () => void this.saveCurrentWaypoint());

        btnRow.appendChild(this.wpPickBtn);
        btnRow.appendChild(this.wpSaveBtn);

        this.adminStatus = document.createElement("div");
        this.adminStatus.className = "mc-shortcuts-hint";

        this.adminList = document.createElement("div");
        this.adminList.className = "mc-admin-list";

        this.adminEditorBox.appendChild(this.wpInputName);
        this.adminEditorBox.appendChild(coordRow);
        this.adminEditorBox.appendChild(styleRow);
        this.adminEditorBox.appendChild(this.wpDescInput);
        this.adminEditorBox.appendChild(btnRow);
        this.adminEditorBox.appendChild(this.adminStatus);
        this.adminEditorBox.appendChild(this.adminList);

        body.appendChild(this.adminAuthBox);
        body.appendChild(this.adminEditorBox);
        fs.appendChild(body);
        parent.appendChild(fs);
    }

    setPickingWaypoint(active) {
        this.pickingWaypoint = active;
        if (this.wpPickBtn) {
            this.wpPickBtn.classList.toggle("active", active);
            this.wpPickBtn.textContent = active ? "Click map..." : "Pick Map";
        }
        S.map.getContainer().style.cursor = active ? "crosshair" : "";
    }

    async saveCurrentWaypoint() {
        const name = this.wpInputName.value.trim();
        const x = Number(this.wpInputX.value);
        const z = Number(this.wpInputZ.value);
        const world = S.worldList?.curWorld?.name;
        if (!name || this.wpInputX.value === "" || this.wpInputZ.value === "" || Number.isNaN(x) || Number.isNaN(z) || !world) {
            this.adminStatus.textContent = "Enter name, X and Z";
            return;
        }
        const wp = {
            id: this.editingId || `wp_${Date.now()}`,
            name,
            world,
            x: Math.floor(x),
            z: Math.floor(z),
            icon: this.wpIconSelect.value,
            color: this.wpColorInput.value,
            description: this.wpDescInput.value.trim(),
            visible: true,
        };
        if (this.editingId) {
            this.waypoints = this.waypoints.map((item) => (item.id === this.editingId ? wp : item));
            this.editingId = null;
        } else {
            this.waypoints.push(wp);
        }
        await this.pushWaypointsToServer();
        this.wpInputName.value = "";
        this.wpDescInput.value = "";
        this.wpSaveBtn.textContent = "Save Waypoint";
    }

    async pushWaypointsToServer() {
        if (!this.isAdmin || !this.adminPassword) return;
        try {
            const res = await fetch("api/waypoints", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-Admin-Password": this.adminPassword,
                },
                body: JSON.stringify(this.waypoints),
            });
            if (res.ok) {
                this.adminStatus.textContent = "Saved for all users!";
                this.adminStatus.style.color = "#55ff55";
                this.renderWaypoints();
                this.renderAdminList();
            } else {
                this.adminStatus.textContent = "Save failed (unauthorized)";
                this.adminStatus.style.color = "#ff5555";
            }
        } catch {
            this.adminStatus.textContent = "Network error";
            this.adminStatus.style.color = "#ff5555";
        }
    }

    renderAdminList() {
        if (!this.adminList || !this.isAdmin) return;
        this.adminList.innerHTML = "";
        this.waypoints.forEach((wp) => {
            const row = document.createElement("div");
            row.className = "mc-stat-row";
            const label = document.createElement("span");
            label.textContent = `${wp.icon || "★"} ${wp.name} (${wp.x}, ${wp.z})`;
            label.style.cursor = "pointer";
            label.title = "Click to edit";
            label.addEventListener("click", () => {
                this.editingId = wp.id;
                this.wpInputName.value = wp.name;
                this.wpInputX.value = String(wp.x);
                this.wpInputZ.value = String(wp.z);
                this.wpIconSelect.value = wp.icon || "★";
                this.wpColorInput.value = wp.color || "#ffaa00";
                this.wpDescInput.value = wp.description || "";
                this.wpSaveBtn.textContent = "Update Waypoint";
            });
            const delBtn = document.createElement("button");
            delBtn.type = "button";
            delBtn.className = "mc-mini-del";
            delBtn.textContent = "✕";
            delBtn.addEventListener("click", () => {
                this.waypoints = this.waypoints.filter((item) => item.id !== wp.id);
                void this.pushWaypointsToServer();
            });
            row.appendChild(label);
            row.appendChild(delBtn);
            this.adminList.appendChild(row);
        });
    }

    remove() {
        clearInterval(this.chatTimer);
        clearInterval(this.waypointsTimer);
        this.chatToggle.remove();
        this.chatBox.remove();
        this.contextMenu.remove();
        this.gridLayer.remove();
        this.waypointsLayer.remove();
    }
}

export { MapFeatures };
