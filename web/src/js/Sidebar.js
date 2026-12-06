import { Fieldset } from "./util/Fieldset.js";
import { S } from "./Squaremap.js";
import { fetchJSON } from "./util/fetch.ts";
import { MapTools } from "./MapTools.js";
import { MapFeatures } from "./MapFeatures.js";

const COMPACT_STORAGE_KEY = "squaremap_compact_nameplates";
const AUTO_COMPACT_KEY = "squaremap_auto_compact_overlap";
const TRAILS_STORAGE_KEY = "squaremap_player_trails";

function formatMcTime(ticks) {
    const totalMinutes = Math.floor(((ticks + 6000) % 24000) * (1440 / 24000));
    const hours = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
    const minutes = String(totalMinutes % 60).padStart(2, "0");
    const isDay = ticks < 12542 || ticks > 23460;
    return `${isDay ? "Day" : "Night"} ${hours}:${minutes}`;
}

function formatPlayTime(ticks) {
    const totalSeconds = Math.floor((ticks || 0) / 20);
    const hours = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    if (hours > 0) {
        return `${hours}h ${mins}m`;
    }
    return `${mins}m`;
}

function formatDistanceCm(cm) {
    const meters = (cm || 0) / 100;
    if (meters >= 1000) {
        return `${(meters / 1000).toFixed(2)} km`;
    }
    return `${Math.round(meters)} m`;
}

class Sidebar {
    /** @type {HTMLDivElement} */
    sidebar;
    /** @type {HTMLButtonElement} */
    toggleButton;
    /** @type {HTMLButtonElement} */
    gearBtn;
    /** @type {HTMLDivElement} */
    scaleBar;
    /** @type {HTMLDivElement} */
    scaleLine;
    /** @type {HTMLSpanElement} */
    scaleLabel;
    /** @type {boolean} */
    showSidebar;
    /** @type {boolean} */
    isOpen;
    /** @type {boolean} */
    autoCompactOverlap;
    /** @type {boolean} */
    trailsEnabled;
    /** @type {Fieldset} */
    worlds;
    /** @type {Fieldset} */
    players;
    /** @type {Fieldset} */
    playerStats;
    /** @type {Fieldset} */
    stats;
    /** @type {Fieldset} */
    settings;
    /** @type {MapTools} */
    tools;
    /** @type {MapFeatures} */
    features;
    /** @type {number | null} */
    statsTimer;
    /** @type {string | null} */
    selectedPlayerUuid;

