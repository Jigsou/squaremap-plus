import { describe, expect, test } from "bun:test";
import { fitZoomFloor, lowestZoom } from "./zoomFit.js";

describe("fitZoomFloor", () => {
    test("a rectangle exactly as big as the view fits at the current zoom", () => {
        expect(fitZoomFloor(3, 400, 800, 400, 800)).toBe(3);
    });
    test("each time the rectangle is twice as big the answer is one level lower", () => {
        expect(fitZoomFloor(3, 400, 800, 800, 1600)).toBe(2);
        expect(fitZoomFloor(3, 400, 800, 1600, 3200)).toBe(1);
    });
    test("the limit does not depend on a previous minimum: a huge border answers far below 0", () => {
        expect(fitZoomFloor(3, 400, 800, 400 * 64, 800 * 64)).toBe(-3);
    });
    test("a small border allows only zoomed in levels, rounded down so the whole border stays visible", () => {
        expect(fitZoomFloor(0, 400, 800, 100, 100)).toBe(2);
        expect(fitZoomFloor(0, 400, 800, 300, 300)).toBe(0);
    });
    test("the narrow side decides (a portrait phone)", () => {
        expect(fitZoomFloor(2, 390, 844, 3000, 3000)).toBe(-1);
    });
    test("unusable sizes give NaN so that nothing is changed", () => {
        expect(fitZoomFloor(2, 0, 800, 100, 100)).toBeNaN();
        expect(fitZoomFloor(2, 400, 800, 0, 100)).toBeNaN();
        expect(fitZoomFloor(Number.NaN, 400, 800, 100, 100)).toBeNaN();
    });
});

describe("lowestZoom", () => {
    const limits = { floor: -3, ceiling: 5, slack: 1 };
    test("a huge border (the default overworld one) never raises the limit above the lowest tile level", () => {
        expect(lowestZoom(5, 390, 844, 60_000_000 * 4, 60_000_000 * 4, limits)).toBe(-3);
    });
    test("a world that is bigger than the view at level 0 can still be zoomed out below 0", () => {
        // a 20000 block wide world at 1/8 px per block is 2500 px wide: it fits a 390 px phone at level -3
        expect(lowestZoom(0, 390, 844, 2500, 2500, limits)).toBe(-3);
        // 400 px wide on a 390 px phone: fits at level -1, one more level of margin gives -2
        expect(lowestZoom(0, 390, 844, 400, 400, limits)).toBe(-2);
    });
    test("a small border keeps one extra level of margin", () => {
        expect(fitZoomFloor(2, 400, 800, 300, 300)).toBe(2);
        expect(lowestZoom(2, 400, 800, 300, 300, limits)).toBe(1);
    });
    test("the limit never goes above the highest zoom level", () => {
        expect(lowestZoom(0, 400, 800, 1, 1, limits)).toBe(5);
    });
    test("unusable sizes give NaN so that nothing is changed", () => {
        expect(lowestZoom(0, 0, 800, 100, 100, limits)).toBeNaN();
    });
});
