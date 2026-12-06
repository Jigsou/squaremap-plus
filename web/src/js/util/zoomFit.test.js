import { describe, expect, test } from "bun:test";
import { fitZoomFloor } from "./zoomFit.js";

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
