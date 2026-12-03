export class SettingsOrganizer {
    constructor() {
        this.init();
    }

    init() {
        let obs = null;
        const organize = () => {
            const container = document.getElementById("settings-content");
            if (!container) {
                return;
            }
            const dn = document.getElementById("mc-day-night-toggle");
            const os = document.getElementById("mc-offscreen-toggle");
            const zn = document.getElementById("mc-zones-visible-toggle");
            if (!dn || !os || !zn) {
                return;
            }
            if (container.dataset.organized === "true") {
                if (obs) {
                    obs.disconnect();
                    obs = null;
                }
                return;
            }

            const labels = Array.from(container.querySelectorAll(":scope > label"));
            const rateRow = container.querySelector(".mc-setting-row");
            const shortcuts = container.querySelector(".mc-shortcuts-hint");

            const findLabel = (re) => labels.find((l) => re.test(l.textContent || ""));
            const layerItems = [
                findLabel(/shared waypoints/i),
                zn.closest("label"),
                findLabel(/chunk\s*\/\s*region/i),
                dn.closest("label"),
            ].filter(Boolean);

            const playerItems = [
                findLabel(/auto-compact/i),
                findLabel(/always compact/i),
                findLabel(/movement trails/i),
                os.closest("label"),
            ].filter(Boolean);

            const used = new Set([...layerItems, ...playerItems]);
            const remaining = labels.filter((l) => !used.has(l));

            const frag = document.createDocumentFragment();

            const addHeader = (text, first = false) => {
                const h = document.createElement("div");
                h.className = first ? "mc-settings-group first" : "mc-settings-group";
                h.textContent = text;
                frag.appendChild(h);
            };

            addHeader("Map Layers", true);
            layerItems.forEach((el) => frag.appendChild(el));

            addHeader("Players");
            playerItems.forEach((el) => frag.appendChild(el));
            remaining.forEach((el) => frag.appendChild(el));
            if (rateRow) {
                frag.appendChild(rateRow);
            }

            if (shortcuts) {
                frag.appendChild(shortcuts);
            }

            container.innerHTML = "";
            container.appendChild(frag);
            container.dataset.organized = "true";

            if (obs) {
                obs.disconnect();
                obs = null;
            }
        };

        obs = new MutationObserver(organize);
        obs.observe(document.body, { childList: true, subtree: true });
        organize();
    }
}
