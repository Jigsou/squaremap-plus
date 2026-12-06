import L from "leaflet";
import { S } from "../Squaremap.js";
import { getAdminPassword, isAdminLoggedIn } from "./adminAccess.js";
import {
    buildZoneLabel,
    buildZoneTooltip,
    clearConflict,
    createDraft,
    describeSaveFailure,
    fetchVersioned,
    saveVersioned,
    showConflict,
} from "../util/versioned.js";

/* Admin zones / territories: shown to everyone, drawn, edited and deleted by the admin. */
export class ZoneEditor {
    constructor() {
        this.zones = [];
        this.zonesEtag = null;
        // Draft bound to the zone list snapshot + ETag that existed when the edit started.
        this.zoneDraft = null;
        this.zoneLayerGroup = L.layerGroup().addTo(S.map);
        this.drawLayerGroup = L.layerGroup().addTo(S.map);
        // The draggable dots of the zone being drawn (kept apart so that a drag is not interrupted by a redraw).
        this.drawHandleGroup = L.layerGroup().addTo(S.map);
        this.drawingZone = false;
        this.editingZoneId = null;
        this.drawPoints = [];
        this.cursorLatLng = null;
        this.drawCursorLine = null;
        // World the zone is drawn in (new zones are saved there even if the viewer switches world).
        this.drawWorld = null;
        // True once points were added/removed by hand; used to ask before throwing them away.
        this.drawDirty = false;
        this.zoneSaveRefused = false;
        this.savingZone = false;
        this.dblClickZoomWasOn = null;

        this.initMapListeners();
        this.initZoneDrawKeys();

        void this.loadZones();
        this.zonesTimer = window.setInterval(() => void this.loadZones(), 10000);
    }

    initMapListeners() {
        S.map.on("mousemove", (e) => {
            if (this.drawingZone) {
                this.cursorLatLng = e.latlng;
                this.updateDrawCursorLine();
            }
        });
        S.map.on("click", (e) => {
            if (!this.drawingZone || !S.worldList.curWorld) {
                return;
            }
            if (S.sidebar?.tools?.measuring) {
                this.setZoneStatus("The distance ruler is on. Stop it (Esc) to keep drawing the zone.", "#ffaa00");
                return;
            }
            if (!this.isInDrawWorld()) {
                this.setZoneStatus(
                    "This zone belongs to another world. Go back to it, or press Esc to cancel.",
                    "#ffaa00",
                );
                return;
            }
            const pt = S.toPoint(e.latlng);
            const next = [Math.round(pt.x), Math.round(pt.y)];
            const last = this.drawPoints[this.drawPoints.length - 1];
            if (last && last[0] === next[0] && last[1] === next[1]) {
                return; // double-click on the same block: keep a single point
            }
            this.drawPoints.push(next);
            this.drawDirty = true;
            this.renderDrawPreview();
        });
    }

    // Zone drawing shortcuts. Runs in the capture phase on window so that, while a zone is drawn,
    // the ruler / sidebar shortcuts (Backspace, Enter, Esc, R, M) never fire at the same time.
    initZoneDrawKeys() {
        window.addEventListener(
            "keydown",
            (e) => {
                if (!this.drawingZone || e.defaultPrevented) {
                    return;
                }
                if (S.sidebar?.tools?.measuring) {
                    return; // the ruler was started on purpose: let it own the keys until it stops
                }
                const t = e.target;
                const tag = t?.tagName;
                const key = typeof e.key === "string" ? e.key : "";
                const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t?.isContentEditable;
                // Esc still cancels from the zone name field (as before); every other key is left to the field.
                if (typing && !(key === "Escape" && t?.id === "mc-zone-name-input")) {
                    return;
                }
                const isUndo = key === "Backspace" || ((e.ctrlKey || e.metaKey) && key.toLowerCase() === "z");
                if (!isUndo && (e.ctrlKey || e.metaKey || e.altKey)) {
                    return;
                }
                const stop = () => {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                };
                if (isUndo) {
                    stop();
                    this.undoZonePoint();
                } else if (key === "Enter") {
                    if (tag === "BUTTON") {
                        return; // a focused button handles Enter itself
                    }
                    stop();
                    if (!e.repeat) {
                        this.finishZoneFromKeyboard(true);
                    }
                } else if (key === "Escape") {
                    stop();
                    this.requestCancelZoneDrawing();
                } else if (key === "r" || key === "R" || key === "m" || key === "M") {
                    stop();
                    this.setZoneStatus("Finish the zone (Enter) or cancel it (Esc) first.", "#ffaa00");
                }
            },
            true,
        );
    }

