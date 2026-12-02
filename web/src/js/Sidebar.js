import { Fieldset } from "./util/Fieldset.js";
import { S } from "./Squaremap.js";
import { fetchJSON } from "./util/fetch.ts";

const COMPACT_STORAGE_KEY = "squaremap_compact_nameplates";

function formatMcTime(ticks) {
    const totalMinutes = Math.floor(((ticks + 6000) % 24000) * (1440 / 24000));
    const hours = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
    const minutes = String(totalMinutes % 60).padStart(2, "0");
    const isDay = ticks < 12542 || ticks > 23460;
    return `${isDay ? "Day" : "Night"} ${hours}:${minutes}`;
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
    stats;
    /** @type {Fieldset} */
    settings;
    /** @type {number | null} */
    statsTimer;

    /**
     * @param {Settings_UI_Sidebar} json
     * @param {boolean} show
     */
    constructor(json, show) {
        this.sidebar = S.createElement("div", "sidebar", this);
        this.showSidebar = show;
        this.isOpen = json.pinned === "pinned";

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

        // Header
        const header = document.createElement("div");
        header.className = "mc-sidebar-header";
        header.textContent = "SQUAREMAP";
        this.sidebar.appendChild(header);

        // Tabs
        const tabsBar = document.createElement("div");
        tabsBar.className = "mc-tabs";

        const mapPanel = document.createElement("div");
        mapPanel.className = "mc-tab-panel active";

        const statsPanel = document.createElement("div");
        statsPanel.className = "mc-tab-panel";

        const settingsPanel = document.createElement("div");
        settingsPanel.className = "mc-tab-panel";

        const tabDefs = [
            { label: "Map", panel: mapPanel },
            { label: "Stats", panel: statsPanel },
            { label: "Settings", panel: settingsPanel },
        ];

        const tabButtons = tabDefs.map((def, idx) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = idx === 0 ? "mc-tab active" : "mc-tab";
            btn.textContent = def.label;
            btn.addEventListener("click", () => {
                tabButtons.forEach((b) => b.classList.remove("active"));
                tabDefs.forEach((d) => d.panel.classList.remove("active"));
                btn.classList.add("active");
                def.panel.classList.add("active");
            });
            tabsBar.appendChild(btn);
            return btn;
        });

        this.sidebar.appendChild(tabsBar);

        // Map tab: Worlds + Players
        this.worlds = new Fieldset("worlds", json.world_list_label);
        mapPanel.appendChild(this.worlds.element);

        this.players = new Fieldset("players", json.player_list_label.replace(/{cur}/g, 0).replace(/{max}/g, 0));
        mapPanel.appendChild(this.players.element);

        // Stats tab
        this.stats = new Fieldset("server-stats", "Server Stats");
        const statsDiv = document.createElement("div");
        statsDiv.id = "server-stats-content";
        statsDiv.textContent = "Loading...";
        this.stats.element.appendChild(statsDiv);
        statsPanel.appendChild(this.stats.element);

        // Settings tab
        this.settings = new Fieldset("settings", "Display");
        const settingsDiv = document.createElement("div");
        settingsDiv.id = "settings-content";
        const label = document.createElement("label");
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
        label.appendChild(checkbox);
        label.appendChild(document.createTextNode("Compact mode (name only)"));
        settingsDiv.appendChild(label);
        this.settings.element.appendChild(settingsDiv);
        settingsPanel.appendChild(this.settings.element);

        this.sidebar.appendChild(mapPanel);
        this.sidebar.appendChild(statsPanel);
        this.sidebar.appendChild(settingsPanel);

        this.show(this.isOpen);

        this.statsTimer = window.setInterval(() => this.refreshStats(statsDiv), 2000);
        this.refreshStats(statsDiv);
    }
    /**
     * @param {HTMLDivElement} container
     */
    refreshStats(container) {
        void fetchJSON("tiles/stats.json").then((json) => {
            if (!json) {
                return;
            }
            const tpsColor = json.tps >= 19 ? "#55ff55" : json.tps >= 15 ? "#ffaa00" : "#ff5555";
            const curWorldName = S.worldList?.curWorld?.name;
            const worldStats = curWorldName && json.worlds ? json.worlds[curWorldName] : null;
            const weatherLabels = { clear: "Clear", rain: "Rain", thunder: "Thunder" };

            let html = `
                <div class="mc-stat-row"><span class="mc-stat-label">TPS</span><strong style="color:${tpsColor}">${json.tps}</strong></div>
                <div class="mc-stat-row"><span class="mc-stat-label">MSPT</span><span>${json.mspt} ms</span></div>
            `;
            if (worldStats) {
                html += `
                    <div class="mc-stat-row"><span class="mc-stat-label">Time</span><span>${formatMcTime(worldStats.time)}</span></div>
                    <div class="mc-stat-row"><span class="mc-stat-label">Weather</span><span>${weatherLabels[worldStats.weather] || worldStats.weather}</span></div>
                    <div class="mc-stat-row"><span class="mc-stat-label">World Chunks</span><span>${worldStats.loaded_chunks}</span></div>
                `;
            }
            html += `<div class="mc-stat-row"><span class="mc-stat-label">Total Chunks</span><span>${json.total_loaded_chunks}</span></div>`;
            container.innerHTML = html;
        });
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
