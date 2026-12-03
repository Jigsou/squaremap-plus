import { S } from "../Squaremap.js";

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

export class AdminUIEnhancer {
    constructor() {
        this.wpPreviewEl = null;
        this.initWaypointIconPreview();
        this.initAdminLayoutOrganization();
        this.initWaypointListIcons();
        this.initSettingsFab();
    }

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
            features.adminList.addEventListener("click", () => queueMicrotask(sync));
        }
        if (features.wpSaveBtn) {
            features.wpSaveBtn.addEventListener("click", () => setTimeout(sync, 250));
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

    initAdminLayoutOrganization() {
        let obs = null;
        const organize = () => {
            const editor = document.querySelector(".mc-admin-editor");
            const upgrades = document.getElementById("mc-admin-upgrades");
            const allowPingsCb = document.getElementById("mc-admin-allow-pings");
            if (!editor || !upgrades || !allowPingsCb) {
                return;
            }

            const fs = editor.closest("fieldset");
            const body = fs?.querySelector(":scope > .mc-tool-body");
            const collapseBtn = fs?.querySelector(".mc-admin-collapse-btn");
            if (fs && body && collapseBtn && collapseBtn.dataset.boxFix !== "true") {
                collapseBtn.dataset.boxFix = "true";
                const syncCollapsedClass = () => {
                    fs.classList.toggle("mc-admin-collapsed", body.style.display === "none");
                };
                collapseBtn.addEventListener("click", () => queueMicrotask(syncCollapsedClass));
                syncCollapsedClass();
            }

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
            Array.from(list.children).forEach((row, idx) => {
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

    // Quick-access Settings button shown ONLY when the sidebar is closed (no duplicate icon)
    initSettingsFab() {
        if (document.getElementById("mc-settings-fab")) {
            return;
        }
        const fab = document.createElement("button");
        fab.id = "mc-settings-fab";
        fab.type = "button";
        fab.title = "Settings & Layers";
        fab.textContent = "⚙";
        fab.addEventListener("click", (e) => {
            e.stopPropagation();
            S.sidebar?.openSettings?.();
        });
        document.body.appendChild(fab);

        const sidebar = document.getElementById("sidebar");
        if (sidebar) {
            const syncFab = () => {
                fab.style.display = sidebar.classList.contains("show") ? "none" : "flex";
            };
            const obs = new MutationObserver(syncFab);
            obs.observe(sidebar, { attributes: true, attributeFilter: ["class"] });
            syncFab();
        }
    }
}