    // Called when the viewer switched to another world.
    onWorldChanged() {
        this.renderZones();
        if (this.drawingZone) {
            this.renderDrawPreview();
        }
    }

    // The admin list is built when the zones arrive; build it again if the panel appeared later.
    refreshAdminListIfEmpty() {
        const zoneListEl = document.getElementById("mc-admin-zone-list");
        if (zoneListEl && zoneListEl.childElementCount === 0 && this.zones.length > 0) {
            this.renderAdminZoneList();
        }
    }

    // "Draw" button: starts a new zone, or keeps the zone that is being edited.
    startDrawing() {
        this.ensureZoneDraft();
        if (!this.editingZoneId) {
            this.drawPoints = [];
            this.drawWorld = S.worldList.curWorld?.name || null;
        }
        this.drawDirty = false;
        this.zoneSaveRefused = false;
        this.setZoneDrawing(true);
        this.setZoneStatus("", "");
        this.renderDrawPreview();
    }

    async loadZones() {
        const snap = await fetchVersioned("api/zones");
        if (!snap) {
            return;
        }
        // Legacy zones without id get a deterministic id; it is persisted on the next successful save.
        this.zones = snap.items.map((z, idx) => ({
            ...z,
            id: z.id || `zone-${idx}-${String(z.name || "z").replace(/\W+/g, "")}`,
        }));
        this.zonesEtag = snap.etag;
        this.renderZones();
        this.renderAdminZoneList();
    }

    beginZoneDraft(editingId) {
        this.zoneDraft = createDraft(this.zones, this.zonesEtag, editingId);
        this.editingZoneId = editingId;
        clearConflict(document.getElementById("mc-zone-conflict"));
    }

    ensureZoneDraft() {
        if (!this.zoneDraft) {
            this.beginZoneDraft(null);
        }
    }

    setZoneStatus(text, color) {
        const el = document.getElementById("mc-zone-status");
        if (el) {
            el.textContent = text;
            el.style.color = color;
        }
    }

    // Plain-language save errors for zones. The version-conflict text stays the shared one.
    describeZoneSaveFailure(result) {
        switch (result.status) {
            case "conflict":
                return describeSaveFailure(result);
            case "no-base":
                return 'Not saved: the zone list was not loaded yet when you started. Click "Restart on latest", then Save. Your drawing is kept.';
            case "precondition-required":
                return "Not saved: this page is out of date. Copy your draft, then reload the page. Your drawing is kept.";
            case "unauthorized":
                return "Not saved: the admin password was refused (or too many tries). Log in again, then Save. Your drawing is kept.";
            case "network":
                return "Not saved: the server could not be reached. Check your connection, then Save again. Your drawing is kept.";
            default:
                return "Not saved: the server refused the zone. Your drawing is kept, try Save again.";
        }
    }

    isInDrawWorld() {
        const cur = S.worldList.curWorld?.name || null;
        return !this.drawWorld || this.drawWorld === cur;
    }

    // Turns drawing mode on/off without touching the draft or the points.
    setZoneDrawing(active) {
        const map = S.map;
        if (active) {
            const tools = S.sidebar?.tools;
            const admin = S.sidebar?.features?.admin;
            if (tools?.measuring) tools.setMeasuring(false);
            if (tools?.pickingPortal) tools.setPickingPortal(false);
            if (admin?.pickingWaypoint) admin.setPickingWaypoint(false);
            if (!this.drawingZone && map.doubleClickZoom) {
                this.dblClickZoomWasOn = map.doubleClickZoom.enabled();
                map.doubleClickZoom.disable();
            }
            this.drawingZone = true;
            map.getContainer().style.cursor = "crosshair";
        } else {
            if (this.drawingZone) {
                if (this.dblClickZoomWasOn && map.doubleClickZoom) {
                    map.doubleClickZoom.enable();
                }
                map.getContainer().style.cursor = "";
            }
            this.dblClickZoomWasOn = null;
            this.drawingZone = false;
        }
        this.updateZoneControls();
    }

