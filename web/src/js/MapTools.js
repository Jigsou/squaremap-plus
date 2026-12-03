import L from "leaflet";
import { S } from "./Squaremap.js";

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
    /** @type {HTMLButtonElement} */
    measureBtn;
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

        this.buildPortalSection(container);
        this.buildMeasureSection(container);

        S.map.on("click", (e) => this.onMapClick(e));
        S.map.on("mousemove", (e) => this.onMouseMove(e));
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
        copyBtn.addEventListener("click", () => {
            const res = this.computePortal();
            if (res) {
                void navigator.clipboard?.writeText(`${res.x} ${res.z}`);
                copyBtn.textContent = "Copied!";
                setTimeout(() => (copyBtn.textContent = "Copy"), 1000);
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

    buildMeasureSection(container) {
        const fs = document.createElement("fieldset");
        const legend = document.createElement("legend");
        legend.textContent = "Distance Ruler";
        fs.appendChild(legend);

        const body = document.createElement("div");
        body.className = "mc-tool-body";

        const btnRow = document.createElement("div");
        btnRow.className = "mc-btn-row";

        this.measureBtn = document.createElement("button");
        this.measureBtn.type = "button";
        this.measureBtn.className = "mc-btn";
        this.measureBtn.textContent = "Start Measuring";
        this.measureBtn.addEventListener("click", () => {
            this.setMeasuring(!this.measuring);
        });

        const clearBtn = document.createElement("button");
        clearBtn.type = "button";
        clearBtn.className = "mc-btn";
        clearBtn.textContent = "Clear";
        clearBtn.addEventListener("click", () => this.clearMeasure());

        btnRow.appendChild(this.measureBtn);
        btnRow.appendChild(clearBtn);
        body.appendChild(btnRow);

        this.measureOutput = document.createElement("div");
        this.measureOutput.className = "mc-measure-stats";
        this.measureOutput.innerHTML =
            '<div class="mc-stat-row"><span class="mc-stat-label">Distance</span><span>0 blocks</span></div>';
        body.appendChild(this.measureOutput);

        fs.appendChild(body);
        container.appendChild(fs);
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
        this.measureOutput.innerHTML =
            '<div class="mc-stat-row"><span class="mc-stat-label">Distance</span><span>0 blocks</span></div>';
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
    }

    renderMeasureStats(cursorPt) {
        const allSegments = this.getAllSegments();
        let totalBlocks = 0;
        let totalPoints = 0;
        allSegments.forEach((seg) => {
            totalPoints += seg.length;
            for (let i = 1; i < seg.length; i++) {
                totalBlocks += Math.hypot(seg[i].x - seg[i - 1].x, seg[i].z - seg[i - 1].z);
            }
        });
        if (cursorPt && this.currentSegment.length > 0) {
            const last = this.currentSegment[this.currentSegment.length - 1];
            totalBlocks += Math.hypot(cursorPt.x - last.x, cursorPt.z - last.z);
        }

        const rounded = Math.round(totalBlocks);
        const netherBlocks = Math.round(totalBlocks / 8);
        const walkSec = Math.round(totalBlocks / 4.317);
        const sprintSec = Math.round(totalBlocks / 5.612);
        const elytraSec = Math.round(totalBlocks / 30);

        const fmtTime = (s) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);

        this.measureOutput.innerHTML = `
            <div class="mc-stat-row"><span class="mc-stat-label">Points</span><span>${totalPoints}</span></div>
            <div class="mc-stat-row"><span class="mc-stat-label">Distance</span><strong>${rounded} blocks</strong></div>
            <div class="mc-stat-row"><span class="mc-stat-label">Nether (/8)</span><span>${netherBlocks} blocks</span></div>
            <div class="mc-stat-row"><span class="mc-stat-label">Walk / Sprint</span><span>${fmtTime(walkSec)} / ${fmtTime(sprintSec)}</span></div>
            <div class="mc-stat-row"><span class="mc-stat-label">Elytra</span><span>${fmtTime(elytraSec)}</span></div>
        `;
    }
}

export { MapTools };
