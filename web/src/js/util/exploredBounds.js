/**
 * @typedef {{ minX: number, minZ: number, maxX: number, maxZ: number }} Rect  in blocks
 */

// Size in pixels of one map tile (the same value as in LayerControl).
export const TILE_SIZE = 512;

/**
 * The part of the world covered by one tile, in blocks. A tile at zoom `maxZoom` is one region (512 blocks), and
 * every zoom level below doubles its size.
 *
 * @param {number} x  tile column
 * @param {number} y  tile row (grows toward +Z)
 * @param {number} z  zoom level of the tile (0 to `maxZoom`)
 * @param {number} maxZoom  highest zoom level of the world's tiles
 * @returns {Rect}
 */
export function tileBlockRect(x, y, z, maxZoom) {
    const size = TILE_SIZE * 2 ** (maxZoom - z);
    return { minX: x * size, minZ: y * size, maxX: (x + 1) * size, maxZ: (y + 1) * size };
}

/**
 * The smallest rectangle that holds both. `a` may be null (nothing known yet).
 *
 * @param {Rect | null} a
 * @param {Rect} b
 * @returns {Rect}
 */
export function extendRect(a, b) {
    if (a === null) {
        return { ...b };
    }
    return {
        minX: Math.min(a.minX, b.minX),
        minZ: Math.min(a.minZ, b.minZ),
        maxX: Math.max(a.maxX, b.maxX),
        maxZ: Math.max(a.maxZ, b.maxZ),
    };
}

/**
 * The same rectangle, `margin` blocks bigger on every side.
 *
 * @param {Rect} rect
 * @param {number} margin  in blocks
 * @returns {Rect}
 */
export function padRect(rect, margin) {
    return {
        minX: rect.minX - margin,
        minZ: rect.minZ - margin,
        maxX: rect.maxX + margin,
        maxZ: rect.maxZ + margin,
    };
}

/**
 * @param {Rect | null} a
 * @param {Rect | null} b
 * @returns {boolean}
 */
export function sameRect(a, b) {
    if (a === null || b === null) {
        return a === b;
    }
    return a.minX === b.minX && a.minZ === b.minZ && a.maxX === b.maxX && a.maxZ === b.maxZ;
}
