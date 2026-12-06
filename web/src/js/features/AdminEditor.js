import { S } from "../Squaremap.js";
import { WAYPOINT_ICONS } from "../util/waypointIcons.js";
import { clearConflict, createDraft, describeSaveFailure, saveVersioned, showConflict } from "../util/versioned.js";

const KEY_ICON_SVG =
    '<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" shape-rendering="crispEdges"><path d="M5 3a3.5 3.5 0 1 0 3.2 4.9H11v2h2V7.9h1V6.1H8.2A3.5 3.5 0 0 0 5 3zm0 2a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z"/></svg>';

/* The Admin box of the Settings tab: admin login, server settings, password change and the shared waypoint editor. */
export class AdminEditor {
    /** @param {import("./SharedWaypoints.js").SharedWaypoints} shared */
    constructor(shared) {
        this.shared = shared;
        this.adminPassword = null;
        this.isAdmin = false;
        // Draft bound to the list snapshot + ETag that existed when the edit started.
        this.wpDraft = null;
        this.pickingWaypoint = false;

        shared.onRefreshed = () => this.renderAdminList();

        S.map.on("click", (e) => {
            if (this.pickingWaypoint && this.wpInputX && this.wpInputZ) {
                this.ensureWpDraft();
                const pt = S.toPoint(e.latlng);
                this.wpInputX.value = String(Math.floor(pt.x));
                this.wpInputZ.value = String(Math.floor(pt.y));
                this.setPickingWaypoint(false);
            }
        });
    }

    // "+ Add Waypoint here" from the map menu: fills the form with the clicked position.
    startWaypointAt(x, z) {
        if (this.wpInputX && this.wpInputZ) {
            // "Add" always means a new waypoint: leave any waypoint that was being edited.
            if (this.wpDraft?.editingId) {
                this.clearWpForm();
            }
            this.ensureWpDraft();
            this.wpInputX.value = String(x);
            this.wpInputZ.value = String(z);
            this.wpInputName?.focus();
        }
    }

