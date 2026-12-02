import { Pin } from "./util/Pin.js";
import { Fieldset } from "./util/Fieldset.js";
import { S } from "./Squaremap.js";
import { fetchJSON } from "./util/fetch.ts";

const COMPACT_STORAGE_KEY = "squaremap_compact_nameplates";

function injectCompactStyles() {
    if (document.getElementById("squaremap-compact-styles")) {
        return;
    }
    const style = document.createElement("style");
    style.id = "squaremap-compact-styles";
    style.textContent = `
        body.compact-nameplates .nameplate-container .head,
        body.compact-nameplates .nameplate-container .health,
        body.compact-nameplates .nameplate-container .armor,
        body.compact-nameplates .nameplate-container .player-stats {
            display: none !important;
        }
        #server-stats-content {
            font-size: 12px;
            line-height: 1.5;
            padding: 4px 2px;
        }
        #settings-content label {
            display: flex;
            align-items: center;
            gap: 6px;
            font-size: 12px;
            cursor: pointer;
            padding: 4px 2px;
        }
    `;
    document.head.appendChild(style);
}

function formatMcTime(ticks) {
    const totalMinutes = Math.floor(((ticks + 6000) % 24000) * (1440 / 24000));
    const hours = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
    const minutes = String(totalMinutes % 60).padStart(2, "0");
    const isDay = ticks < 12542 || ticks > 23460;
    return `${isDay ? "☀️" : "🌙"} ${hours}:${minutes}`;
}

class Sidebar {
    /** @type {HTMLDivElement} */
    sidebar;
    /** @type {boolean} */
    showSidebar;
    /** @type {Pin} */
    pin;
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
        injectCompactStyles();
        this.sidebar = S.createElement("div", "sidebar", this);
        this.showSidebar = show;
        if (!show) {
            this.sidebar.style.display = "none";
        }
        this.sidebar.addEventListener("click", (e) => {
            S.playerList.followPlayerMarker(null);
            e.stopPropagation();
        });
        document.body.appendChild(this.sidebar);

        this.pin = new Pin(json.pinned === "pinned");
        this.show(this.pin.pinned);
        if (json.pinned !== "hide") {
            this.sidebar.appendChild(this.pin.element);
        }

        this.worlds = new Fieldset("worlds", json.world_list_label);
        this.sidebar.appendChild(this.worlds.element);

        this.players = new Fieldset("players", json.player_list_label.replace(/{cur}/g, 0).replace(/{max}/g, 0));
        this.sidebar.appendChild(this.players.element);

        this.stats = new Fieldset("server-stats", "Server Stats");
        const statsDiv = document.createElement("div");
        statsDiv.id = "server-stats-content";
        statsDiv.textContent = "Loading...";
        this.stats.element.appendChild(statsDiv);
        this.sidebar.appendChild(this.stats.element);

        this.settings = new Fieldset("settings", "Settings");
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
        label.addEventListener("click", (e) => e.stopPropagation());
        label.appendChild(checkbox);
        label.appendChild(document.createTextNode("Mode compact (nom + pastille)"));
        settingsDiv.appendChild(label);
        this.settings.element.appendChild(settingsDiv);
        this.sidebar.appendChild(this.settings.element);

        this.statsTimer = window.setInterval(() => this.refreshStats(statsDiv), 2000);
        this.refreshStats(statsDiv);

        this.sidebar.onmouseleave = () => {
            if (!this.pin.pinned) {
                this.show(false);
            }
        };
        this.sidebar.onmouseenter = () => {
            if (!this.pin.pinned) {
                this.show(true);
            }
        };

        document.addEventListener("click", (e) => {
            if (!this.sidebar.contains(e.target) && !this.pin.pinned && this.sidebar.className === "show") {
                this.show(false);
            }
        });
    }
    /**
     * @param {HTMLDivElement} container
     */
    refreshStats(container) {
        void fetchJSON("tiles/stats.json").then((json) => {
            if (!json) {
                return;
            }
            const tpsColor = json.tps >= 19 ? "#4ade80" : json.tps >= 15 ? "#facc15" : "#f87171";
            const curWorldName = S.worldList?.curWorld?.name;
            const worldStats = curWorldName && json.worlds ? json.worlds[curWorldName] : null;
            const weatherLabels = { clear: "Clair", rain: "Pluie", thunder: "Orage" };
            let html = `<div>TPS: <strong style="color:${tpsColor}">${json.tps}</strong> · MSPT: ${json.mspt}ms</div>`;
            if (worldStats) {
                html += `<div>Heure: ${formatMcTime(worldStats.time)} · ${weatherLabels[worldStats.weather] || worldStats.weather}</div>`;
                html += `<div>Chunks: ${worldStats.loaded_chunks} (total: ${json.total_loaded_chunks})</div>`;
            } else {
                html += `<div>Chunks chargés: ${json.total_loaded_chunks}</div>`;
            }
            container.innerHTML = html;
        });
    }
    show(show) {
        this.sidebar.className = show ? "show" : "";
    }
    remove() {
        if (this.statsTimer != null) {
            clearInterval(this.statsTimer);
            this.statsTimer = null;
        }
        this.sidebar.remove();
    }
}

export { Sidebar };
