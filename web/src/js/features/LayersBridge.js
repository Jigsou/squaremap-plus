import { S } from "../Squaremap.js";

/**
 * Bridges Leaflet's native layer checkboxes (Spawn, World Border, Players, etc.)
 * into the Squaremap+ Settings panel and merges Spawn visibility with Shared Waypoints.
 */
export class LayersBridge {
    constructor() {
        this.spawnInput = null;
        this.worldBorderInput = null;
        this.playersInput = null;
        this.init();
    }

    init() {
        let obs = null;
        const sync = () => {
            const overlays = document.querySelector(".leaflet-control-layers-overlays");
            const settings = document.getElementById("settings-content");
            if (!overlays || !settings) {
                return;
            }

            const labels = Array.from(overlays.querySelectorAll("label"));
            if (labels.length === 0) {
                return;
            }

            labels.forEach((lbl) => {
                const input = lbl.querySelector('input[type="checkbox"]');
                const name = (lbl.textContent || "").trim().toLowerCase();
                if (!input) {
                    return;
                }
                if (name === "spawn") {
                    this.spawnInput = input;
                } else if (name.includes("world border") || name.includes("border")) {
                    this.worldBorderInput = input;
                } else if (name === "players") {
                    this.playersInput = input;
                }
            });

            this.bindSpawnToWaypoints(settings);
            this.injectProxyToggle(
                settings,
                "mc-layer-worldborder",
                "Show world border",
                this.worldBorderInput,
            );
            this.injectProxyToggle(
                settings,
                "mc-layer-players",
                "Show players on map",
                this.playersInput,
            );

            if (obs && (this.spawnInput || this.worldBorderInput || this.playersInput)) {
                obs.disconnect();
                obs = null;
            }
        };

        obs = new MutationObserver(sync);
        obs.observe(document.body, { childList: true, subtree: true });
        sync();
    }

    bindSpawnToWaypoints(settings) {
        if (!this.spawnInput) {
            return;
        }
        const wpLabel = Array.from(settings.querySelectorAll("label")).find((l) =>
            /shared waypoints/i.test(l.textContent || ""),
        );
        const wpCb = wpLabel?.querySelector('input[type="checkbox"]');
        if (!wpCb || wpCb.dataset.spawnMerged === "true") {
            return;
        }
        wpCb.dataset.spawnMerged = "true";

        const syncSpawn = () => {
            if (this.spawnInput && this.spawnInput.checked !== wpCb.checked) {
                this.spawnInput.click();
            }
        };
        wpCb.addEventListener("change", syncSpawn);
        syncSpawn();
    }

    injectProxyToggle(settings, id, labelText, nativeInput) {
        if (!nativeInput || document.getElementById(id)) {
            return;
        }
        const label = document.createElement("label");
        label.innerHTML = `<input type="checkbox" id="${id}" ${nativeInput.checked ? "checked" : ""}> ${labelText}`;
        const cb = label.querySelector("input");
        cb.addEventListener("change", () => {
            if (nativeInput.checked !== cb.checked) {
                nativeInput.click();
            }
        });
        settings.appendChild(label);
    }
}
