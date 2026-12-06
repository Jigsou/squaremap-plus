import { S } from "../Squaremap.js";

const ZONES_VISIBLE_KEY = "squaremap_zones_visible";

export class ZonesToggle {
    constructor() {
        this.visible = localStorage.getItem(ZONES_VISIBLE_KEY) !== "false";
        this.applyVisibility();
        this.injectSetting();
    }

    applyVisibility() {
        const group = S.upgrades?.zones?.zoneLayerGroup;
        if (!group) {
            return;
        }
        if (this.visible) {
            if (!S.map.hasLayer(group)) {
                group.addTo(S.map);
            }
        } else if (S.map.hasLayer(group)) {
            S.map.removeLayer(group);
        }
    }

    setVisible(visible) {
        this.visible = visible;
        localStorage.setItem(ZONES_VISIBLE_KEY, String(visible));
        this.applyVisibility();
    }

    injectSetting() {
        let obs = null;
        const tryInject = () => {
            const container = document.getElementById("settings-content");
            if (!container) {
                return;
            }
            if (!document.getElementById("mc-zones-visible-toggle")) {
                const label = document.createElement("label");
                label.innerHTML = `<input type="checkbox" id="mc-zones-visible-toggle" ${this.visible ? "checked" : ""}> Show territory zones`;
                label.querySelector("input").addEventListener("change", (e) => {
                    this.setVisible(e.target.checked);
                });
                container.appendChild(label);
            }
            if (obs) {
                obs.disconnect();
                obs = null;
            }
        };
        obs = new MutationObserver(tryInject);
        obs.observe(document.body, { childList: true, subtree: true });
        tryInject();
    }
}
