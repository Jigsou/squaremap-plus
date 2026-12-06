/**
 * Bridges Leaflet's native layer checkboxes (Spawn, World Border, Players)
 * into the Squaremap+ Settings panel and merges Spawn visibility with Shared Waypoints.
 * Uses live DOM lookups so world switches never break bindings.
 */
export class LayersBridge {
    constructor() {
        this.init();
    }

    findNativeCheckbox(matcher) {
        const overlays = document.querySelector(".leaflet-control-layers-overlays");
        if (!overlays) {
            return null;
        }
        const labels = Array.from(overlays.querySelectorAll("label"));
        for (const lbl of labels) {
            const name = (lbl.textContent || "").trim().toLowerCase();
            if (matcher(name)) {
                return lbl.querySelector('input[type="checkbox"]');
            }
        }
        return null;
    }

    setNativeChecked(matcher, checked) {
        const input = this.findNativeCheckbox(matcher);
        if (input && input.checked !== checked) {
            input.click();
        }
    }

    init() {
        const sync = () => {
            const overlays = document.querySelector(".leaflet-control-layers-overlays");
            const settings = document.getElementById("settings-content");
            if (!overlays || !settings) {
                return;
            }

            this.bindSpawnToWaypoints(settings);
            this.injectProxyToggle(
                settings,
                "mc-layer-worldborder",
                "Show world border",
                (n) => n.includes("border"),
            );
            this.injectProxyToggle(
                settings,
                "mc-layer-players",
                "Show players on map",
                (n) => n === "players" || n.includes("player"),
            );
        };

        // Re-sync whenever Leaflet rebuilds its overlays (e.g. on world switch). Leaflet empties and refills
        // this one list each time, so only the list is watched, not the whole page.
        const overlays = document.querySelector(".leaflet-control-layers-overlays");
        if (overlays) {
            new MutationObserver(sync).observe(overlays, { childList: true });
        }
        sync();
    }

    bindSpawnToWaypoints(settings) {
        const wpLabel = Array.from(settings.querySelectorAll("label")).find((l) =>
            /shared waypoints/i.test(l.textContent || ""),
        );
        const wpCb = wpLabel?.querySelector('input[type="checkbox"]');
        if (!wpCb) {
            return;
        }
        if (wpCb.dataset.spawnMerged !== "true") {
            wpCb.dataset.spawnMerged = "true";
            wpCb.addEventListener("change", () => {
                this.setNativeChecked((n) => n.includes("spawn"), wpCb.checked);
            });
        }
        // Keep Spawn synced with Waypoints checkbox (including after world switch)
        this.setNativeChecked((n) => n.includes("spawn"), wpCb.checked);
    }

    injectProxyToggle(settings, id, labelText, matcher) {
        const nativeInput = this.findNativeCheckbox(matcher);
        if (!nativeInput) {
            return;
        }
        let cb = document.getElementById(id);
        if (!cb) {
            const label = document.createElement("label");
            label.innerHTML = `<input type="checkbox" id="${id}" ${nativeInput.checked ? "checked" : ""}> ${labelText}`;
            cb = label.querySelector("input");
            cb.addEventListener("change", () => {
                this.setNativeChecked(matcher, cb.checked);
            });
            settings.appendChild(label);
        } else if (nativeInput.checked !== cb.checked) {
            // Keep newly recreated Leaflet layer aligned with user's toggle
            nativeInput.click();
        }
    }
}