    // --- Admin Waypoint & Server Settings Editor ---
    build(parent) {
        const fs = document.createElement("fieldset");
        const legend = document.createElement("legend");
        legend.textContent = "Admin";
        fs.appendChild(legend);

        const body = document.createElement("div");
        body.className = "mc-tool-body";

        // Compact inline unlock row
        this.adminAuthBox = document.createElement("div");
        this.adminAuthBox.className = "mc-tool-body";

        const authRow = document.createElement("div");
        authRow.className = "mc-input-row";

        const passInput = document.createElement("input");
        passInput.type = "password";
        passInput.placeholder = "Password";
        passInput.className = "mc-input";

        const unlockBtn = document.createElement("button");
        unlockBtn.type = "button";
        unlockBtn.className = "mc-btn mc-btn-compact";
        unlockBtn.textContent = "Unlock";

        const authStatus = document.createElement("div");
        authStatus.className = "mc-shortcuts-hint";
        authStatus.style.display = "none";

        unlockBtn.addEventListener("click", async () => {
            const pwd = passInput.value;
            if (!pwd) return;
            unlockBtn.textContent = "...";
            try {
                const res = await fetch("api/admin/auth", {
                    method: "POST",
                    headers: { "X-Admin-Password": pwd },
                });
                if (res.ok) {
                    const data = await res.json().catch(() => ({}));
                    this.adminPassword = pwd;
                    this.isAdmin = true;
                    this.adminAuthBox.style.display = "none";
                    this.adminEditorBox.style.display = "flex";
                    if (typeof data.hideSneaking === "boolean" && this.hideSneakingCb) {
                        this.hideSneakingCb.checked = data.hideSneaking;
                    }
                    this.renderAdminList();
                } else {
                    authStatus.textContent = "Invalid password";
                    authStatus.style.color = "#ff5555";
                    authStatus.style.display = "block";
                }
            } catch {
                authStatus.textContent = "Connection error";
                authStatus.style.color = "#ff5555";
                authStatus.style.display = "block";
            }
            unlockBtn.textContent = "Unlock";
        });

        authRow.appendChild(passInput);
        authRow.appendChild(unlockBtn);
        this.adminAuthBox.appendChild(authRow);
        this.adminAuthBox.appendChild(authStatus);

        // Unlocked editor
        this.adminEditorBox = document.createElement("div");
        this.adminEditorBox.className = "mc-admin-editor";
        this.adminEditorBox.style.display = "none";

        // Admin topbar: Hide sneaking toggle + small key icon to toggle Change Password
        const topbar = document.createElement("div");
        topbar.className = "mc-admin-topbar";

        const sneakLabel = document.createElement("label");
        sneakLabel.className = "mc-admin-check";
        this.hideSneakingCb = document.createElement("input");
        this.hideSneakingCb.type = "checkbox";
        this.hideSneakingCb.checked = true;
        this.hideSneakingCb.addEventListener("change", async () => {
            const wanted = this.hideSneakingCb.checked;
            try {
                const res = await fetch("api/admin/settings", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "X-Admin-Password": this.adminPassword,
                    },
                    body: JSON.stringify({ hideSneaking: wanted }),
                });
                if (res.ok) {
                    this.adminStatus.textContent = wanted ? "Sneaking players hidden" : "Sneaking players visible";
                    this.adminStatus.style.color = "#55ff55";
                } else {
                    // Refused (wrong password, too many tries...): put the box back so it shows the real setting.
                    this.hideSneakingCb.checked = !wanted;
                    this.adminStatus.textContent = "Setting not saved (refused by the server)";
                    this.adminStatus.style.color = "#ff5555";
                }
            } catch {
                this.hideSneakingCb.checked = !wanted;
                this.adminStatus.textContent = "Failed to save setting";
                this.adminStatus.style.color = "#ff5555";
            }
        });
        sneakLabel.appendChild(this.hideSneakingCb);
        sneakLabel.appendChild(document.createTextNode("Hide sneaking"));

        const keyBtn = document.createElement("button");
        keyBtn.type = "button";
        keyBtn.className = "mc-icon-btn";
        keyBtn.title = "Change admin password";
        keyBtn.setAttribute("aria-label", "Change admin password");
        keyBtn.innerHTML = KEY_ICON_SVG;
        keyBtn.addEventListener("click", () => {
            const visible = this.pwdBox.style.display === "flex";
            this.pwdBox.style.display = visible ? "none" : "flex";
            keyBtn.classList.toggle("active", !visible);
        });

        topbar.appendChild(sneakLabel);
        topbar.appendChild(keyBtn);

        // Collapsible Change Password box
        this.pwdBox = document.createElement("div");
        this.pwdBox.className = "mc-admin-pwd-box";
        this.pwdBox.style.display = "none";

        const pwdRow = document.createElement("div");
        pwdRow.className = "mc-input-row";
        const newPwdInput = document.createElement("input");
        newPwdInput.type = "password";
        newPwdInput.placeholder = "New admin password";
        newPwdInput.className = "mc-input";
        const savePwdBtn = document.createElement("button");
        savePwdBtn.type = "button";
        savePwdBtn.className = "mc-btn mc-btn-compact";
        savePwdBtn.textContent = "Set";
        this.pwdChangeHint = document.createElement("div");
        this.pwdChangeHint.className = "mc-shortcuts-hint";

        savePwdBtn.addEventListener("click", async () => {
            const newPwd = newPwdInput.value.trim();
            if (newPwd.length < 8 || newPwd.length > 128) {
                this.pwdChangeHint.textContent = "Password must be 8-128 characters";
                this.pwdChangeHint.style.color = "#ff5555";
                return;
            }
            if (newPwd.toLowerCase() === "changeme") {
                this.pwdChangeHint.textContent = "This password is not allowed";
                this.pwdChangeHint.style.color = "#ff5555";
                return;
            }
            if (!/^[\x20-\x7E]+$/.test(newPwd)) {
                this.pwdChangeHint.textContent =
                    "Use plain ASCII characters only (no accents, emoji or other alphabets)";
                this.pwdChangeHint.style.color = "#ff5555";
                return;
            }
            try {
                const res = await fetch("api/admin/password", {
                    method: "POST",
                    headers: { "X-Admin-Password": this.adminPassword },
                    body: newPwd,
                });
                if (res.ok) {
                    this.adminPassword = newPwd;
                    newPwdInput.value = "";
                    this.pwdChangeHint.textContent = "Password updated!";
                    this.pwdChangeHint.style.color = "#55ff55";
                    setTimeout(() => {
                        this.pwdBox.style.display = "none";
                        keyBtn.classList.remove("active");
                    }, 1200);
                } else {
                    const err = await res.json().catch(() => ({}));
                    this.pwdChangeHint.textContent = String(err.error || "Failed to update password");
                    this.pwdChangeHint.style.color = "#ff5555";
                }
            } catch {
                this.pwdChangeHint.textContent = "Network error";
                this.pwdChangeHint.style.color = "#ff5555";
            }
        });
        pwdRow.appendChild(newPwdInput);
        pwdRow.appendChild(savePwdBtn);
        this.pwdBox.appendChild(pwdRow);
        this.pwdBox.appendChild(this.pwdChangeHint);

        this.wpInputName = document.createElement("input");
        this.wpInputName.type = "text";
        this.wpInputName.placeholder = "Waypoint name";
        this.wpInputName.className = "mc-input";

        const coordRow = document.createElement("div");
        coordRow.className = "mc-input-row";
        this.wpInputX = document.createElement("input");
        this.wpInputX.type = "number";
        this.wpInputX.placeholder = "X";
        this.wpInputX.className = "mc-input";
        this.wpInputZ = document.createElement("input");
        this.wpInputZ.type = "number";
        this.wpInputZ.placeholder = "Z";
        this.wpInputZ.className = "mc-input";
        coordRow.appendChild(this.wpInputX);
        coordRow.appendChild(this.wpInputZ);

        const styleRow = document.createElement("div");
        styleRow.className = "mc-input-row";
        this.wpIconSelect = document.createElement("select");
        this.wpIconSelect.className = "mc-select";
        WAYPOINT_ICONS.forEach((ic) => {
            const o = document.createElement("option");
            o.value = ic.id;
            o.textContent = ic.label;
            this.wpIconSelect.appendChild(o);
        });
        this.wpColorInput = document.createElement("input");
        this.wpColorInput.type = "color";
        this.wpColorInput.value = "#ffaa00";
        this.wpColorInput.className = "mc-color-input";
        styleRow.appendChild(this.wpIconSelect);
        styleRow.appendChild(this.wpColorInput);

        this.wpDescInput = document.createElement("input");
        this.wpDescInput.type = "text";
        this.wpDescInput.placeholder = "Description (optional)";
        this.wpDescInput.className = "mc-input";

        const btnRow = document.createElement("div");
        btnRow.className = "mc-btn-row";
        this.wpPickBtn = document.createElement("button");
        this.wpPickBtn.type = "button";
        this.wpPickBtn.className = "mc-btn";
        this.wpPickBtn.textContent = "Pick Map";
        this.wpPickBtn.addEventListener("click", () => this.setPickingWaypoint(!this.pickingWaypoint));

        this.wpSaveBtn = document.createElement("button");
        this.wpSaveBtn.type = "button";
        this.wpSaveBtn.className = "mc-btn active";
        this.wpSaveBtn.textContent = "Save Waypoint";
        this.wpSaveBtn.addEventListener("click", () => void this.saveCurrentWaypoint());

        btnRow.appendChild(this.wpPickBtn);
        btnRow.appendChild(this.wpSaveBtn);

        this.adminStatus = document.createElement("div");
        this.adminStatus.className = "mc-shortcuts-hint";

        this.wpConflictBox = document.createElement("div");
        this.wpConflictBox.className = "mc-tool-body";
        this.wpConflictBox.style.display = "none";

        this.adminList = document.createElement("div");
        this.adminList.className = "mc-admin-list";

        // Any user edit of the form starts a draft bound to the current snapshot (if none yet).
        for (const el of [
            this.wpInputName,
            this.wpInputX,
            this.wpInputZ,
            this.wpIconSelect,
            this.wpColorInput,
            this.wpDescInput,
        ]) {
            el.addEventListener("input", () => this.ensureWpDraft());
            el.addEventListener("change", () => this.ensureWpDraft());
        }

        this.adminEditorBox.appendChild(topbar);
        this.adminEditorBox.appendChild(this.pwdBox);
        this.adminEditorBox.appendChild(this.wpInputName);
        this.adminEditorBox.appendChild(coordRow);
        this.adminEditorBox.appendChild(styleRow);
        this.adminEditorBox.appendChild(this.wpDescInput);
        this.adminEditorBox.appendChild(btnRow);
        this.adminEditorBox.appendChild(this.adminStatus);
        this.adminEditorBox.appendChild(this.wpConflictBox);
        this.adminEditorBox.appendChild(this.adminList);

        body.appendChild(this.adminAuthBox);
        body.appendChild(this.adminEditorBox);
        fs.appendChild(body);
        parent.appendChild(fs);
    }

    setPickingWaypoint(active) {
        this.pickingWaypoint = active;
        if (this.wpPickBtn) {
            this.wpPickBtn.classList.toggle("active", active);
            this.wpPickBtn.textContent = active ? "Click map..." : "Pick Map";
        }
        S.map.getContainer().style.cursor = active ? "crosshair" : "";
    }

    beginWpDraft(editingId) {
        this.wpDraft = createDraft(this.shared.items, this.shared.etag, editingId);
        clearConflict(this.wpConflictBox);
        if (this.wpSaveBtn) {
            this.wpSaveBtn.textContent = editingId ? "Update Waypoint" : "Save Waypoint";
        }
    }

    ensureWpDraft() {
        if (!this.wpDraft) {
            this.beginWpDraft(null);
        }
    }

    clearWpForm() {
        this.wpDraft = null;
        this.wpInputName.value = "";
        this.wpDescInput.value = "";
        this.wpSaveBtn.textContent = "Save Waypoint";
        clearConflict(this.wpConflictBox);
    }

    readWpForm() {
        const name = this.wpInputName.value.trim();
        const x = Number(this.wpInputX.value);
        const z = Number(this.wpInputZ.value);
        const world = S.worldList?.curWorld?.name;
        if (
            !name ||
            this.wpInputX.value === "" ||
            this.wpInputZ.value === "" ||
            !Number.isFinite(x) ||
            !Number.isFinite(z) ||
            !world
        ) {
            return null;
        }
        return {
            id: this.wpDraft?.editingId || `wp_${Date.now()}`,
            name,
            world,
            x: Math.floor(x),
            z: Math.floor(z),
            icon: this.wpIconSelect.value,
            color: this.wpColorInput.value,
            description: this.wpDescInput.value.trim(),
            visible: true,
        };
    }

    setAdminStatus(text, color) {
        this.adminStatus.textContent = text;
        this.adminStatus.style.color = color;
    }

    async saveCurrentWaypoint() {
        if (!this.isAdmin || !this.adminPassword) return;
        const wp = this.readWpForm();
        if (!wp) {
            this.setAdminStatus("Enter name, X and Z", "#ff5555");
            return;
        }
        const draft = this.wpDraft;
        if (!draft) {
            this.setAdminStatus("Start an edit first", "#ff5555");
            return;
        }
        const nextList = draft.editingId
            ? draft.baseItems.map((item) => (item.id === draft.editingId ? { ...item, ...wp } : item))
            : [...draft.baseItems, wp];
        const result = await saveVersioned("api/waypoints", nextList, draft.baseEtag, this.adminPassword);
        if (this.wpDraft !== draft) {
            return; // the user started another edit while saving
        }
        if (result.status === "ok") {
            this.shared.items = nextList;
            this.shared.etag = result.etag;
            this.clearWpForm();
            this.setAdminStatus("Saved for all users!", "#55ff55");
            this.shared.render();
            this.renderAdminList();
            return;
        }
        this.setAdminStatus(describeSaveFailure(result), "#ff5555");
        if (result.status === "conflict" || result.status === "no-base") {
            this.showWpConflict(wp);
        }
    }

    showWpConflict(wp) {
        showConflict(this.wpConflictBox, {
            message: "Keep or copy your draft, or restart it on the latest version (nothing is merged automatically).",
            draftJson: () => JSON.stringify(this.readWpForm() || wp, null, 2),
            onRebase: () => void this.rebaseWpDraft(),
            onDiscard: () => this.clearWpForm(),
        });
    }

    // Explicit user action: bind the kept form values to the latest version. The user must review and Save again.
    async rebaseWpDraft() {
        await this.shared.refresh();
        if (!this.shared.etag) {
            this.setAdminStatus("Could not load the latest version", "#ff5555");
            return;
        }
        const oldId = this.wpDraft?.editingId || null;
        const latest = oldId ? this.shared.items.find((item) => item.id === oldId) : null;
        this.beginWpDraft(latest ? oldId : null);
        if (oldId && !latest) {
            this.setAdminStatus("This waypoint was deleted meanwhile: saving will add it as new.", "#ffaa00");
        } else if (latest) {
            this.setAdminStatus(
                `Latest saved: ${latest.name} (${latest.x}, ${latest.z}). Your values are kept: review, then Save.`,
                "#ffaa00",
            );
        } else {
            this.setAdminStatus("Draft moved onto the latest list: review, then Save.", "#ffaa00");
        }
    }

    async deleteWaypoint(id) {
        if (!this.isAdmin || !this.adminPassword) return;
        const baseEtag = this.shared.etag;
        const nextList = this.shared.items.filter((item) => item.id !== id);
        const result = await saveVersioned("api/waypoints", nextList, baseEtag, this.adminPassword);
        if (result.status === "ok") {
            this.shared.items = nextList;
            this.shared.etag = result.etag;
            this.setAdminStatus("Deleted for all users", "#55ff55");
            this.shared.render();
            this.renderAdminList();
            return;
        }
        this.setAdminStatus(
            result.status === "conflict"
                ? "List changed meanwhile: check it and delete again."
                : describeSaveFailure(result),
            "#ff5555",
        );
        if (result.status === "conflict") {
            void this.shared.refresh();
        }
    }

    renderAdminList() {
        if (!this.adminList || !this.isAdmin) return;
        this.adminList.innerHTML = "";
        this.shared.items.forEach((wp) => {
            const row = document.createElement("div");
            row.className = "mc-stat-row";
            const label = document.createElement("span");
            label.textContent = `${wp.name} (${wp.x}, ${wp.z})`;
            label.style.cursor = "pointer";
            label.title = "Click to edit";
            label.addEventListener("click", () => {
                this.beginWpDraft(wp.id);
                this.wpInputName.value = wp.name;
                this.wpInputX.value = String(wp.x);
                this.wpInputZ.value = String(wp.z);
                this.wpIconSelect.value = wp.icon || "star";
                this.wpColorInput.value = wp.color || "#ffaa00";
                this.wpDescInput.value = wp.description || "";
            });
            const delBtn = document.createElement("button");
            delBtn.type = "button";
            delBtn.className = "mc-mini-del";
            delBtn.title = "Delete waypoint";
            delBtn.setAttribute("aria-label", "Delete waypoint");
            delBtn.textContent = "✕";
            delBtn.addEventListener("click", () => {
                if (window.confirm(`Delete the waypoint "${wp.name}" for everyone?`)) {
                    void this.deleteWaypoint(wp.id);
                }
            });
            row.appendChild(label);
            row.appendChild(delBtn);
            this.adminList.appendChild(row);
        });
    }
}
