import { S } from "./Squaremap.js";

const PING_COOLDOWN_MS = 3000;

const WAYPOINT_ICON_SVGS = {
    star: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 1.5l1.9 4.1 4.6.5-3.4 3.1.9 4.5L8 11.4 4 13.7l.9-4.5-3.4-3.1 4.6-.5z"/></svg>',
    base: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 2L1.5 7.5H3.5V14H6.5V10H9.5V14H12.5V7.5H14.5L8 2z"/></svg>',
    portal: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M3 1.5h10v13H3v-13zm2.5 2.5v8h5V4h-5z"/></svg>',
    farm: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M7 2h2v3H7V2zM3.5 5.5H7v2.5H3.5V5.5zm5.5 0h3.5v2.5H9V5.5zM7 8.5h2V14H7V8.5z"/></svg>',
    fortress: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M2 2h2.5v2.5H6.8V2h2.4v2.5h2.3V2H14v12H9.5v-3.5h-3V14H2V2z"/></svg>',
    sword: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M12.5 2H14v1.5L8.2 9.3l1.6 1.6-1.1 1.1-1.6-1.6-2 2L4 11.3l2-2-1.6-1.6 1.1-1.1 1.6 1.6L12.5 2z"/></svg>',
    chest: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M2 4h12v9H2V4zm1.5 1.5v2.5h3.2V7h2.6v1h3.2V5.5h-9zm0 4v2h9v-2H9.3v1H6.7v-1H3.5z"/></svg>',
    spawn: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 1.5L9.8 6.2 14.5 8 9.8 9.8 8 14.5 6.2 9.8 1.5 8 6.2 6.2 8 1.5zm0 4.8a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4z"/></svg>',
    diamond: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M5 2.5h6L14.5 6.5 8 14 1.5 6.5 5 2.5z"/></svg>',
    pin: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 1.5a4.5 4.5 0 0 0-4.5 4.5c0 3.2 4.5 8.5 4.5 8.5s4.5-5.3 4.5-8.5A4.5 4.5 0 0 0 8 1.5zm0 2.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"/></svg>',
};

class MapPolish {
    constructor() {
        this.pingTimer = null;
        this.wpPreviewEl = null;

        this.initWaypointIconPreview();
        this.initAdminLayoutOrganization();
        this.initWaypointListIcons();
        this.initLivePingCooldown();
        this.initContextMenuSafety();
    }

    // 1. Live icon preview next to waypoint icon selector
    initWaypointIconPreview() {
        const features = S.sidebar?.features;
        const select = features?.wpIconSelect;
        const colorInput = features?.wpColorInput;
        if (!select || !colorInput || !select.parentElement) {
            return;
        }
        if (select.parentElement.querySelector(".mc-wp-icon-preview")) {
            return;
        }

        const preview = document.createElement("span");
        preview.className = "mc-wp-icon-preview";
        preview.title = "Marker icon preview";
        this.wpPreviewEl = preview;

        select.parentElement.insertBefore(preview, select);

        const sync = () => this.updateWaypointPreview(select.value, colorInput.value);
        select.addEventListener("change", sync);
        colorInput.addEventListener("input", sync);
        colorInput.addEventListener("change", sync);

        if (features.adminList) {
            features.adminList.addEventListener("click", () => {
                queueMicrotask(sync);
            });
        }
        if (features.wpSaveBtn) {
            features.wpSaveBtn.addEventListener("click", () => {
                setTimeout(sync, 250);
            });
        }

        sync();
    }

    updateWaypointPreview(iconId, color) {
        if (!this.wpPreviewEl) {
            return;
        }
        const safeColor = color || "#ffaa00";
        this.wpPreviewEl.innerHTML = WAYPOINT_ICON_SVGS[iconId] || WAYPOINT_ICON_SVGS.star;
        this.wpPreviewEl.style.color = safeColor;
        this.wpPreviewEl.style.borderColor = safeColor;
    }

