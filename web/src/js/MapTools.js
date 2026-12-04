import L from "leaflet";
import { S } from "./Squaremap.js";

const WALK_BPS = 4.317;
const SPRINT_BPS = 5.612;
const ELYTRA_BPS = 30;

class MapTools {
    /** @type {boolean} */
    measuring;
    /** @type {boolean} */
    pickingPortal;
    /** @type {{x: number, z: number, latlng: L.LatLng}[][]} */
    measureSegments;
    /** @type {{x: number, z: number, latlng: L.LatLng}[]} */
    currentSegment;
    /** @type {L.LayerGroup} */
    measureLayer;
    /** @type {L.Polyline | null} */
    previewLine;
    /** @type {HTMLDivElement} */
    measureOutput;
    /** @type {HTMLDivElement} */
    measureHint;
    /** @type {HTMLButtonElement} */
    measureBtn;
    /** @type {HTMLButtonElement} */
    undoBtn;
    /** @type {HTMLButtonElement} */
    clearBtn;
    /** @type {HTMLButtonElement} */
    copyRouteBtn;
    /** @type {HTMLButtonElement} */
    pickBtn;
    /** @type {HTMLInputElement} */
    inputX;
    /** @type {HTMLInputElement} */
    inputZ;
    /** @type {HTMLSelectElement} */
    dirSelect;
    /** @type {HTMLDivElement} */
    portalOutput;

    constructor(container) {
        this.measuring = false;
        this.pickingPortal = false;
        this.measureSegments = [];
        this.currentSegment = [];
        this.measureLayer = L.layerGroup().addTo(S.map);
        this.previewLine = null;
        this.statEls = {};

        this.buildPortalSection(container);
        this.buildMeasureSection(container);

        S.map.on("click", (e) => this.onMapClick(e));
        S.map.on("mousemove", (e) => this.onMouseMove(e));
        document.addEventListener("keydown", (e) => this.onKeyDown(e));
    }

    async copyText(text) {
        try {
            if (navigator.clipboard && window.isSecureContext) {
                await navigator.clipboard.writeText(text);
                return true;
            }
        } catch (_) {
            // fall through to the legacy method
        }
        try {
            const ta = document.createElement("textarea");
            ta.value = text;
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand("copy");
            ta.remove();
            return ok;
        } catch (_) {
            return false;
        }
    }

    flashLabel(button, text, original) {
        button.textContent = text;
        setTimeout(() => (button.textContent = original), 1200);
    }

    buildPortalSection(container) {
        const fs = document.createElement("fieldset");
        const legend = document.createElement("legend");
        legend.textContent = "Nether Portal Calc";
        fs.appendChild(legend);

        const body = document.createElement("div");
        body.className = "mc-tool-body";

        this.dirSelect = document.createElement("select");
        this.dirSelect.className = "mc-select";
        this.dirSelect.innerHTML =
            '<option value="ow_to_nether">Overworld -> Nether (/8)</option>' +
            '<option value="nether_to_ow">Nether -> Overworld (x8)</option>';
        this.dirSelect.addEventListener("change", () => this.updatePortalCalc());
        body.appendChild(this.dirSelect);

        const coordsRow = document.createElement("div");
        coordsRow.className = "mc-input-row";

        this.inputX = document.createElement("input");
        this.inputX.type = "number";
        this.inputX.placeholder = "X";
        this.inputX.className = "mc-input";
        this.inputX.addEventListener("input", () => this.updatePortalCalc());

        this.inputZ = document.createElement("input");
        this.inputZ.type = "number";
        this.inputZ.placeholder = "Z";
        this.inputZ.className = "mc-input";
        this.inputZ.addEventListener("input", () => this.updatePortalCalc());

        coordsRow.appendChild(this.inputX);
        coordsRow.appendChild(this.inputZ);
        body.appendChild(coordsRow);

        const btnRow = document.createElement("div");
        btnRow.className = "mc-btn-row";

        this.pickBtn = document.createElement("button");
        this.pickBtn.type = "button";
        this.pickBtn.className = "mc-btn";
        this.pickBtn.textContent = "Pick on Map";
        this.pickBtn.addEventListener("click", () => {
            this.setPickingPortal(!this.pickingPortal);
        });

        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "mc-btn";
        copyBtn.textContent = "Copy";
        copyBtn.addEventListener("click", async () => {
            const res = this.computePortal();
            if (res) {
                const ok = await this.copyText(`${res.x} ${res.z}`);
                this.flashLabel(copyBtn, ok ? "Copied!" : "Copy failed", "Copy");
            }
        });

        btnRow.appendChild(this.pickBtn);
        btnRow.appendChild(copyBtn);
        body.appendChild(btnRow);

        this.portalOutput = document.createElement("div");
        this.portalOutput.className = "mc-stat-row";
        this.portalOutput.innerHTML = '<span class="mc-stat-label">Target</span><span>Enter X / Z</span>';
        body.appendChild(this.portalOutput);

        fs.appendChild(body);
        container.appendChild(fs);
    }

