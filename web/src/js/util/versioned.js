// Optimistic concurrency helpers for shared admin lists (waypoints, zones).
//
// A draft is bound to the exact list snapshot + ETag that existed when the edit started.
// Background refreshes never modify a draft. Saving sends the draft's own ETag in If-Match;
// the server refuses the write (412) if someone else saved in between.

/**
 * Returns the ETag as the server wrote it (quoted, "strong") or null. A proxy such as Cloudflare
 * may turn it into a weak one (W/"...") when it compresses the response; the server compares the
 * exact strong value, so the W/ prefix is removed here.
 *
 * @param {string | null | undefined} raw
 * @returns {string | null}
 */
export function strongEtag(raw) {
    if (!raw) {
        return null;
    }
    const value = raw.trim().replace(/^W\//, "");
    return value.startsWith('"') ? value : null;
}

// The same rule as the server: #rgb, #rgba, #rrggbb or #rrggbbaa.
const HEX_COLOR = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/** @param {unknown} value */
export function isHexColor(value) {
    return typeof value === "string" && HEX_COLOR.test(value);
}

/**
 * The server refuses a whole list when one color is not a hex color. An old entry with a color such as
 * "red" would block every later save, so such a color is removed (the map then draws the default color).
 * Empty colors and valid hex colors are kept. The given list is not modified.
 *
 * @param {any[]} items
 */
export function withoutInvalidColors(items) {
    return items.map((item) => {
        if (item && typeof item === "object" && "color" in item && item.color !== "" && !isHexColor(item.color)) {
            const { color: _removed, ...rest } = item;
            return rest;
        }
        return item;
    });
}

/**
 * @param {string} url
 * @returns {Promise<{items: any[], etag: string | null} | null>}
 */
export async function fetchVersioned(url) {
    try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) {
            return null;
        }
        const etag = res.headers.get("ETag");
        const data = await res.json();
        if (!Array.isArray(data)) {
            return null;
        }
        return { items: data, etag: strongEtag(etag) };
    } catch {
        return null;
    }
}

/** Creates a draft bound to a snapshot. `baseEtag` may be null: such a draft can never be saved. */
export function createDraft(items, etag, editingId = null) {
    return {
        baseItems: structuredClone(items ?? []),
        baseEtag: etag ?? null,
        editingId,
    };
}

/**
 * Saves `items` only if the server still holds `baseEtag`. Never retries.
 *
 * @returns {Promise<{status: "ok", etag: string} | {status: "no-base" | "conflict" | "precondition-required" | "unauthorized" | "network"} | {status: "error", message: string}>}
 */
export async function saveVersioned(url, items, baseEtag, password) {
    if (!baseEtag) {
        return { status: "no-base" };
    }
    let res;
    try {
        res = await fetch(url, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-Admin-Password": password || "",
                "If-Match": baseEtag,
            },
            body: JSON.stringify(withoutInvalidColors(items)),
        });
    } catch {
        return { status: "network" };
    }
    const body = await res.json().catch(() => ({}));
    if (res.ok) {
        // The version in the JSON body is exactly what the server wrote; a proxy cannot change it.
        const etag = strongEtag(body.etag) || strongEtag(res.headers.get("ETag"));
        return etag ? { status: "ok", etag } : { status: "error", message: "Server did not return a version" };
    }
    if (res.status === 412) return { status: "conflict" };
    if (res.status === 428) return { status: "precondition-required" };
    if (res.status === 401 || res.status === 429) return { status: "unauthorized" };
    return { status: "error", message: String(body.error || `HTTP ${res.status}`) };
}

/** Human-readable message for a failed save. */
export function describeSaveFailure(result) {
    switch (result.status) {
        case "no-base":
            return "Save blocked: this draft was started before the list was loaded.";
        case "conflict":
            return "Save refused: someone else saved changes after you started. Your draft is kept.";
        case "precondition-required":
            return "Save refused: missing version (reload the page).";
        case "unauthorized":
            return "Save failed (unauthorized)";
        case "network":
            return "Network error";
        default:
            return result.message || "Save failed";
    }
}

/**
 * Shows the keep/copy/restart choices for a refused draft. Nothing is retried automatically.
 *
 * @param {HTMLElement} container
 * @param {{ message: string, draftJson: () => string, onRebase: () => void, onDiscard: () => void }} opts
 */
export function showConflict(container, opts) {
    container.replaceChildren();
    container.style.display = "flex";
    const msg = document.createElement("div");
    msg.className = "mc-shortcuts-hint";
    msg.style.color = "#ffaa00";
    msg.textContent = opts.message;
    const row = document.createElement("div");
    row.className = "mc-btn-row";
    const mk = (label, title, fn) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "mc-btn mc-btn-compact";
        b.textContent = label;
        b.title = title;
        b.addEventListener("click", fn);
        row.appendChild(b);
    };
    const out = document.createElement("textarea");
    out.className = "mc-input";
    out.readOnly = true;
    out.rows = 3;
    out.style.display = "none";
    mk("Copy draft", "Copy your draft as JSON", () => {
        const json = opts.draftJson();
        out.value = json;
        out.style.display = "block";
        out.select();
        void navigator.clipboard?.writeText(json).catch(() => {});
    });
    mk("Restart on latest", "Load the latest version and keep your form values to review", () => opts.onRebase());
    mk("Discard", "Throw away your draft", () => opts.onDiscard());
    container.append(msg, row, out);
}

export function clearConflict(container) {
    if (container) {
        container.replaceChildren();
        container.style.display = "none";
    }
}

/** Builds a zone label (color square + name) using text nodes only — never HTML. */
export function buildZoneLabel(doc, zone) {
    const wrap = doc.createElement("span");
    const square = doc.createElement("span");
    square.textContent = "■";
    square.style.color = typeof zone?.color === "string" ? zone.color : "#55aa55";
    wrap.appendChild(square);
    wrap.appendChild(doc.createTextNode(` ${zone?.name ?? ""}`));
    return wrap;
}

/** Tooltip content for a zone as a DOM node, so Leaflet never parses the name as HTML. */
export function buildZoneTooltip(doc, zone) {
    const el = doc.createElement("span");
    el.textContent = zone?.name || "Zone";
    return el;
}