    updateZoneControls() {
        const n = this.drawPoints.length;
        const drawBtn = document.getElementById("mc-zone-draw-btn");
        if (drawBtn) {
            drawBtn.textContent = this.drawingZone ? "Cancel" : "Draw";
            drawBtn.classList.toggle("active", this.drawingZone);
            drawBtn.title = this.drawingZone ? "Stop drawing (Esc)" : "Draw a new zone on the map";
        }
        const undoBtn = document.getElementById("mc-zone-undo-btn");
        if (undoBtn) {
            undoBtn.disabled = !this.drawingZone || n === 0 || this.savingZone;
        }
        const saveBtn = document.getElementById("mc-zone-finish-btn");
        if (saveBtn) {
            saveBtn.disabled = this.savingZone || n < 3;
            saveBtn.textContent = this.savingZone ? "Saving..." : this.editingZoneId ? "Update" : "Save";
            saveBtn.title = n < 3 ? "A zone needs at least 3 points" : "Save the zone for everyone";
        }
        const hint = document.getElementById("mc-zone-hint");
        if (hint) {
            if (this.drawingZone) {
                const keys = document.createElement("div");
                keys.textContent =
                    "Click the map to add points, drag a point to move it, Backspace to undo, Enter to finish, Esc to cancel.";
                const count = document.createElement("div");
                count.textContent = n < 3 ? `Points: ${n} (at least 3 needed)` : `Points: ${n}`;
                count.style.color = n < 3 ? "#ffaa00" : "#55ff55";
                hint.replaceChildren(keys, count);
            } else {
                hint.textContent = "Click Draw to make a new zone, or ✎ to edit one.";
            }
        }
    }

    undoZonePoint() {
        if (!this.drawingZone || this.drawPoints.length === 0) {
            return;
        }
        this.drawPoints.pop();
        this.drawDirty = true;
        this.renderDrawPreview();
    }

    // Enter from the map (fromMap) or from the zone name field.
    finishZoneFromKeyboard(fromMap) {
        if (this.savingZone) {
            return;
        }
        const n = this.drawPoints.length;
        if (!this.drawingZone && n === 0) {
            this.setZoneStatus("Click Draw first, then click the map to add points.", "#ffaa00");
            return;
        }
        if (n < 3) {
            this.setZoneStatus(`A zone needs at least 3 points (you have ${n}).`, "#ffaa00");
            return;
        }
        const nameInput = document.getElementById("mc-zone-name-input");
        if (fromMap && nameInput && !nameInput.value.trim()) {
            nameInput.focus();
            this.setZoneStatus("Type a name for the zone, then press Enter to save.", "#ffaa00");
            return;
        }
        void this.saveZoneDraft();
    }

    hasUnsavedZoneWork() {
        return this.drawingZone && this.drawPoints.length >= 3 && (this.drawDirty || this.zoneSaveRefused);
    }

    // Asks before throwing away 3+ unsaved points. Returns true if it is OK to continue.
    confirmDiscardZoneWork() {
        if (!this.hasUnsavedZoneWork()) {
            return true;
        }
        return window.confirm(`Throw away this zone drawing (${this.drawPoints.length} points)? It is not saved.`);
    }

    // User-initiated cancel (Esc or the Cancel button). Internal callers keep using cancelZoneDrawing().
    requestCancelZoneDrawing() {
        if (!this.confirmDiscardZoneWork()) {
            return;
        }
        const wasEditing = Boolean(this.editingZoneId);
        this.cancelZoneDrawing();
        this.setZoneStatus(
            wasEditing ? "Edit cancelled. The saved zone did not change." : "Drawing cancelled. Nothing was saved.",
            "#aaaaaa",
        );
    }

