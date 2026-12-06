import { S } from "../Squaremap.js";

const DAY_NIGHT_KEY = "squaremap_day_night_tint";

/* Darkens the tiles at night in the overworld, following the world time reported by the server. */
export class DayNightTint {
    constructor() {
        this.enabled = localStorage.getItem(DAY_NIGHT_KEY) !== "false";
    }

    // The checkbox shown in Settings.
    buildToggleLabel() {
        const label = document.createElement("label");
        label.innerHTML = `<input type="checkbox" id="mc-day-night-toggle" ${this.enabled ? "checked" : ""}> Day/Night visual tint`;
        label.querySelector("input").onchange = (e) => {
            this.enabled = e.target.checked;
            localStorage.setItem(DAY_NIGHT_KEY, String(this.enabled));
            void this.update();
        };
        return label;
    }

    async update() {
        const tilePane = document.querySelector("#map .leaflet-tile-pane");
        if (!tilePane) {
            return;
        }
        const curWorld = S.worldList.curWorld?.name || "";
        const lower = curWorld.toLowerCase();
        const isOverworld = !lower.includes("nether") && !lower.includes("the_end") && !lower.includes("_end");
        if (!this.enabled || !isOverworld) {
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
}