    addStatRow(key, label, strong = false) {
        const row = document.createElement("div");
        row.className = "mc-stat-row";
        const l = document.createElement("span");
        l.className = "mc-stat-label";
        l.textContent = label;
        const v = document.createElement(strong ? "strong" : "span");
        row.appendChild(l);
        row.appendChild(v);
        this.measureOutput.appendChild(row);
        this.statEls[key] = v;
    }

    makeButton(text, onClick) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "mc-btn";
        b.textContent = text;
        b.addEventListener("click", onClick);
        return b;
    }

    buildMeasureSection(container) {
        const fs = document.createElement("fieldset");
        const legend = document.createElement("legend");
        legend.textContent = "Distance Ruler";
        fs.appendChild(legend);

        const body = document.createElement("div");
        body.className = "mc-tool-body";

        const btnRow = document.createElement("div");
        btnRow.className = "mc-btn-row";

        this.measureBtn = this.makeButton("Start Measuring", () => {
            if (this.measuring) {
                this.setMeasuring(false);
            } else {
                this.startNewMeasurement();
            }
            this.measureBtn.blur();
        });
        this.undoBtn = this.makeButton("Undo", () => this.undoLastPoint());
        this.clearBtn = this.makeButton("Clear", () => this.clearMeasure());

        btnRow.appendChild(this.measureBtn);
        btnRow.appendChild(this.undoBtn);
        btnRow.appendChild(this.clearBtn);
        body.appendChild(btnRow);

        const btnRow2 = document.createElement("div");
        btnRow2.className = "mc-btn-row";
        this.copyRouteBtn = this.makeButton("Copy route", async () => {
            const ok = await this.copyText(this.buildRouteText());
            this.flashLabel(this.copyRouteBtn, ok ? "Copied!" : "Copy failed", "Copy route");
        });
        btnRow2.appendChild(this.copyRouteBtn);
        body.appendChild(btnRow2);

        this.measureHint = document.createElement("div");
        this.measureHint.className = "mc-stat-row";
        this.measureHint.style.opacity = "0.8";
        this.measureHint.style.fontSize = "11px";
        body.appendChild(this.measureHint);

        this.measureOutput = document.createElement("div");
        this.measureOutput.className = "mc-measure-stats";
        this.addStatRow("points", "Points");
        this.addStatRow("distance", "Distance", true);
        this.addStatRow("nether", "Nether (/8)");
        this.addStatRow("walk", "Walk / Sprint");
        this.addStatRow("elytra", "Elytra");
        body.appendChild(this.measureOutput);

        fs.appendChild(body);
        container.appendChild(fs);

        this.updateHint();
        this.renderMeasureStats(null);
        this.updateButtons();
    }

    updateHint() {
        this.measureHint.textContent = this.measuring
            ? "Click to add points. Backspace = undo, Enter = finish."
            : "Press Start Measuring, then click the map.";
    }

    updateButtons() {
        const hasPoints = this.getAllSegments().some((seg) => seg.length > 0);
        this.undoBtn.disabled = !hasPoints;
        this.clearBtn.disabled = !hasPoints && !this.measuring;
        this.copyRouteBtn.disabled = !hasPoints;
    }

    setPickingPortal(active) {
        this.pickingPortal = active;
        if (active && this.measuring) {
            this.setMeasuring(false);
        }
        this.pickBtn.classList.toggle("active", active);
        this.pickBtn.textContent = active ? "Click map..." : "Pick on Map";
        S.map.getContainer().style.cursor = active ? "crosshair" : "";
    }

    setMeasuring(active) {
        if (active) {
            if (this.pickingPortal) {
                this.setPickingPortal(false);
            }
            // Start a fresh segment while keeping previous segments drawn
            if (this.currentSegment.length > 0) {
                this.measureSegments.push(this.currentSegment);
                this.currentSegment = [];
            }
            this.measuring = true;
        } else {
            // Detach cursor preview line while keeping all drawn segments intact
            if (this.currentSegment.length > 0) {
                this.measureSegments.push(this.currentSegment);
                this.currentSegment = [];
            }
            this.measuring = false;
            this.clearPreviewLine();
            this.renderMeasureStats(null);
        }
        this.measureBtn.classList.toggle("active", this.measuring);
        this.measureBtn.textContent = this.measuring ? "Stop (Esc)" : "Start Measuring";
        S.map.getContainer().style.cursor = this.measuring ? "crosshair" : "";
        this.updateHint();
        this.updateButtons();
    }

    // Start button and R key: wipe the previous route, then start measuring from scratch.
    // setMeasuring(true) itself is unchanged and still keeps earlier segments for other callers.
    startNewMeasurement() {
        this.clearMeasure();
        this.setMeasuring(true);
    }

    clearPreviewLine() {
        if (this.previewLine != null) {
            this.previewLine.remove();
            this.previewLine = null;
        }
    }

    clearMeasure() {
        this.measureSegments = [];
        this.currentSegment = [];
        this.measureLayer.clearLayers();
        this.clearPreviewLine();
        if (this.measuring) {
            this.setMeasuring(false);
        }
        this.renderMeasureStats(null);
        this.updateButtons();
    }

    undoLastPoint() {
        if (this.currentSegment.length === 0 && this.measureSegments.length > 0) {
            this.currentSegment = this.measureSegments.pop();
        }
        if (this.currentSegment.length > 0) {
            this.currentSegment.pop();
        }
        if (!this.measuring && this.currentSegment.length > 0) {
            this.measureSegments.push(this.currentSegment);
            this.currentSegment = [];
        }
        this.clearPreviewLine();
        this.redrawMeasure();
    }

    onKeyDown(e) {
        if (!this.measuring) {
            return;
        }
        const t = e.target;
        const tag = t && t.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (t && t.isContentEditable)) {
            return;
        }
        const key = typeof e.key === "string" ? e.key : "";
        if (key === "Backspace" || ((e.ctrlKey || e.metaKey) && key.toLowerCase() === "z")) {
            e.preventDefault();
            this.undoLastPoint();
        } else if (key === "Enter") {
            e.preventDefault();
            this.setMeasuring(false);
        }
    }

    computePortal() {
        const x = Number(this.inputX.value);
        const z = Number(this.inputZ.value);
        if (this.inputX.value === "" || this.inputZ.value === "" || Number.isNaN(x) || Number.isNaN(z)) {
            return null;
        }
        if (this.dirSelect.value === "ow_to_nether") {
            return { x: Math.floor(x / 8), z: Math.floor(z / 8), label: "Nether" };
        }
        return { x: Math.floor(x * 8), z: Math.floor(z * 8), label: "Overworld" };
    }

    updatePortalCalc() {
        const res = this.computePortal();
        if (!res) {
            this.portalOutput.innerHTML = '<span class="mc-stat-label">Target</span><span>Enter X / Z</span>';
            return;
        }
        this.portalOutput.innerHTML = `<span class="mc-stat-label">${res.label}</span><strong>X: ${res.x}, Z: ${res.z}</strong>`;
    }

    onMouseMove(e) {
        if (!this.measuring || this.currentSegment.length === 0) {
            return;
        }
        const last = this.currentSegment[this.currentSegment.length - 1];
        const latlngs = [last.latlng, e.latlng];
        if (this.previewLine == null) {
            this.previewLine = L.polyline(latlngs, {
                color: "#ffdd66",
                weight: 2,
                dashArray: "5, 6",
                opacity: 0.85,
                interactive: false,
            }).addTo(S.map);
        } else {
            this.previewLine.setLatLngs(latlngs);
        }
        const pt = S.toPoint(e.latlng);
        this.renderMeasureStats({ x: Math.floor(pt.x), z: Math.floor(pt.y) });
    }

    onMapClick(e) {
        const pt = S.toPoint(e.latlng);
        const x = Math.floor(pt.x);
        const z = Math.floor(pt.y);

        if (this.pickingPortal) {
            this.inputX.value = String(x);
            this.inputZ.value = String(z);
            this.setPickingPortal(false);
            this.updatePortalCalc();
            return;
        }

        if (this.measuring) {
            this.currentSegment.push({ x, z, latlng: e.latlng });
            this.redrawMeasure();
        }
    }

    getAllSegments() {
        return this.currentSegment.length > 0 ? [...this.measureSegments, this.currentSegment] : this.measureSegments;
    }

    redrawMeasure() {
        this.measureLayer.clearLayers();
        const allSegments = this.getAllSegments();

        allSegments.forEach((seg) => {
            const latlngs = seg.map((p) => p.latlng);
            if (latlngs.length >= 2) {
                L.polyline(latlngs, {
                    color: "#0a0a0a",
                    weight: 5,
                    opacity: 0.85,
                    lineJoin: "round",
                    interactive: false,
                }).addTo(this.measureLayer);
                L.polyline(latlngs, {
                    color: "#ffaa00",
                    weight: 2.5,
                    opacity: 1,
                    lineJoin: "round",
                    interactive: false,
                }).addTo(this.measureLayer);
            }
            for (let i = 1; i < seg.length; i++) {
                const a = seg[i - 1];
                const b = seg[i];
                const d = Math.round(Math.hypot(b.x - a.x, b.z - a.z));
                if (d <= 0) {
                    continue;
                }
                const mid = L.latLng((a.latlng.lat + b.latlng.lat) / 2, (a.latlng.lng + b.latlng.lng) / 2);
                const labelStyle =
                    "position:absolute;transform:translate(-50%,-50%);background:#1b1b1b;color:#ffdd66;" +
                    "border:1px solid #000;padding:0 4px;font:11px/16px monospace;white-space:nowrap;pointer-events:none;";
                L.marker(mid, {
                    icon: L.divIcon({
                        className: "mc-leg-label",
                        html: `<span style="${labelStyle}">${d}</span>`,
                        iconSize: [0, 0],
                    }),
                    interactive: false,
                    keyboard: false,
                }).addTo(this.measureLayer);
            }
            seg.forEach((p, idx) => {
                L.circleMarker(p.latlng, {
                    radius: 4.5,
                    color: "#0a0a0a",
                    weight: 2,
                    fillColor: idx === 0 ? "#55ff55" : "#ffaa00",
                    fillOpacity: 1,
                })
                    .bindTooltip(`#${idx + 1} (${p.x}, ${p.z})`, { direction: "top" })
                    .addTo(this.measureLayer);
            });
        });

        this.renderMeasureStats(null);
        this.updateButtons();
    }

    computeTotals(cursorPt) {
        const allSegments = this.getAllSegments();
        let blocks = 0;
        let points = 0;
        allSegments.forEach((seg) => {
            points += seg.length;
            for (let i = 1; i < seg.length; i++) {
                blocks += Math.hypot(seg[i].x - seg[i - 1].x, seg[i].z - seg[i - 1].z);
            }
        });
        if (cursorPt && this.currentSegment.length > 0) {
            const last = this.currentSegment[this.currentSegment.length - 1];
            blocks += Math.hypot(cursorPt.x - last.x, cursorPt.z - last.z);
        }
        return { blocks, points };
    }

    buildRouteText() {
        const segments = this.getAllSegments().filter((seg) => seg.length > 0);
        const { blocks } = this.computeTotals(null);
        const lines = [`Route: ${Math.round(blocks)} blocks`];
        segments.forEach((seg, s) => {
            if (segments.length > 1) {
                lines.push(`Segment ${s + 1}`);
            }
            seg.forEach((p, i) => lines.push(`#${i + 1} (${p.x}, ${p.z})`));
        });
        return lines.join("\n");
    }

    renderMeasureStats(cursorPt) {
        const { blocks, points } = this.computeTotals(cursorPt);
        const fmtTime = (s) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);
        const walkSec = Math.round(blocks / WALK_BPS);
        const sprintSec = Math.round(blocks / SPRINT_BPS);
        const elytraSec = Math.round(blocks / ELYTRA_BPS);

        this.statEls.points.textContent = String(points);
        this.statEls.distance.textContent = `${Math.round(blocks)} blocks`;
        this.statEls.nether.textContent = `${Math.round(blocks / 8)} blocks`;
        this.statEls.walk.textContent = `${fmtTime(walkSec)} / ${fmtTime(sprintSec)}`;
        this.statEls.elytra.textContent = fmtTime(elytraSec);
    }
}

export { MapTools };