    async saveZoneDraft() {
        const nameInput = document.getElementById("mc-zone-name-input");
        const colorInput = document.getElementById("mc-zone-color-input");
        if (!S.worldList.curWorld || !nameInput || !colorInput || this.savingZone) {
            return;
        }
        if (!isAdminLoggedIn()) {
            this.setZoneStatus("You are not logged in as admin. Log in, then Save.", "#ff5555");
            return;
        }
        const draft = this.zoneDraft;
        if (!draft) {
            this.setZoneStatus("Click Draw to make a new zone, or ✎ to edit one.", "#ff5555");
            return;
        }
        const name = nameInput.value.trim() || "Zone";
        const color = colorInput.value || "#55aa55";
        let nextList;
        if (draft.editingId) {
            const base = draft.baseItems.find((z) => z.id === draft.editingId);
            if (!base) {
                this.setZoneStatus(
                    "This zone is not in the list you started from. Click Cancel, then edit it again.",
                    "#ff5555",
                );
                return;
            }
            const points = this.drawPoints.length >= 3 ? this.drawPoints.map((p) => [...p]) : base.points;
            nextList = draft.baseItems.map((z) => (z.id === draft.editingId ? { ...z, name, color, points } : z));
        } else {
            if (this.drawPoints.length < 3) {
                this.setZoneStatus(`A zone needs at least 3 points (you have ${this.drawPoints.length}).`, "#ff5555");
                return;
            }
            nextList = [
                ...draft.baseItems,
                {
                    id: Date.now().toString(36),
                    world: this.drawWorld || S.worldList.curWorld.name,
                    name,
                    color,
                    points: this.drawPoints.map((p) => [...p]),
                },
            ];
        }
        this.savingZone = true;
        this.updateZoneControls();
        this.setZoneStatus("Saving...", "#aaaaaa");
        let result;
        try {
            result = await saveVersioned("api/zones", nextList, draft.baseEtag, getAdminPassword());
        } finally {
            this.savingZone = false;
            this.updateZoneControls();
        }
        if (this.zoneDraft !== draft) {
            return; // another edit was started while saving
        }
        if (result.status === "ok") {
            this.zones = nextList;
            this.zonesEtag = result.etag;
            nameInput.value = "";
            this.cancelZoneDrawing();
            this.setZoneStatus("Zone saved. Everyone can see it now.", "#55ff55");
            this.renderZones();
            this.renderAdminZoneList();
            return;
        }
        // Refused (412, 428, ...): the draft, its starting version and the points are all kept.
        this.zoneSaveRefused = true;
        this.setZoneStatus(this.describeZoneSaveFailure(result), "#ff5555");
        if (result.status === "conflict" || result.status === "no-base") {
            const conflictEl = document.getElementById("mc-zone-conflict");
            if (conflictEl) {
                showConflict(conflictEl, {
                    message:
                        "Keep or copy your draft, or restart it on the latest version (nothing is merged automatically).",
                    draftJson: () =>
                        JSON.stringify(
                            {
                                id: draft.editingId,
                                name: nameInput.value.trim() || "Zone",
                                color: colorInput.value,
                                points: this.drawPoints,
                            },
                            null,
                            2,
                        ),
                    onRebase: () => void this.rebaseZoneDraft(),
                    onDiscard: () => {
                        nameInput.value = "";
                        this.cancelZoneDrawing();
                        this.setZoneStatus("", "");
                    },
                });
            }
        }
    }

    // Explicit user action: keep drawn points / form values, bind them to the latest version. User must Save again.
    async rebaseZoneDraft() {
        await this.loadZones();
        if (!this.zonesEtag) {
            this.setZoneStatus(
                "Could not load the latest zone list. Check your connection and try again. Your drawing is kept.",
                "#ff5555",
            );
            return;
        }
        const oldId = this.zoneDraft?.editingId || null;
        const latest = oldId ? this.zones.find((z) => z.id === oldId) : null;
        this.beginZoneDraft(latest ? oldId : null);
        this.setZoneDrawing(true);
        this.renderDrawPreview();
        if (oldId && !latest) {
            this.setZoneStatus("This zone was deleted meanwhile: saving will add it as new.", "#ffaa00");
        } else if (latest) {
            this.setZoneStatus(
                `Latest saved name: "${latest.name}". Your draft is kept: review, then Save.`,
                "#ffaa00",
            );
        } else {
            this.setZoneStatus("Draft moved onto the latest list: review, then Save.", "#ffaa00");
        }
    }

    async deleteZone(id) {
        if (!isAdminLoggedIn()) {
            return;
        }
        const nextList = this.zones.filter((item) => item.id !== id);
        const result = await saveVersioned("api/zones", nextList, this.zonesEtag, getAdminPassword());
        if (result.status === "ok") {
            this.zones = nextList;
            this.zonesEtag = result.etag;
            if (this.editingZoneId === id) {
                this.cancelZoneDrawing();
            }
            this.setZoneStatus("Zone deleted for everyone.", "#55ff55");
            this.renderZones();
            this.renderAdminZoneList();
            return;
        }
        this.setZoneStatus(
            result.status === "conflict"
                ? "Zones changed meanwhile: check the list and delete again."
                : describeSaveFailure(result),
            "#ff5555",
        );
        if (result.status === "conflict") {
            void this.loadZones();
        }
    }

