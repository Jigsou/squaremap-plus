import { S } from "../Squaremap.js";
import { showToast } from "./Toast.js";

/* The right-click menu of the map (copy coordinates, nether calculator, measure, add waypoint). */
export class MapContextMenu {
    /**
     * @param {import("../Sidebar.js").Sidebar} sidebar
     * @param {import("../MapFeatures.js").MapFeatures} features
     */
    constructor(sidebar, features) {
        this.sidebar = sidebar;
        this.features = features;
        this.menu = document.createElement("div");
        this.menu.id = "mc-context-menu";
        this.menu.addEventListener("click", (e) => e.stopPropagation());
        document.body.appendChild(this.menu);

        S.map.on("click", () => this.hide());
        S.map.on("contextmenu", (e) => {
            e.originalEvent.preventDefault();
            const pt = S.toPoint(e.latlng);
            this.show(
                e.originalEvent.clientX,
                e.originalEvent.clientY,
                Math.floor(pt.x),
                Math.floor(pt.y),
                e.latlng,
            );
        });
        document.addEventListener("click", () => this.hide());
    }

    // Uses the ruler's copy helper (it also works on plain HTTP) and tells the user the real result.
    async copyToClipboard(text) {
        const ok = await this.sidebar.tools.copyText(text);
        showToast(ok ? "Copied!" : "Copy failed: select and copy by hand");
    }

    show(clientX, clientY, x, z, latlng) {
        const items = [
            {
                label: `Copy coords (${x}, ${z})`,
                action: () => void this.copyToClipboard(`${x} ${z}`),
            },
            {
                label: `Copy /tp @s ${x} ~ ${z}`,
                action: () => void this.copyToClipboard(`/tp @s ${x} ~ ${z}`),
            },
            {
                label: "Send to Nether Calc",
                action: () => {
                    this.sidebar.tools.inputX.value = String(x);
                    this.sidebar.tools.inputZ.value = String(z);
                    this.sidebar.tools.updatePortalCalc();
                    this.sidebar.openTab("Tools");
                },
            },
            {
                label: "Measure from here",
                action: () => {
                    // Same as the Start Measuring button: the previous route is wiped first.
                    this.sidebar.tools.startNewMeasurement();
                    this.sidebar.tools.onMapClick({ latlng });
                    this.sidebar.openTab("Tools");
                },
            },
        ];

        if (this.features.admin.isAdmin) {
            items.push({
                label: "+ Add Waypoint here (Admin)",
                action: () => {
                    this.sidebar.openSettings();
                    this.features.admin.startWaypointAt(x, z);
                },
            });
        }

        this.menu.innerHTML = "";
        items.forEach((item) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "mc-ctx-item";
            btn.textContent = item.label;
            btn.addEventListener("click", () => {
                item.action();
                this.hide();
            });
            this.menu.appendChild(btn);
        });

        this.menu.style.display = "flex";
        const rect = this.menu.getBoundingClientRect();
        const left = Math.min(clientX, window.innerWidth - rect.width - 8);
        const top = Math.min(clientY, window.innerHeight - rect.height - 8);
        this.menu.style.left = `${Math.max(8, left)}px`;
        this.menu.style.top = `${Math.max(8, top)}px`;
    }

    hide() {
        if (this.menu) {
            this.menu.style.display = "none";
        }
    }

    remove() {
        this.menu.remove();
    }
}
