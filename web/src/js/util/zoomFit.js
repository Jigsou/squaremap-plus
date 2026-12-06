/**
 * The largest whole zoom level at which a rectangle of `boundsW` x `boundsH` pixels (measured at
 * `currentZoom`) still fits inside a `viewW` x `viewH` view. Returns NaN when a size is not usable.
 *
 * Leaflet's own getBoundsZoom cannot be used here: it never answers lower than the map's current
 * minimum zoom, so a limit that was once too high could never come back down.
 *
 * @param {number} currentZoom
 * @param {number} viewW
 * @param {number} viewH
 * @param {number} boundsW
 * @param {number} boundsH
 */
export function fitZoomFloor(currentZoom, viewW, viewH, boundsW, boundsH) {
    if (![currentZoom, viewW, viewH, boundsW, boundsH].every(Number.isFinite)) {
        return Number.NaN;
    }
    if (viewW <= 0 || viewH <= 0 || boundsW <= 0 || boundsH <= 0) {
        return Number.NaN;
    }
    return Math.floor(currentZoom + Math.log2(Math.min(viewW / boundsW, viewH / boundsH)));
}

/**
 * The lowest zoom level the map may go to when a rectangle (the world border) is known: the level where the
 * whole rectangle fits in the view, minus `slack` levels so it is never glued to the screen edges.
 * Never below `floor` (the lowest level the tiles offer) and never above `ceiling` (the highest zoom level).
 * Returns NaN when a size is not usable, so that nothing is changed.
 *
 * @param {number} currentZoom
 * @param {number} viewW
 * @param {number} viewH
 * @param {number} boundsW  measured at `currentZoom`
 * @param {number} boundsH  measured at `currentZoom`
 * @param {{ floor: number, ceiling: number, slack: number }} limits
 */
export function lowestZoom(currentZoom, viewW, viewH, boundsW, boundsH, { floor, ceiling, slack }) {
    const fit = fitZoomFloor(currentZoom, viewW, viewH, boundsW, boundsH);
    if (!Number.isFinite(fit)) {
        return Number.NaN;
    }
    return Math.max(floor, Math.min(ceiling, fit - slack));
}