    renderZones() {
        this.zoneLayerGroup.clearLayers();
        const curWorld = S.worldList.curWorld?.name;
        if (!curWorld) {
            return;
        }
        for (const z of this.zones) {
            if (z.world !== curWorld || !Array.isArray(z.points) || z.points.length < 3) {
                continue;
            }
            const latlngs = z.points.map(([x, zz]) => S.toLatLng(x, zz));
            const color = z.color || "#55aa55";
            const poly = L.polygon(latlngs, {
                color,
                weight: 2,
                fillColor: color,
                fillOpacity: 0.22,
            });
            poly.bindTooltip(buildZoneTooltip(document, z), {
                sticky: true,
                direction: "top",
                className: "mc-zone-tooltip",
            });
            poly.addTo(this.zoneLayerGroup);
        }
    }

    renderDrawPreview() {
        this.renderDrawShapes();
        this.renderDrawHandles();
    }

    // Moves one point of the zone being drawn or edited (snapped to a whole block).
    moveDrawPoint(idx, latlng) {
        if (idx < 0 || idx >= this.drawPoints.length) {
            return;
        }
        const pt = S.toPoint(latlng);
        this.drawPoints[idx] = [Math.round(pt.x), Math.round(pt.y)];
        this.drawDirty = true;
        this.renderDrawShapes();
    }

    // One dot per point. While drawing, a dot can be dragged to move its point.
    renderDrawHandles() {
        this.drawHandleGroup.clearLayers();
        if (!this.isInDrawWorld()) {
            return;
        }
        this.drawPoints.forEach(([x, z], idx) => {
            const handle = L.marker(S.toLatLng(x, z), {
                icon: L.divIcon({
                    className: "mc-zone-handle-wrap",
                    html: `<span class="mc-zone-handle${idx === 0 ? " mc-zone-handle-first" : ""}"></span>`,
                    iconSize: [26, 26],
                    iconAnchor: [13, 13],
                }),
                draggable: this.drawingZone,
                keyboard: false,
                zIndexOffset: 1000,
            });
            handle.on("drag", () => this.moveDrawPoint(idx, handle.getLatLng()));
            handle.on("dragend", () => {
                this.moveDrawPoint(idx, handle.getLatLng());
                // Redrawn after the drag has fully ended, so the dot lands exactly on its block.
                window.setTimeout(() => this.renderDrawHandles(), 0);
            });
            handle.addTo(this.drawHandleGroup);
        });
    }

