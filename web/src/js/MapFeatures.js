import L from "leaflet";
import { S } from "./Squaremap.js";
import { showToast } from "./features/Toast.js";
import { fetchJSON } from "./util/fetch.ts";
import {
    clearConflict,
    createDraft,
    describeSaveFailure,
    fetchVersioned,
    saveVersioned,
    showConflict,
} from "./util/versioned.js";

const GRID_STORAGE_KEY = "squaremap_chunk_grid";
const WAYPOINTS_VISIBLE_KEY = "squaremap_waypoints_visible";

const KEY_ICON_SVG =
    '<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" shape-rendering="crispEdges"><path d="M5 3a3.5 3.5 0 1 0 3.2 4.9H11v2h2V7.9h1V6.1H8.2A3.5 3.5 0 0 0 5 3zm0 2a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z"/></svg>';

// Crisp 16x16 Minecraft-styled SVG waypoint icons (no emojis)
const WAYPOINT_ICONS = [
    {
        id: "star",
        label: "Star",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 1.5l1.9 4.1 4.6.5-3.4 3.1.9 4.5L8 11.4 4 13.7l.9-4.5-3.4-3.1 4.6-.5z"/></svg>',
    },
    {
        id: "base",
        label: "Base",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 2L1.5 7.5H3.5V14H6.5V10H9.5V14H12.5V7.5H14.5L8 2z"/></svg>',
    },
    {
        id: "portal",
        label: "Portal",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M3 1.5h10v13H3v-13zm2.5 2.5v8h5V4h-5z"/></svg>',
    },
    {
        id: "farm",
        label: "Farm",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M7 2h2v3H7V2zM3.5 5.5H7v2.5H3.5V5.5zm5.5 0h3.5v2.5H9V5.5zM7 8.5h2V14H7V8.5z"/></svg>',
    },
    {
        id: "fortress",
        label: "Fortress",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M2 2h2.5v2.5H6.8V2h2.4v2.5h2.3V2H14v12H9.5v-3.5h-3V14H2V2z"/></svg>',
    },
    {
        id: "sword",
        label: "Combat",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M12.5 2H14v1.5L8.2 9.3l1.6 1.6-1.1 1.1-1.6-1.6-2 2L4 11.3l2-2-1.6-1.6 1.1-1.1 1.6 1.6L12.5 2z"/></svg>',
    },
    {
        id: "chest",
        label: "Storage",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M2 4h12v9H2V4zm1.5 1.5v2.5h3.2V7h2.6v1h3.2V5.5h-9zm0 4v2h9v-2H9.3v1H6.7v-1H3.5z"/></svg>',
    },
    {
        id: "spawn",
        label: "Spawn",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 1.5L9.8 6.2 14.5 8 9.8 9.8 8 14.5 6.2 9.8 1.5 8 6.2 6.2 8 1.5zm0 4.8a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4z"/></svg>',
    },
    {
        id: "diamond",
        label: "Mine / Shop",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M5 2.5h6L14.5 6.5 8 14 1.5 6.5 5 2.5z"/></svg>',
    },
    {
        id: "pin",
        label: "Marker",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 1.5a4.5 4.5 0 0 0-4.5 4.5c0 3.2 4.5 8.5 4.5 8.5s4.5-5.3 4.5-8.5A4.5 4.5 0 0 0 8 1.5zm0 2.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"/></svg>',
    },
];

