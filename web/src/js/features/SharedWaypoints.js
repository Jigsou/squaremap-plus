import L from "leaflet";
import { S } from "../Squaremap.js";
import { escapeHtml } from "../util/escapeHtml.js";
import { getIconSvg } from "../util/waypointIcons.js";
import { fetchVersioned, isHexColor } from "../util/versioned.js";

const WAYPOINTS_VISIBLE_KEY = "squaremap_waypoints_visible";

/* The shared waypoints: loaded from the server every 10 seconds and drawn on the map for everyone. */
export class SharedWaypoints {
    constructor() {
        this.visible = localStorage.getItem(WAYPOINTS_VISIBLE_KEY) !== "false";
        this.items = [];
        this.etag = null;
        // Set by the admin editor so its list is rebuilt whenever new data arrives.
        this.onRefreshed = null;
        this.layer = L.layerGroup().addTo(S.map);
        this.timer = window.setInterval(() => this.refresh(), 10000);
        this.refresh();
    }

    setVisible(visible) {
        this.visible = visible;
        localStorage.setItem(WAYPOINTS_VISIBLE_KEY, String(visible));
        this.render();
    }

    // Background refresh: updates the displayed list and latest version only. Never touches wpDraft.
    async refresh() {
        const snap = await fetchVersioned("api/waypoints");
        if (!snap) return;
        this.items = snap.items;
        this.etag = snap.etag;
        this.render();
        this.onRefreshed?.();
    }

    render() {
        this.layer.clearLayers();
        if (!this.visible || !S.worldList?.curWorld) {
            return;
        }
        const curWorld = S.worldList.curWorld.name;
        this.items
            .filter((wp) => wp.world === curWorld && wp.visible !== false)
            .forEach((wp) => {
                const latlng = S.toLatLng(Number(wp.x), Number(wp.z));
                // Only a plain hex color is accepted: anything else could add CSS (for example a remote image).
                const color = isHexColor(wp.color) ? wp.color : "#ffaa00";
                const svg = getIconSvg(wp.icon);
                const icon = L.divIcon({
                    className: "mc-waypoint-wrapper",
                    html: `<div class="mc-waypoint-pin" style="border-color:${escapeHtml(color)}"><span class="mc-wp-icon" style="color:${escapeHtml(color)}">${svg}</span><span class="mc-wp-name">${escapeHtml(wp.name)}</span></div>`,
                    iconSize: [0, 0],
                    iconAnchor: [0, 0],
                });
                const popupHtml = `
                    <div class="mc-wp-popup">
                        <strong>${escapeHtml(wp.name)}</strong>
                        <div>X: ${escapeHtml(wp.x)}, Z: ${escapeHtml(wp.z)}</div>
                        ${wp.description ? `<div class="mc-wp-desc">${escapeHtml(wp.description)}</div>` : ""}
                    </div>
                `;
                L.marker(latlng, { icon }).bindPopup(popupHtml).addTo(this.layer);
            });
    }

    remove() {
        clearInterval(this.timer);
        this.layer.remove();
    }
}
