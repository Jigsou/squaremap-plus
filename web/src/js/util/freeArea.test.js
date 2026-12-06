import { describe, expect, test } from "bun:test";
import { largestFreeRect, rectCenter } from "./freeArea.js";

const view = { left: 0, top: 0, right: 1000, bottom: 600 };

describe("largestFreeRect", () => {
    test("without a cover the whole view is free", () => {
        expect(largestFreeRect(view, [])).toEqual(view);
    });
    test("a menu on the right leaves the left part, whose middle is left of the exact center", () => {
        const menu = { left: 700, top: 54, right: 990, bottom: 500 };
        const free = largestFreeRect(view, [menu]);
        expect(free).toEqual({ left: 0, top: 0, right: 700, bottom: 600 });
        expect(rectCenter(free)).toEqual({ x: 350, y: 300 });
    });
    test("a tall menu that fills the right side still leaves the left", () => {
        const menu = { left: 650, top: 0, right: 1000, bottom: 600 };
        expect(largestFreeRect(view, [menu])).toEqual({ left: 0, top: 0, right: 650, bottom: 600 });
    });
    test("a menu at the top of a narrow phone screen leaves the bigger of left and bottom", () => {
        const phone = { left: 0, top: 0, right: 390, bottom: 844 };
        const menu = { left: 90, top: 50, right: 380, bottom: 700 };
        const free = largestFreeRect(phone, [menu]);
        // left piece 90 x 844 = 75960, bottom piece 390 x 144 = 56160
        expect(free).toEqual({ left: 0, top: 0, right: 90, bottom: 844 });
    });
    test("a menu outside the view or a menu that hides everything changes nothing", () => {
        expect(largestFreeRect(view, [{ left: 2000, top: 0, right: 2100, bottom: 100 }])).toEqual(view);
        expect(largestFreeRect(view, [{ left: -10, top: -10, right: 1010, bottom: 610 }])).toEqual(view);
    });
    test("the first piece wins a tie (left before right)", () => {
        const middle = { left: 400, top: 0, right: 600, bottom: 600 };
        expect(largestFreeRect(view, [middle])).toEqual({ left: 0, top: 0, right: 400, bottom: 600 });
    });
});