    /**
     * @param {Settings_UI_Sidebar} json
     * @param {boolean} show
     */
    constructor(json, show) {
        this.sidebar = S.createElement("div", "sidebar", this);
        this.showSidebar = show;
        this.isOpen = json.pinned === "pinned";
        this.selectedPlayerUuid = null;
        this.autoCompactOverlap = localStorage.getItem(AUTO_COMPACT_KEY) !== "false";
        this.trailsEnabled = localStorage.getItem(TRAILS_STORAGE_KEY) === "true";

        // Top-right menu button (always opens on Map tab, never stuck on Settings)
        this.toggleButton = document.createElement("button");
        this.toggleButton.id = "sidebar-toggle";
        this.toggleButton.type = "button";
        this.toggleButton.title = "Toggle menu (M)";
        this.toggleButton.setAttribute("aria-label", "Toggle menu");
        this.toggleButton.addEventListener("click", (e) => {
            e.stopPropagation();
            if (this.isOpen) {
                this.show(false);
            } else {
                this.openTab("Map");
            }
        });

        // Single prominent top-right Settings button (toggles Settings directly)
        this.gearBtn = document.createElement("button");
        this.gearBtn.id = "mc-settings-fab";
        this.gearBtn.type = "button";
        this.gearBtn.title = "Settings & Admin";
        this.gearBtn.setAttribute("aria-label", "Settings and admin");
        this.gearBtn.textContent = "⚙";
        this.gearBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            if (this.isOpen && this.settingsPanel.classList.contains("active")) {
                this.show(false);
            } else {
                this.openSettings();
            }
        });

        if (!show) {
            this.sidebar.style.display = "none";
            this.toggleButton.style.display = "none";
            this.gearBtn.style.display = "none";
        }

        this.sidebar.addEventListener("click", (e) => {
            e.stopPropagation();
        });

        document.body.appendChild(this.gearBtn);
        document.body.appendChild(this.toggleButton);
        document.body.appendChild(this.sidebar);

        // Mini scale bar (bottom-right)
        this.scaleBar = document.createElement("div");
        this.scaleBar.id = "mc-scale-bar";
        this.scaleLabel = document.createElement("span");
        this.scaleLabel.className = "mc-scale-label";
        this.scaleLine = document.createElement("div");
        this.scaleLine.className = "mc-scale-line";
        this.scaleBar.appendChild(this.scaleLabel);
        this.scaleBar.appendChild(this.scaleLine);
        document.body.appendChild(this.scaleBar);

        S.map.on("zoom zoomend", () => this.updateScaleBar());

        // Clean header with Fullscreen button only (Settings & Close are top-right)
        const header = document.createElement("div");
        header.className = "mc-sidebar-header";
        const titleSpan = document.createElement("span");
        titleSpan.textContent = "SQUAREMAP+";
        const headerBtns = document.createElement("div");
        headerBtns.className = "mc-header-btns";

        const fsBtn = document.createElement("button");
        fsBtn.type = "button";
        fsBtn.className = "mc-icon-btn";
        fsBtn.title = "Fullscreen (F)";
        fsBtn.setAttribute("aria-label", "Toggle fullscreen");
        fsBtn.textContent = "⛶";
        fsBtn.addEventListener("click", () => this.toggleFullscreen());

        headerBtns.appendChild(fsBtn);
        header.appendChild(titleSpan);
        header.appendChild(headerBtns);
        this.sidebar.appendChild(header);

        // 3 clean tabs: Map, Tools, Stats
        const tabsBar = document.createElement("div");
        tabsBar.className = "mc-tabs";

        const mapPanel = document.createElement("div");
        mapPanel.className = "mc-tab-panel active";

        const toolsPanel = document.createElement("div");
        toolsPanel.className = "mc-tab-panel";

        const statsPanel = document.createElement("div");
        statsPanel.className = "mc-tab-panel";

        const settingsPanel = document.createElement("div");
        settingsPanel.className = "mc-tab-panel";

        this.tabDefs = [
            { label: "Map", panel: mapPanel },
            { label: "Tools", panel: toolsPanel },
            { label: "Stats", panel: statsPanel },
        ];
        this.allPanels = [mapPanel, toolsPanel, statsPanel, settingsPanel];
        this.settingsPanel = settingsPanel;

        this.tabButtons = this.tabDefs.map((def, idx) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = idx === 0 ? "mc-tab active" : "mc-tab";
            btn.textContent = def.label;
            btn.addEventListener("click", () => this.openTab(def.label));
            tabsBar.appendChild(btn);
            return btn;
        });

        this.sidebar.appendChild(tabsBar);

        // Map tab
        this.worlds = new Fieldset("worlds", json.world_list_label);
        mapPanel.appendChild(this.worlds.element);

        this.players = new Fieldset("players", json.player_list_label.replace(/{cur}/g, 0).replace(/{max}/g, 0));
        mapPanel.appendChild(this.players.element);

        // Tools tab
        this.tools = new MapTools(toolsPanel);

        // Stats tab
        this.stats = new Fieldset("server-stats", "Server");
        const statsDiv = document.createElement("div");
        statsDiv.id = "server-stats-content";
        statsDiv.textContent = "Loading...";
        this.stats.element.appendChild(statsDiv);
        statsPanel.appendChild(this.stats.element);

        this.playerStats = new Fieldset("player-stats-box", "Player Stats");
        const playerSelect = document.createElement("select");
        playerSelect.className = "mc-select";
        playerSelect.style.marginBottom = "6px";
        playerSelect.style.width = "100%";
        playerSelect.addEventListener("change", (e) => {
            this.selectedPlayerUuid = e.target.value;
            this.renderPlayerStats(playerStatsDiv, this.lastStatsJson);
        });
        const playerStatsDiv = document.createElement("div");
        playerStatsDiv.id = "player-stats-content";
        playerStatsDiv.textContent = "No players online";
        this.playerStats.element.appendChild(playerSelect);
        this.playerStats.element.appendChild(playerStatsDiv);
        statsPanel.appendChild(this.playerStats.element);

        // Features (Chat, Context Menu, Grid, Shared Waypoints + Admin Editor)
        this.features = new MapFeatures(this);

        // Settings panel
        this.settings = new Fieldset("settings", "Settings & Layers");
        const settingsDiv = document.createElement("div");
        settingsDiv.id = "settings-content";

        const makeToggle = (labelText, checked, onChange) => {
            const label = document.createElement("label");
            const box = document.createElement("input");
            box.type = "checkbox";
            box.checked = checked;
            box.addEventListener("change", (e) => onChange(e.target.checked));
            label.appendChild(box);
            label.appendChild(document.createTextNode(labelText));
            settingsDiv.appendChild(label);
        };

        makeToggle("Auto-compact overlapping", this.autoCompactOverlap, (v) => {
            this.autoCompactOverlap = v;
            localStorage.setItem(AUTO_COMPACT_KEY, String(v));
            S.playerList?.updateOverlapCompact();
        });

        const savedCompact = localStorage.getItem(COMPACT_STORAGE_KEY) === "true";
        document.body.classList.toggle("compact-nameplates", savedCompact);
        makeToggle("Always compact (name only)", savedCompact, (v) => {
            document.body.classList.toggle("compact-nameplates", v);
            localStorage.setItem(COMPACT_STORAGE_KEY, String(v));
        });

        makeToggle("Player movement trails", this.trailsEnabled, (v) => {
            this.trailsEnabled = v;
            localStorage.setItem(TRAILS_STORAGE_KEY, String(v));
            if (!v) {
                S.playerList?.clearAllTrails();
            }
        });

        makeToggle("Chunk / Region grid", this.features.grid.enabled, (v) => {
            this.features.grid.setEnabled(v);
        });

        makeToggle("Show shared waypoints", this.features.shared.visible, (v) => {
            this.features.shared.setVisible(v);
        });

        const intervalRow = document.createElement("div");
        intervalRow.className = "mc-setting-row";
        const intervalLabel = document.createElement("span");
        intervalLabel.textContent = "Player update rate";
        const select = document.createElement("select");
        select.className = "mc-select";
        [
            { value: 250, label: "250ms (Ultra)" },
            { value: 500, label: "500ms (Fast)" },
            { value: 1000, label: "1000ms (Normal)" },
            { value: 2000, label: "2000ms (Slow)" },
        ].forEach((opt) => {
            const o = document.createElement("option");
            o.value = String(opt.value);
            o.textContent = opt.label;
            if (S.updateInterval === opt.value) o.selected = true;
            select.appendChild(o);
        });
        select.addEventListener("change", (e) => S.setUpdateInterval(Number(e.target.value)));
        intervalRow.appendChild(intervalLabel);
        intervalRow.appendChild(select);
        settingsDiv.appendChild(intervalRow);

        const shortcutsHint = document.createElement("div");
        shortcutsHint.className = "mc-shortcuts-hint";
        shortcutsHint.textContent = "Keys: M menu · R ruler · F fullscreen · 1-3 worlds · Esc cancel";
        settingsDiv.appendChild(shortcutsHint);

        this.settings.element.appendChild(settingsDiv);
        settingsPanel.appendChild(this.settings.element);

        // Admin Waypoint Editor inside Settings panel
        this.features.admin.build(settingsPanel);

        this.sidebar.appendChild(mapPanel);
        this.sidebar.appendChild(toolsPanel);
        this.sidebar.appendChild(statsPanel);
        this.sidebar.appendChild(settingsPanel);

        this.show(this.isOpen);

        this.lastStatsJson = null;
        this.statsTimer = window.setInterval(() => this.refreshStats(statsDiv, playerSelect, playerStatsDiv), 5000);
        this.refreshStats(statsDiv, playerSelect, playerStatsDiv);

        this.keyHandler = (e) => {
            // Browser shortcuts (Ctrl+F, Ctrl+R, Cmd+M...) must not trigger map shortcuts.
            if (e.ctrlKey || e.metaKey || e.altKey) {
                return;
            }
            const tag = e.target?.tagName;
            if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") {
                return;
            }
            if (e.key === "m" || e.key === "M") {
                if (this.isOpen) {
                    this.show(false);
                } else {
                    this.openTab("Map");
                }
            } else if (e.key === "f" || e.key === "F") {
                this.toggleFullscreen();
            } else if (e.key === "r" || e.key === "R") {
                if (this.tools.measuring) {
                    this.tools.setMeasuring(false);
                } else {
                    this.tools.startNewMeasurement();
                }
            } else if (e.key === "Escape") {
                S.playerList?.followPlayerMarker(null);
                if (this.tools.measuring) this.tools.setMeasuring(false);
                if (this.tools.pickingPortal) this.tools.setPickingPortal(false);
                if (this.features.admin.pickingWaypoint) this.features.admin.setPickingWaypoint(false);
                this.features.contextMenu.hide();
            } else if (e.key === "1" || e.key === "2" || e.key === "3") {
                const idx = Number(e.key) - 1;
                const worlds = S.worldList ? Array.from(S.worldList.worlds.values()) : [];
                if (worlds[idx]) {
                    S.playerList.clearPlayerMarkers();
                    S.worldList.loadWorld(worlds[idx].name, (w) => {
                        S.centerOn(w.spawn.x, w.spawn.z, w.zoom.def);
                    });
                }
            }
        };
        window.addEventListener("keydown", this.keyHandler);
    }
    openTab(label) {
        this.show(true);
        this.tabButtons.forEach((b) => b.classList.remove("active"));
        this.allPanels.forEach((p) => p.classList.remove("active"));
        this.gearBtn.classList.remove("active");
        const idx = this.tabDefs.findIndex((d) => d.label === label);
        if (idx >= 0) {
            this.tabButtons[idx].classList.add("active");
            this.tabDefs[idx].panel.classList.add("active");
        }
    }
    openSettings() {
        this.show(true);
        this.tabButtons.forEach((b) => b.classList.remove("active"));
        this.allPanels.forEach((p) => p.classList.remove("active"));
        this.gearBtn.classList.add("active");
        this.settingsPanel.classList.add("active");
    }
    toggleFullscreen() {
        if (!document.fullscreenElement) {
            void document.documentElement.requestFullscreen?.();
        } else {
            void document.exitFullscreen?.();
        }
    }
    updateScaleBar() {
        if (!S.scale) return;
        const p1 = S.map.containerPointToLatLng([0, 0]);
        const p2 = S.map.containerPointToLatLng([100, 0]);
        const blocksPer100Px = Math.abs(S.toPoint(p2).x - S.toPoint(p1).x);
        if (!blocksPer100Px || !Number.isFinite(blocksPer100Px)) return;
        const steps = [1, 2, 5, 10, 20, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000];
        let bestBlocks = steps[steps.length - 1];
        let bestWidth = 80;
        for (const blocks of steps) {
            const px = (blocks / blocksPer100Px) * 100;
            if (px >= 50 && px <= 125) {
                bestBlocks = blocks;
                bestWidth = Math.round(px);
                break;
            }
        }
        this.scaleLine.style.width = `${bestWidth}px`;
        this.scaleLabel.textContent = `${bestBlocks} blocks`;
        this.features?.shared.render();
        this.features?.grid.redraw();
    }
    refreshStats(container, playerSelect, playerStatsDiv) {
        void fetchJSON("tiles/stats.json").then((json) => {
            if (!json) return;
            this.lastStatsJson = json;
            const tpsColor = json.tps >= 19 ? "#55ff55" : json.tps >= 15 ? "#ffaa00" : "#ff5555";
            const curWorldName = S.worldList?.curWorld?.name;
            const worldStats = curWorldName && json.worlds ? json.worlds[curWorldName] : null;
            const weatherLabels = { clear: "Clear", rain: "Rain", thunder: "Thunder" };

            let html = `
                <div class="mc-stat-row"><span class="mc-stat-label">TPS / MSPT</span><span><strong style="color:${tpsColor}">${json.tps}</strong> · ${json.mspt}ms</span></div>
            `;
            if (worldStats) {
                html += `
                    <div class="mc-stat-row"><span class="mc-stat-label">Time / Weather</span><span>${formatMcTime(worldStats.time)} · ${weatherLabels[worldStats.weather] || worldStats.weather}</span></div>
                `;
            }
            html += `<div class="mc-stat-row"><span class="mc-stat-label">Loaded Chunks</span><span>${json.total_loaded_chunks}</span></div>`;
            container.innerHTML = html;

            this.syncPlayerSelect(playerSelect, json);
            this.renderPlayerStats(playerStatsDiv, json);
        });
    }
    syncPlayerSelect(selectEl, json) {
        const players = json && json.players ? json.players : {};
        const uuids = Object.keys(players);
        if (uuids.length === 0) {
            selectEl.style.display = "none";
            this.selectedPlayerUuid = null;
            return;
        }
        selectEl.style.display = "block";
        if (!this.selectedPlayerUuid || !players[this.selectedPlayerUuid]) {
            this.selectedPlayerUuid = uuids[0];
        }
        selectEl.innerHTML = "";
        uuids.forEach((uuid) => {
            const opt = document.createElement("option");
            opt.value = uuid;
            opt.textContent = players[uuid].name;
            if (uuid === this.selectedPlayerUuid) opt.selected = true;
            selectEl.appendChild(opt);
        });
    }
    renderPlayerStats(container, json) {
        const players = json && json.players ? json.players : {};
        const p = this.selectedPlayerUuid ? players[this.selectedPlayerUuid] : null;
        if (!p) {
            container.innerHTML = '<div class="mc-stat-row"><span class="mc-stat-label">No players online</span></div>';
            return;
        }
        const onFootCm = (p.walk_cm || 0) + (p.sprint_cm || 0);
        container.innerHTML = `
            <div class="mc-stat-row"><span class="mc-stat-label">Play Time</span><span>${formatPlayTime(p.play_time_ticks)}</span></div>
            <div class="mc-stat-row"><span class="mc-stat-label">Kills / Deaths</span><span>${p.mob_kills} / ${p.deaths}</span></div>
            <div class="mc-stat-row"><span class="mc-stat-label">On Foot</span><span>${formatDistanceCm(onFootCm)}</span></div>
            <div class="mc-stat-row"><span class="mc-stat-label">Elytra</span><span>${formatDistanceCm(p.aviate_cm)}</span></div>
            <div class="mc-stat-row"><span class="mc-stat-label">Jumps</span><span>${p.jumps}</span></div>
        `;
    }
    show(show) {
        this.isOpen = show;
        this.sidebar.className = show ? "show" : "";
        this.toggleButton.textContent = show ? "✕" : "☰";
        if (!show) {
            this.gearBtn.classList.remove("active");
        }
        // A followed player is kept in the middle of the part of the map the menu does not cover.
        S.playerList?.recenterFollowed();
    }
    remove() {
        if (this.statsTimer != null) {
            clearInterval(this.statsTimer);
            this.statsTimer = null;
        }
        if (this.keyHandler) {
            window.removeEventListener("keydown", this.keyHandler);
        }
        this.features?.remove();
        this.scaleBar.remove();
        this.gearBtn.remove();
        this.toggleButton.remove();
        this.sidebar.remove();
    }
}

export { Sidebar };
