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

            const labels = Array.from(container.querySelectorAll("label"));
            const rateRow = container.querySelector(".mc-setting-row");
            const shortcuts = container.querySelector(".mc-shortcuts-hint");
            const wb = document.getElementById("mc-layer-worldborder");
            const pl = document.getElementById("mc-layer-players");

            const findLabel = (re) => labels.find((l) => re.test(l.textContent || ""));
            const layerItems = [
                findLabel(/shared waypoints/i),
                zn.closest("label"),
                wb?.closest("label"),
                findLabel(/chunk\s*\/\s*region/i),
                dn.closest("label"),
            ].filter(Boolean);

            const playerItems = [
                pl?.closest("label"),
                findLabel(/auto-compact/i),
                findLabel(/always compact/i),
                findLabel(/movement trails/i),
                os.closest("label"),
            ].filter(Boolean);

            const used = new Set([...layerItems, ...playerItems]);
            const remaining = labels.filter((l) => !used.has(l));

            const signature = `${layerItems.length}-${playerItems.length}-${remaining.length}`;
            if (container.dataset.organizedSig === signature) {
                return;
            }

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
            container.dataset.organizedSig = signature;

            if (obs && wb && pl) {
                obs.disconnect();
                obs = null;
            }
        };

        // The layer toggles are added to the Settings list after the first world is loaded, so watch that list only.
        const list = document.getElementById("settings-content");
        if (list) {
            obs = new MutationObserver(organize);
            obs.observe(list, { childList: true });
        }
        organize();
    }
}
