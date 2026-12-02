import { Fieldset } from "./util/Fieldset.js";
import { S } from "./Squaremap.js";
import { fetchJSON } from "./util/fetch.ts";
import { MapTools } from "./MapTools.js";

const COMPACT_STORAGE_KEY = "squaremap_compact_nameplates";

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
    /** @type {boolean} */
    showSidebar;
    /** @type {boolean} */
    isOpen;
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

        this.toggleButton = document.createElement("button");
        this.toggleButton.id = "sidebar-toggle";
        this.toggleButton.type = "button";
        this.toggleButton.title = "Toggle menu";
        this.toggleButton.addEventListener("click", (e) => {
            e.stopPropagation();
            this.show(!this.isOpen);
        });

        if (!show) {
            this.sidebar.style.display = "none";
            this.toggleButton.style.display = "none";
        }

        this.sidebar.addEventListener("click", (e) => {
            e.stopPropagation();
        });

        document.body.appendChild(this.toggleButton);
        document.body.appendChild(this.sidebar);

        // Header with settings gear button
        const header = document.createElement("div");
        header.className = "mc-sidebar-header";
        const titleSpan = document.createElement("span");
        titleSpan.textContent = "SQUAREMAP";
        const gearBtn = document.createElement("button");
        gearBtn.type = "button";
        gearBtn.className = "mc-icon-btn";
        gearBtn.title = "Settings";
        gearBtn.textContent = "⚙";
        header.appendChild(titleSpan);
        header.appendChild(gearBtn);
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

        const tabDefs = [
            { label: "Map", panel: mapPanel },
            { label: "Tools", panel: toolsPanel },
            { label: "Stats", panel: statsPanel },
        ];

        const allPanels = [mapPanel, toolsPanel, statsPanel, settingsPanel];

        const tabButtons = tabDefs.map((def, idx) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = idx === 0 ? "mc-tab active" : "mc-tab";
            btn.textContent = def.label;
            btn.addEventListener("click", () => {
                tabButtons.forEach((b) => b.classList.remove("active"));
                allPanels.forEach((p) => p.classList.remove("active"));
                gearBtn.classList.remove("active");
                btn.classList.add("active");
                def.panel.classList.add("active");
            });
            tabsBar.appendChild(btn);
            return btn;
        });

        gearBtn.addEventListener("click", () => {
            const isSettingsOpen = settingsPanel.classList.contains("active");
            tabButtons.forEach((b) => b.classList.remove("active"));
            allPanels.forEach((p) => p.classList.remove("active"));
            if (isSettingsOpen) {
                gearBtn.classList.remove("active");
                tabButtons[0].classList.add("active");
                mapPanel.classList.add("active");
            } else {
                gearBtn.classList.add("active");
                settingsPanel.classList.add("active");
            }
        });

        this.sidebar.appendChild(tabsBar);

        // Map tab
        this.worlds = new Fieldset("worlds", json.world_list_label);
        mapPanel.appendChild(this.worlds.element);

        this.players = new Fieldset("players", json.player_list_label.replace(/{cur}/g, 0).replace(/{max}/g, 0));
        mapPanel.appendChild(this.players.element);

        // Tools tab
        this.tools = new MapTools(toolsPanel);

        // Stats tab (Server + Player combined cleanly)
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

        // Settings panel (opened via ⚙ button)
        this.settings = new Fieldset("settings", "Settings");
        const settingsDiv = document.createElement("div");
        settingsDiv.id = "settings-content";

        const compactLabel = document.createElement("label");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        const savedCompact = localStorage.getItem(COMPACT_STORAGE_KEY) === "true";
        checkbox.checked = savedCompact;
        document.body.classList.toggle("compact-nameplates", savedCompact);
        checkbox.addEventListener("change", (e) => {
            const enabled = e.target.checked;
            document.body.classList.toggle("compact-nameplates", enabled);
            localStorage.setItem(COMPACT_STORAGE_KEY, String(enabled));
        });
        compactLabel.appendChild(checkbox);
        compactLabel.appendChild(document.createTextNode("Compact mode (name only)"));
        settingsDiv.appendChild(compactLabel);

        const intervalRow = document.createElement("div");
        intervalRow.className = "mc-setting-row";
        const intervalLabel = document.createElement("span");
        intervalLabel.textContent = "Player update rate";
        const select = document.createElement("select");
        select.className = "mc-select";
        const options = [
            { value: 250, label: "250ms (Ultra)" },
            { value: 500, label: "500ms (Fast)" },
            { value: 1000, label: "1000ms (Normal)" },
            { value: 2000, label: "2000ms (Slow)" },
        ];
        options.forEach((opt) => {
            const o = document.createElement("option");
            o.value = String(opt.value);
            o.textContent = opt.label;
            if (S.updateInterval === opt.value) {
                o.selected = true;
            }
            select.appendChild(o);
        });
        select.addEventListener("change", (e) => {
            S.setUpdateInterval(Number(e.target.value));
        });
        intervalRow.appendChild(intervalLabel);
        intervalRow.appendChild(select);
        settingsDiv.appendChild(intervalRow);

        this.settings.element.appendChild(settingsDiv);
        settingsPanel.appendChild(this.settings.element);

        this.sidebar.appendChild(mapPanel);
        this.sidebar.appendChild(toolsPanel);
        this.sidebar.appendChild(statsPanel);
        this.sidebar.appendChild(settingsPanel);

        this.show(this.isOpen);

        this.lastStatsJson = null;
        this.statsTimer = window.setInterval(() => this.refreshStats(statsDiv, playerSelect, playerStatsDiv), 5000);
        this.refreshStats(statsDiv, playerSelect, playerStatsDiv);
    }
    refreshStats(container, playerSelect, playerStatsDiv) {
        void fetchJSON("tiles/stats.json").then((json) => {
            if (!json) {
                return;
            }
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
            if (uuid === this.selectedPlayerUuid) {
                opt.selected = true;
            }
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
        container.innerHTML = `
            <div class="mc-stat-row"><span class="mc-stat-label">Play Time</span><span>${formatPlayTime(p.play_time_ticks)}</span></div>
            <div class="mc-stat-row"><span class="mc-stat-label">Kills / Deaths</span><span>${p.mob_kills} / ${p.deaths}</span></div>
            <div class="mc-stat-row"><span class="mc-stat-label">Walk / Sprint</span><span>${formatDistanceCm(p.walk_cm)} / ${formatDistanceCm(p.sprint_cm)}</span></div>
            <div class="mc-stat-row"><span class="mc-stat-label">Elytra</span><span>${formatDistanceCm(p.aviate_cm)}</span></div>
            <div class="mc-stat-row"><span class="mc-stat-label">Jumps</span><span>${p.jumps}</span></div>
        `;
    }
    show(show) {
        this.isOpen = show;
        this.sidebar.className = show ? "show" : "";
        this.toggleButton.textContent = show ? "✕" : "☰";
    }
    remove() {
        if (this.statsTimer != null) {
            clearInterval(this.statsTimer);
            this.statsTimer = null;
        }
        this.toggleButton.remove();
        this.sidebar.remove();
    }
}

export { Sidebar };
