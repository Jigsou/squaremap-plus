/**
 * @typedef {{left: number, top: number, right: number, bottom: number}} Rect
 */

/** @param {Rect} r */
function area(r) {
    return Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top);
}

/**
 * The largest rectangle of `view` that the `covers` (menus, panels) do not hide.
 * For each cover, the view is cut into what lies left, right, above and below it, and the biggest piece is
 * kept (the first one on a tie: left, right, above, below). A cover that hides the whole view is ignored.
 *
 * @param {Rect} view
 * @param {Rect[]} covers
 * @returns {Rect}
 */
export function largestFreeRect(view, covers) {
    let best = view;
    for (const c of covers) {
        const left = Math.max(c.left, best.left);
        const top = Math.max(c.top, best.top);
        const right = Math.min(c.right, best.right);
        const bottom = Math.min(c.bottom, best.bottom);
        if (right <= left || bottom <= top) {
            continue; // does not touch the free part
        }
        /** @type {Rect[]} */
        const pieces = [
            { left: best.left, top: best.top, right: left, bottom: best.bottom },
            { left: right, top: best.top, right: best.right, bottom: best.bottom },
            { left: best.left, top: best.top, right: best.right, bottom: top },
            { left: best.left, top: bottom, right: best.right, bottom: best.bottom },
        ].filter((p) => area(p) > 0);
        if (pieces.length === 0) {
            continue; // covers everything: keep what we have
        }
        best = pieces.reduce((a, b) => (area(b) > area(a) ? b : a));
    }
    return best;
}

/** @param {Rect} r */
export function rectCenter(r) {
    return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
}