function getIconSvg(iconId) {
    const found = WAYPOINT_ICONS.find((ic) => ic.id === iconId);
    return found ? found.svg : WAYPOINT_ICONS[0].svg;
}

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
        this.waypointsEtag = null;
        // Draft bound to the list snapshot + ETag that existed when the edit started.
        this.wpDraft = null;
        this.pickingWaypoint = false;

        this.gridLayer = L.layerGroup().addTo(S.map);
        this.waypointsLayer = L.layerGroup().addTo(S.map);

        this.buildChatUI();
        this.buildContextMenu();

        S.map.on("moveend zoomend", () => this.redrawGrid());
        S.map.on("click", (e) => {
            this.hideContextMenu();
            if (this.pickingWaypoint && this.wpInputX && this.wpInputZ) {
                this.ensureWpDraft();
                const pt = S.toPoint(e.latlng);
                this.wpInputX.value = String(Math.floor(pt.x));
                this.wpInputZ.value = String(Math.floor(pt.y));
                this.setPickingWaypoint(false);
            }
        });
        S.map.on("contextmenu", (e) => {
            e.originalEvent.preventDefault();
            const pt = S.toPoint(e.latlng);
            this.showContextMenu(
                e.originalEvent.clientX,
                e.originalEvent.clientY,
                Math.floor(pt.x),
                Math.floor(pt.y),
                e.latlng,
            );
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
        header.innerHTML = "<span>SERVER CHAT</span>";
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
                    if (m.type === "death") {
                        return `<div class="mc-chat-line mc-chat-death"><span class="mc-chat-time">${t}</span> ${escapeHtml(m.message)}</div>`;
                    }
                    if (m.type === "server") {
                        const prefix = m.sender ? `[${escapeHtml(m.sender)}] ` : "";
                        return `<div class="mc-chat-line mc-chat-server"><span class="mc-chat-time">${t}</span> <strong>${prefix}</strong>${escapeHtml(m.message)}</div>`;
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

    // Uses the ruler's copy helper (it also works on plain HTTP) and tells the user the real result.
    async copyToClipboard(text) {
        const ok = await this.sidebar.tools.copyText(text);
        showToast(ok ? "Copied!" : "Copy failed: select and copy by hand");
    }

    showContextMenu(clientX, clientY, x, z, latlng) {
        const items = [
            {
                label: `Copy coords (${x}, ${z})`,
                action: () => void this.copyToClipboard(`${x} ${z}`),
            },
            {
                label: `Copy /tp @s ${x} ~ ${z}`,
                action: () => void this.copyToClipboard(`/tp @s ${x} ~ ${z}`),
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
                        // "Add" always means a new waypoint: leave any waypoint that was being edited.
                        if (this.wpDraft?.editingId) {
                            this.clearWpForm();
                        }
                        this.ensureWpDraft();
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

    // --- Shared Waypoints (Compact icon box, expands on hover) ---
    setWaypointsVisible(visible) {
        this.waypointsVisible = visible;
        localStorage.setItem(WAYPOINTS_VISIBLE_KEY, String(visible));
        this.renderWaypoints();
    }

    // Background refresh: updates the displayed list and latest version only. Never touches wpDraft.
    async refreshWaypoints() {
        const snap = await fetchVersioned("api/waypoints");
        if (!snap) return;
        this.waypoints = snap.items;
        this.waypointsEtag = snap.etag;
        this.renderWaypoints();
        this.renderAdminList();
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
                // Only a plain hex color is accepted: anything else could add CSS (for example a remote image).
                const color = /^#[0-9a-fA-F]{3,8}$/.test(String(wp.color)) ? wp.color : "#ffaa00";
                const svg = getIconSvg(wp.icon);
                const icon = L.divIcon({
                    className: "mc-waypoint-wrapper",
                    html: `<div class="mc-waypoint-pin" style="border-color:${escapeHtml(color)}"><span class="mc-wp-icon" style="color:${escapeHtml(color)}">${svg}</span><span class="mc-wp-name">${escapeHtml(wp.name)}</span></div>`,
                    iconSize: [0, 0],
                    iconAnchor: [0, 0],
                });
                const popupHtml = `
                    <div class="mc-wp-popup">
                        <strong>${escapeHtml(wp.name)}</strong>
                        <div>X: ${escapeHtml(wp.x)}, Z: ${escapeHtml(wp.z)}</div>
                        ${wp.description ? `<div class="mc-wp-desc">${escapeHtml(wp.description)}</div>` : ""}
                    </div>
                `;
                L.marker(latlng, { icon }).bindPopup(popupHtml).addTo(this.waypointsLayer);
            });
    }

    // --- Admin Waypoint & Server Settings Editor ---
    buildAdminSection(parent) {
        const fs = document.createElement("fieldset");
        const legend = document.createElement("legend");
        legend.textContent = "Admin";
        fs.appendChild(legend);

        const body = document.createElement("div");
        body.className = "mc-tool-body";

        // Compact inline unlock row
        this.adminAuthBox = document.createElement("div");
        this.adminAuthBox.className = "mc-tool-body";

        const authRow = document.createElement("div");
        authRow.className = "mc-input-row";

        const passInput = document.createElement("input");
        passInput.type = "password";
        passInput.placeholder = "Password";
        passInput.className = "mc-input";

        const unlockBtn = document.createElement("button");
        unlockBtn.type = "button";
        unlockBtn.className = "mc-btn mc-btn-compact";
        unlockBtn.textContent = "Unlock";

        const authStatus = document.createElement("div");
        authStatus.className = "mc-shortcuts-hint";
        authStatus.style.display = "none";

        // Check if password is still default ("changeme")
        void fetch("api/admin/settings", { cache: "no-store" })
            .then((r) => (r.ok ? r.json() : null))
            .then((cfg) => {
                if (cfg && cfg.isDefault) {
                    authStatus.textContent = "Default: changeme";
                    authStatus.style.display = "block";
                }
            })
            .catch(() => {});

        unlockBtn.addEventListener("click", async () => {
            const pwd = passInput.value;
            if (!pwd) return;
            unlockBtn.textContent = "...";
            try {
                const res = await fetch("api/admin/auth", {
                    method: "POST",
                    headers: { "X-Admin-Password": pwd },
                });
                if (res.ok) {
                    const data = await res.json().catch(() => ({}));
                    this.adminPassword = pwd;
                    this.isAdmin = true;
                    this.adminAuthBox.style.display = "none";
                    this.adminEditorBox.style.display = "flex";
                    if (typeof data.hideSneaking === "boolean" && this.hideSneakingCb) {
                        this.hideSneakingCb.checked = data.hideSneaking;
                    }
                    if (data.isDefault && this.pwdBox && this.pwdChangeHint) {
                        this.pwdBox.style.display = "flex";
                        this.pwdChangeHint.textContent = "First login: set a new admin password";
                        this.pwdChangeHint.style.color = "#ffaa00";
                    }
                    this.renderAdminList();
                } else {
                    authStatus.textContent = "Invalid password";
                    authStatus.style.color = "#ff5555";
                    authStatus.style.display = "block";
                }
            } catch {
                authStatus.textContent = "Connection error";
                authStatus.style.color = "#ff5555";
                authStatus.style.display = "block";
            }
            unlockBtn.textContent = "Unlock";
        });

        authRow.appendChild(passInput);
        authRow.appendChild(unlockBtn);
        this.adminAuthBox.appendChild(authRow);
        this.adminAuthBox.appendChild(authStatus);

        // Unlocked editor
        this.adminEditorBox = document.createElement("div");
        this.adminEditorBox.className = "mc-admin-editor";
        this.adminEditorBox.style.display = "none";

        // Admin topbar: Hide sneaking toggle + small key icon to toggle Change Password
        const topbar = document.createElement("div");
        topbar.className = "mc-admin-topbar";

        const sneakLabel = document.createElement("label");
        sneakLabel.className = "mc-admin-check";
        this.hideSneakingCb = document.createElement("input");
        this.hideSneakingCb.type = "checkbox";
        this.hideSneakingCb.checked = true;
        this.hideSneakingCb.addEventListener("change", async () => {
            const wanted = this.hideSneakingCb.checked;
            try {
                const res = await fetch("api/admin/settings", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "X-Admin-Password": this.adminPassword,
                    },
                    body: JSON.stringify({ hideSneaking: wanted }),
                });
                if (res.ok) {
                    this.adminStatus.textContent = wanted ? "Sneaking players hidden" : "Sneaking players visible";
                    this.adminStatus.style.color = "#55ff55";
                } else {
                    // Refused (wrong password, too many tries...): put the box back so it shows the real setting.
                    this.hideSneakingCb.checked = !wanted;
                    this.adminStatus.textContent = "Setting not saved (refused by the server)";
                    this.adminStatus.style.color = "#ff5555";
                }
            } catch {
                this.hideSneakingCb.checked = !wanted;
                this.adminStatus.textContent = "Failed to save setting";
                this.adminStatus.style.color = "#ff5555";
            }
        });
        sneakLabel.appendChild(this.hideSneakingCb);
        sneakLabel.appendChild(document.createTextNode("Hide sneaking"));

        const keyBtn = document.createElement("button");
        keyBtn.type = "button";
        keyBtn.className = "mc-icon-btn";
        keyBtn.title = "Change admin password";
        keyBtn.innerHTML = KEY_ICON_SVG;
        keyBtn.addEventListener("click", () => {
            const visible = this.pwdBox.style.display === "flex";
            this.pwdBox.style.display = visible ? "none" : "flex";
            keyBtn.classList.toggle("active", !visible);
        });

        topbar.appendChild(sneakLabel);
        topbar.appendChild(keyBtn);

        // Collapsible Change Password box
        this.pwdBox = document.createElement("div");
        this.pwdBox.className = "mc-admin-pwd-box";
        this.pwdBox.style.display = "none";

        const pwdRow = document.createElement("div");
        pwdRow.className = "mc-input-row";
        const newPwdInput = document.createElement("input");
        newPwdInput.type = "password";
        newPwdInput.placeholder = "New admin password";
        newPwdInput.className = "mc-input";
        const savePwdBtn = document.createElement("button");
        savePwdBtn.type = "button";
        savePwdBtn.className = "mc-btn mc-btn-compact";
        savePwdBtn.textContent = "Set";
        this.pwdChangeHint = document.createElement("div");
        this.pwdChangeHint.className = "mc-shortcuts-hint";

        savePwdBtn.addEventListener("click", async () => {
            const newPwd = newPwdInput.value.trim();
            if (newPwd.length < 8 || newPwd.length > 128) {
                this.pwdChangeHint.textContent = "Password must be 8-128 characters";
                this.pwdChangeHint.style.color = "#ff5555";
                return;
            }
            if (newPwd.toLowerCase() === "changeme") {
                this.pwdChangeHint.textContent = "This password is not allowed";
                this.pwdChangeHint.style.color = "#ff5555";
                return;
            }
            if (!/^[\x20-\x7E]+$/.test(newPwd)) {
                this.pwdChangeHint.textContent = "Use plain ASCII characters only (no accents, emoji or other alphabets)";
                this.pwdChangeHint.style.color = "#ff5555";
                return;
            }
            try {
                const res = await fetch("api/admin/password", {
                    method: "POST",
                    headers: { "X-Admin-Password": this.adminPassword },
                    body: newPwd,
                });
                if (res.ok) {
                    this.adminPassword = newPwd;
                    newPwdInput.value = "";
                    this.pwdChangeHint.textContent = "Password updated!";
                    this.pwdChangeHint.style.color = "#55ff55";
                    setTimeout(() => {
                        this.pwdBox.style.display = "none";
                        keyBtn.classList.remove("active");
                    }, 1200);
                } else {
                    const err = await res.json().catch(() => ({}));
                    this.pwdChangeHint.textContent = String(err.error || "Failed to update password");
                    this.pwdChangeHint.style.color = "#ff5555";
                }
            } catch {
                this.pwdChangeHint.textContent = "Network error";
                this.pwdChangeHint.style.color = "#ff5555";
            }
        });
        pwdRow.appendChild(newPwdInput);
        pwdRow.appendChild(savePwdBtn);
        this.pwdBox.appendChild(pwdRow);
        this.pwdBox.appendChild(this.pwdChangeHint);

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
            o.value = ic.id;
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

        this.wpConflictBox = document.createElement("div");
        this.wpConflictBox.className = "mc-tool-body";
        this.wpConflictBox.style.display = "none";

        this.adminList = document.createElement("div");
        this.adminList.className = "mc-admin-list";

        // Any user edit of the form starts a draft bound to the current snapshot (if none yet).
        for (const el of [
            this.wpInputName,
            this.wpInputX,
            this.wpInputZ,
            this.wpIconSelect,
            this.wpColorInput,
            this.wpDescInput,
        ]) {
            el.addEventListener("input", () => this.ensureWpDraft());
            el.addEventListener("change", () => this.ensureWpDraft());
        }

        this.adminEditorBox.appendChild(topbar);
        this.adminEditorBox.appendChild(this.pwdBox);
        this.adminEditorBox.appendChild(this.wpInputName);
        this.adminEditorBox.appendChild(coordRow);
        this.adminEditorBox.appendChild(styleRow);
        this.adminEditorBox.appendChild(this.wpDescInput);
        this.adminEditorBox.appendChild(btnRow);
        this.adminEditorBox.appendChild(this.adminStatus);
        this.adminEditorBox.appendChild(this.wpConflictBox);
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

    beginWpDraft(editingId) {
        this.wpDraft = createDraft(this.waypoints, this.waypointsEtag, editingId);
        clearConflict(this.wpConflictBox);
        if (this.wpSaveBtn) {
            this.wpSaveBtn.textContent = editingId ? "Update Waypoint" : "Save Waypoint";
        }
    }

    ensureWpDraft() {
        if (!this.wpDraft) {
            this.beginWpDraft(null);
        }
    }

    clearWpForm() {
        this.wpDraft = null;
        this.wpInputName.value = "";
        this.wpDescInput.value = "";
        this.wpSaveBtn.textContent = "Save Waypoint";
        clearConflict(this.wpConflictBox);
    }

    readWpForm() {
        const name = this.wpInputName.value.trim();
        const x = Number(this.wpInputX.value);
        const z = Number(this.wpInputZ.value);
        const world = S.worldList?.curWorld?.name;
        if (
            !name ||
            this.wpInputX.value === "" ||
            this.wpInputZ.value === "" ||
            !Number.isFinite(x) ||
            !Number.isFinite(z) ||
            !world
        ) {
            return null;
        }
        return {
            id: this.wpDraft?.editingId || `wp_${Date.now()}`,
            name,
            world,
            x: Math.floor(x),
            z: Math.floor(z),
            icon: this.wpIconSelect.value,
            color: this.wpColorInput.value,
            description: this.wpDescInput.value.trim(),
            visible: true,
        };
    }

    setAdminStatus(text, color) {
        this.adminStatus.textContent = text;
        this.adminStatus.style.color = color;
    }

    async saveCurrentWaypoint() {
        if (!this.isAdmin || !this.adminPassword) return;
        const wp = this.readWpForm();
        if (!wp) {
            this.setAdminStatus("Enter name, X and Z", "#ff5555");
            return;
        }
        const draft = this.wpDraft;
        if (!draft) {
            this.setAdminStatus("Start an edit first", "#ff5555");
            return;
        }
        const nextList = draft.editingId
            ? draft.baseItems.map((item) => (item.id === draft.editingId ? { ...item, ...wp } : item))
            : [...draft.baseItems, wp];
        const result = await saveVersioned("api/waypoints", nextList, draft.baseEtag, this.adminPassword);
        if (this.wpDraft !== draft) {
            return; // the user started another edit while saving
        }
        if (result.status === "ok") {
            this.waypoints = nextList;
            this.waypointsEtag = result.etag;
            this.clearWpForm();
            this.setAdminStatus("Saved for all users!", "#55ff55");
            this.renderWaypoints();
            this.renderAdminList();
            return;
        }
        this.setAdminStatus(describeSaveFailure(result), "#ff5555");
        if (result.status === "conflict" || result.status === "no-base") {
            this.showWpConflict(wp);
        }
    }

    showWpConflict(wp) {
        showConflict(this.wpConflictBox, {
            message: "Keep or copy your draft, or restart it on the latest version (nothing is merged automatically).",
            draftJson: () => JSON.stringify(this.readWpForm() || wp, null, 2),
            onRebase: () => void this.rebaseWpDraft(),
            onDiscard: () => this.clearWpForm(),
        });
    }

    // Explicit user action: bind the kept form values to the latest version. The user must review and Save again.
    async rebaseWpDraft() {
        await this.refreshWaypoints();
        if (!this.waypointsEtag) {
            this.setAdminStatus("Could not load the latest version", "#ff5555");
            return;
        }
        const oldId = this.wpDraft?.editingId || null;
        const latest = oldId ? this.waypoints.find((item) => item.id === oldId) : null;
        this.beginWpDraft(latest ? oldId : null);
        if (oldId && !latest) {
            this.setAdminStatus("This waypoint was deleted meanwhile: saving will add it as new.", "#ffaa00");
        } else if (latest) {
            this.setAdminStatus(
                `Latest saved: ${latest.name} (${latest.x}, ${latest.z}). Your values are kept: review, then Save.`,
                "#ffaa00",
            );
        } else {
            this.setAdminStatus("Draft moved onto the latest list: review, then Save.", "#ffaa00");
        }
    }

    async deleteWaypoint(id) {
        if (!this.isAdmin || !this.adminPassword) return;
        const baseEtag = this.waypointsEtag;
        const nextList = this.waypoints.filter((item) => item.id !== id);
        const result = await saveVersioned("api/waypoints", nextList, baseEtag, this.adminPassword);
        if (result.status === "ok") {
            this.waypoints = nextList;
            this.waypointsEtag = result.etag;
            this.setAdminStatus("Deleted for all users", "#55ff55");
            this.renderWaypoints();
            this.renderAdminList();
            return;
        }
        this.setAdminStatus(
            result.status === "conflict"
                ? "List changed meanwhile: check it and delete again."
                : describeSaveFailure(result),
            "#ff5555",
        );
        if (result.status === "conflict") {
            void this.refreshWaypoints();
        }
    }

    renderAdminList() {
        if (!this.adminList || !this.isAdmin) return;
        this.adminList.innerHTML = "";
        this.waypoints.forEach((wp) => {
            const row = document.createElement("div");
            row.className = "mc-stat-row";
            const label = document.createElement("span");
            label.textContent = `${wp.name} (${wp.x}, ${wp.z})`;
            label.style.cursor = "pointer";
            label.title = "Click to edit";
            label.addEventListener("click", () => {
                this.beginWpDraft(wp.id);
                this.wpInputName.value = wp.name;
                this.wpInputX.value = String(wp.x);
                this.wpInputZ.value = String(wp.z);
                this.wpIconSelect.value = wp.icon || "star";
                this.wpColorInput.value = wp.color || "#ffaa00";
                this.wpDescInput.value = wp.description || "";
            });
            const delBtn = document.createElement("button");
            delBtn.type = "button";
            delBtn.className = "mc-mini-del";
            delBtn.textContent = "✕";
            delBtn.addEventListener("click", () => {
                if (window.confirm(`Delete the waypoint "${wp.name}" for everyone?`)) {
                    void this.deleteWaypoint(wp.id);
                }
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
