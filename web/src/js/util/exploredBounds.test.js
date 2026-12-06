import { describe, expect, test } from "bun:test";
import { extendRect, padRect, sameRect, tileBlockRect } from "./exploredBounds.js";

describe("tileBlockRect", () => {
    test("a tile at the highest zoom is one 512 block region", () => {
        expect(tileBlockRect(0, 0, 3, 3)).toEqual({ minX: 0, minZ: 0, maxX: 512, maxZ: 512 });
        expect(tileBlockRect(-1, 2, 3, 3)).toEqual({ minX: -512, minZ: 1024, maxX: 0, maxZ: 1536 });
    });
    test("each zoom level below doubles the size of a tile", () => {
        expect(tileBlockRect(1, 0, 2, 3)).toEqual({ minX: 1024, minZ: 0, maxX: 2048, maxZ: 1024 });
        expect(tileBlockRect(1, 1, 0, 3)).toEqual({ minX: 4096, minZ: 4096, maxX: 8192, maxZ: 8192 });
    });
});

describe("extendRect", () => {
    test("nothing known yet: the first tile is the area", () => {
        const first = { minX: 0, minZ: 0, maxX: 512, maxZ: 512 };
        const result = extendRect(null, first);
        expect(result).toEqual(first);
        expect(result).not.toBe(first);
    });
    test("grows to hold both", () => {
        const a = { minX: 0, minZ: 0, maxX: 512, maxZ: 512 };
        const b = { minX: -512, minZ: 1024, maxX: 0, maxZ: 1536 };
        expect(extendRect(a, b)).toEqual({ minX: -512, minZ: 0, maxX: 512, maxZ: 1536 });
    });
    test("a tile that is already inside changes nothing", () => {
        const a = { minX: 0, minZ: 0, maxX: 4096, maxZ: 4096 };
        expect(extendRect(a, { minX: 512, minZ: 512, maxX: 1024, maxZ: 1024 })).toEqual(a);
    });
});

describe("padRect", () => {
    test("grows every side by the margin", () => {
        const rect = { minX: 0, minZ: 100, maxX: 1000, maxZ: 400 };
        expect(padRect(rect, 256)).toEqual({ minX: -256, minZ: -156, maxX: 1256, maxZ: 656 });
    });
    test("does not change the original", () => {
        const rect = { minX: 0, minZ: 0, maxX: 10, maxZ: 10 };
        padRect(rect, 5);
        expect(rect).toEqual({ minX: 0, minZ: 0, maxX: 10, maxZ: 10 });
    });
    test("a long thin area (10:1) keeps its shape", () => {
        const strip = { minX: 0, minZ: 0, maxX: 10_000, maxZ: 1000 };
        expect(padRect(strip, 1024)).toEqual({ minX: -1024, minZ: -1024, maxX: 11_024, maxZ: 2024 });
    });
});

describe("sameRect", () => {
    test("compares the four sides, and handles null", () => {
        const a = { minX: 0, minZ: 0, maxX: 1, maxZ: 1 };
        expect(sameRect(a, { ...a })).toBe(true);
        expect(sameRect(a, { ...a, maxZ: 2 })).toBe(false);
        expect(sameRect(null, null)).toBe(true);
        expect(sameRect(a, null)).toBe(false);
        expect(sameRect(null, a)).toBe(false);
    });
});
