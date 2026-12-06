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