    // The zone outline, fill, closing side and side lengths (everything except the dots).
    renderDrawShapes() {
        this.drawLayerGroup.clearLayers();
        this.drawCursorLine = null;
        this.updateZoneControls();
        if (!this.isInDrawWorld()) {
            return; // points belong to another world: do not draw them here
        }
        const latlngs = this.drawPoints.map(([x, z]) => S.toLatLng(x, z));
        if (latlngs.length >= 3) {
            L.polygon(latlngs, {
                stroke: false,
                fillColor: "#ffdd55",
                fillOpacity: 0.16,
                interactive: false,
            }).addTo(this.drawLayerGroup);
        }
        if (latlngs.length >= 2) {
            L.polyline(latlngs, {
                color: "#ffdd55",
                weight: 2,
                interactive: false,
            }).addTo(this.drawLayerGroup);
        }
        if (latlngs.length >= 3) {
            // Closing side (last point back to the first one), dashed
            L.polyline([latlngs[latlngs.length - 1], latlngs[0]], {
                color: "#ffdd55",
                weight: 2,
                dashArray: "6, 6",
                opacity: 0.85,
                interactive: false,
            }).addTo(this.drawLayerGroup);
        }
        // Side lengths in blocks, same frameless label style as the distance ruler (.mc-leg-label)
        const n = this.drawPoints.length;
        const sides = n >= 3 ? n : n - 1;
        for (let i = 0; i < sides; i++) {
            const a = this.drawPoints[i];
            const b = this.drawPoints[(i + 1) % n];
            const d = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]));
            if (!(d > 0)) {
                continue;
            }
            const la = latlngs[i];
            const lb = latlngs[(i + 1) % n];
            L.marker(L.latLng((la.lat + lb.lat) / 2, (la.lng + lb.lng) / 2), {
                icon: L.divIcon({
                    className: "mc-leg-label",
                    html: `<span style="position:absolute;white-space:nowrap;">${d}</span>`,
                    iconSize: [0, 0],
                }),
                interactive: false,
                keyboard: false,
            }).addTo(this.drawLayerGroup);
        }
        this.updateDrawCursorLine();
    }

    // Cheap update on mouse move: only the dashed line from the last point to the cursor.
    updateDrawCursorLine() {
        const last = this.drawPoints[this.drawPoints.length - 1];
        if (!this.drawingZone || !this.cursorLatLng || !last || !this.isInDrawWorld()) {
            if (this.drawCursorLine) {
                this.drawLayerGroup.removeLayer(this.drawCursorLine);
                this.drawCursorLine = null;
            }
            return;
        }
        const latlngs = [S.toLatLng(last[0], last[1]), this.cursorLatLng];
        if (this.drawCursorLine) {
            this.drawCursorLine.setLatLngs(latlngs);
            return;
        }
        this.drawCursorLine = L.polyline(latlngs, {
            color: "#ffdd55",
            weight: 1.5,
            dashArray: "4, 4",
            opacity: 0.75,
            interactive: false,
        }).addTo(this.drawLayerGroup);
    }

    cancelZoneDrawing() {
        this.editingZoneId = null;
        this.zoneDraft = null;
        clearConflict(document.getElementById("mc-zone-conflict"));
        this.drawPoints = [];
        this.cursorLatLng = null;
        this.drawCursorLine = null;
        this.drawWorld = null;
        this.drawDirty = false;
        this.zoneSaveRefused = false;
        this.drawLayerGroup.clearLayers();
        this.drawHandleGroup.clearLayers();
        this.setZoneDrawing(false);
    }

    renderAdminZoneList() {
        const list = document.getElementById("mc-admin-zone-list");
        if (!list) {
            return;
        }
        list.innerHTML = "";
        for (const z of this.zones) {
            const row = document.createElement("div");
            row.className = "mc-stat-row";
            // Zone names/colors are user data: build with text nodes only, never innerHTML.
            const actions = document.createElement("span");
            actions.className = "mc-zone-actions";
            const editBtn = document.createElement("button");
            editBtn.type = "button";
            editBtn.className = "mc-mini-edit";
            editBtn.title = "Edit zone";
            editBtn.setAttribute("aria-label", "Edit zone");
            editBtn.textContent = "✎";
            const delBtn = document.createElement("button");
            delBtn.type = "button";
            delBtn.className = "mc-mini-del";
            delBtn.title = "Delete zone";
            delBtn.setAttribute("aria-label", "Delete zone");
            delBtn.textContent = "✕";
            actions.append(editBtn, delBtn);
            row.append(buildZoneLabel(document, z), actions);
            editBtn.onclick = () => {
                if (!this.confirmDiscardZoneWork()) {
                    return;
                }
                const nameInput = document.getElementById("mc-zone-name-input");
                const colorInput = document.getElementById("mc-zone-color-input");
                this.beginZoneDraft(z.id);
                this.drawPoints = Array.isArray(z.points) ? z.points.map((p) => [...p]) : [];
                this.drawWorld = z.world || S.worldList.curWorld?.name || null;
                this.drawDirty = false;
                this.zoneSaveRefused = false;
                if (nameInput) nameInput.value = z.name || "";
                if (colorInput) colorInput.value = z.color || "#55aa55";
                this.setZoneDrawing(true);
                this.setZoneStatus(
                    this.isInDrawWorld()
                        ? "Editing: drag a point to move it, click to add points at the end, Backspace removes the last one, then Update."
                        : "This zone is in another world: switch to it to see and change its points.",
                    "#aaaaaa",
                );
                this.renderDrawPreview();
            };
            delBtn.onclick = () => {
                if (window.confirm(`Delete the zone "${z.name || "Zone"}" for everyone?`)) {
                    void this.deleteZone(z.id);
                }
            };
            list.appendChild(row);
        }
    }
}
