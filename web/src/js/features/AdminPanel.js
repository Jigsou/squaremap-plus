import { getAdminPassword } from "./adminAccess.js";

const ADMIN_COLLAPSED_KEY = "squaremap_admin_collapsed";

/**
 * Adds the collapse button, the "Allow Map Pings" switch and the zone tools to the admin editor of the menu.
 *
 * @param {{ zones: import("./ZoneEditor.js").ZoneEditor, pings: import("./Pings.js").Pings }} parts
 * @returns {boolean} false when the admin editor is not in the page (yet)
 */
export function injectAdminPanel({ zones, pings }) {
    const editor = document.querySelector(".mc-admin-editor");
    if (!editor) {
        return false;
    }

    // Collapse Admin panel by default unless explicitly expanded
    const fs = editor.closest("fieldset");
    if (fs && !fs.querySelector(".mc-admin-collapse-btn")) {
        const legend = fs.querySelector("legend");
        const body = fs.querySelector(".mc-tool-body");
        if (legend && body) {
            const collapsed = localStorage.getItem(ADMIN_COLLAPSED_KEY) !== "false";
            body.style.display = collapsed ? "none" : "";
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "mc-admin-collapse-btn";
            btn.textContent = collapsed ? "▸" : "▾";
            btn.title = "Collapse / Expand Admin panel";
            btn.onclick = (e) => {
                e.stopPropagation();
                const isHidden = body.style.display === "none";
                body.style.display = isHidden ? "" : "none";
                btn.textContent = isHidden ? "▾" : "▸";
                localStorage.setItem(ADMIN_COLLAPSED_KEY, String(!isHidden));
            };
            legend.appendChild(btn);
        }
    }

    if (!document.getElementById("mc-admin-upgrades")) {
        const wrap = document.createElement("div");
        wrap.id = "mc-admin-upgrades";
        wrap.className = "mc-admin-upgrades";
        wrap.innerHTML = `
            <label class="mc-admin-check">
                <input type="checkbox" id="mc-admin-allow-pings" ${pings.allowPings ? "checked" : ""}>
                <span>Allow Map Pings</span>
            </label>
            <div class="mc-admin-subhead">Zones</div>
            <div class="mc-input-row">
                <input type="text" id="mc-zone-name-input" class="mc-input" placeholder="Zone name...">
                <input type="color" id="mc-zone-color-input" class="mc-color-input" value="#55aa55">
            </div>
            <div class="mc-btn-row">
                <button type="button" id="mc-zone-draw-btn" class="mc-btn">Draw</button>
                <button type="button" id="mc-zone-undo-btn" class="mc-btn mc-btn-compact" title="Undo last point">↩</button>
                <button type="button" id="mc-zone-finish-btn" class="mc-btn active" disabled>Save</button>
            </div>
            <div id="mc-zone-hint" class="mc-shortcuts-hint"></div>
            <div id="mc-zone-status" class="mc-shortcuts-hint"></div>
            <div id="mc-zone-conflict" class="mc-tool-body" style="display:none"></div>
            <div id="mc-admin-zone-list" class="mc-admin-list"></div>
        `;
        for (const id of ["#mc-zone-name-input", "#mc-zone-color-input"]) {
            const el = wrap.querySelector(id);
            el.addEventListener("input", () => zones.ensureZoneDraft());
            el.addEventListener("change", () => zones.ensureZoneDraft());
        }
        editor.appendChild(wrap);

        wrap.querySelector("#mc-admin-allow-pings").onchange = async (e) => {
            const allowPings = e.target.checked;
            const res = await fetch("api/admin/settings", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-Admin-Password": getAdminPassword(),
                },
                body: JSON.stringify({ allowPings }),
            });
            if (res.ok) {
                pings.allowPings = allowPings;
                void pings.poll();
            } else {
                e.target.checked = pings.allowPings;
            }
        };

        const drawBtn = wrap.querySelector("#mc-zone-draw-btn");
        drawBtn.onclick = () => {
            drawBtn.blur(); // so a later Enter goes to the map shortcut, not to this button
            if (zones.drawingZone) {
                zones.requestCancelZoneDrawing();
            } else {
                zones.startDrawing();
            }
        };

        const undoBtn = wrap.querySelector("#mc-zone-undo-btn");
        undoBtn.onclick = () => {
            undoBtn.blur();
            zones.undoZonePoint();
        };

        const finishBtn = wrap.querySelector("#mc-zone-finish-btn");
        finishBtn.onclick = () => {
            finishBtn.blur();
            void zones.saveZoneDraft();
        };
        zones.updateZoneControls();

        zones.renderAdminZoneList();
        void zones.loadZones();
    }


    return true;
}