    // 2. Group Admin options cleanly at the top (General toggles -> WAYPOINTS -> ZONES)
    initAdminLayoutOrganization() {
        let obs = null;
        const organize = () => {
            const editor = document.querySelector(".mc-admin-editor");
            const upgrades = document.getElementById("mc-admin-upgrades");
            const allowPingsCb = document.getElementById("mc-admin-allow-pings");
            if (!editor || !upgrades || !allowPingsCb) {
                return;
            }

            // Group Hide sneaking + Allow Map Pings together in the topbar
            const topbar = editor.querySelector(".mc-admin-topbar");
            const allowPingsLabel = allowPingsCb.closest("label");
            if (topbar && allowPingsLabel && !topbar.contains(allowPingsLabel)) {
                let togglesWrap = topbar.querySelector(".mc-admin-toggles");
                if (!togglesWrap) {
                    togglesWrap = document.createElement("div");
                    togglesWrap.className = "mc-admin-toggles";
                    const firstLabel = topbar.querySelector("label");
                    if (firstLabel) {
                        topbar.insertBefore(togglesWrap, firstLabel);
                        togglesWrap.appendChild(firstLabel);
                    } else {
                        topbar.insertBefore(togglesWrap, topbar.firstChild);
                    }
                }
                togglesWrap.appendChild(allowPingsLabel);
            }

            // Add a clear WAYPOINTS section header above the waypoint form
            const wpName = S.sidebar?.features?.wpInputName;
            if (wpName && !editor.querySelector(".mc-admin-wp-head")) {
                const subhead = document.createElement("div");
                subhead.className = "mc-admin-subhead mc-admin-wp-head";
                subhead.textContent = "Waypoints";
                editor.insertBefore(subhead, wpName);
            }

            if (obs) {
                obs.disconnect();
                obs = null;
            }
        };

        obs = new MutationObserver(organize);
        obs.observe(document.body, { childList: true, subtree: true });
        organize();
    }

    // 3. Show each existing waypoint's icon next to its entry in the Admin list
    initWaypointListIcons() {
        const features = S.sidebar?.features;
        const list = features?.adminList;
        if (!list) {
            return;
        }

        const decorate = () => {
            const curWorld = S.worldList?.curWorld?.name;
            const worldWaypoints = (features.waypoints || []).filter(
                (wp) => !curWorld || wp.world === curWorld,
            );
            const rows = Array.from(list.children);
            rows.forEach((row, idx) => {
                if (row.querySelector(".mc-wp-list-icon")) {
                    return;
                }
                const wp = worldWaypoints[idx];
                if (!wp) {
                    return;
                }
                const color = wp.color || "#ffaa00";
                const badge = document.createElement("span");
                badge.className = "mc-wp-list-icon";
                badge.style.color = color;
                badge.style.borderColor = color;
                badge.innerHTML = WAYPOINT_ICON_SVGS[wp.icon] || WAYPOINT_ICON_SVGS.star;
                row.insertBefore(badge, row.firstChild);
            });
        };

        const obs = new MutationObserver(() => decorate());
        obs.observe(list, { childList: true });
        decorate();
    }

    // 4. Live ping cooldown countdown while right-click menu is open
    initLivePingCooldown() {
        S.map.on("contextmenu", () => {
            queueMicrotask(() => this.startPingCooldownTicker());
        });
        document.addEventListener("click", () => {
            this.stopPingCooldownTicker();
        });
    }

    startPingCooldownTicker() {
        this.stopPingCooldownTicker();
        const update = () => {
            const menu = document.getElementById("mc-context-menu");
            if (!menu || menu.style.display === "none") {
                this.stopPingCooldownTicker();
                return;
            }
            const btn = menu.querySelector(".mc-ctx-ping");
            if (!btn) {
                return;
            }
            const lastPingAt = S.upgrades?.lastPingAt || 0;
            const remaining = PING_COOLDOWN_MS - (Date.now() - lastPingAt);
            if (remaining > 0) {
                btn.textContent = `● Ping here (${Math.ceil(remaining / 1000)}s)`;
                btn.disabled = true;
            } else {
                btn.textContent = "● Ping here";
                btn.disabled = false;
                this.stopPingCooldownTicker();
            }
        };

        update();
        this.pingTimer = window.setInterval(update, 200);
    }

    stopPingCooldownTicker() {
        if (this.pingTimer != null) {
            window.clearInterval(this.pingTimer);
            this.pingTimer = null;
        }
    }

    // 5. Close context menu cleanly on map pan/zoom or Escape
    initContextMenuSafety() {
        const closeMenu = () => {
            S.sidebar?.features?.hideContextMenu?.();
            this.stopPingCooldownTicker();
        };
        S.map.on("movestart zoomstart", closeMenu);
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape") {
                closeMenu();
            }
        });
    }
}

export { MapPolish };
