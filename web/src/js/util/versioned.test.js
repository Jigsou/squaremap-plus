import { describe, expect, test } from "bun:test";
import {
    buildZoneLabel,
    buildZoneTooltip,
    createDraft,
    fetchVersioned,
    isHexColor,
    saveVersioned,
    strongEtag,
    withoutInvalidColors,
} from "./versioned.js";

// Minimal fake DOM: records text content and refuses any HTML parsing.
function fakeDoc() {
    const make = (tag) => {
        const node = {
            tag,
            children: [],
            style: {},
            _text: "",
            set textContent(v) {
                this._text = String(v);
            },
            get textContent() {
                return this._text + this.children.map((c) => c.textContent).join("");
            },
            set innerHTML(_v) {
                throw new Error("innerHTML must not be used for user data");
            },
            appendChild(c) {
                this.children.push(c);
                return c;
            },
        };
        return node;
    };
    return {
        createElement: make,
        createTextNode: (t) => ({ textContent: String(t), children: [] }),
    };
}

const EVIL = '<img src=x onerror="alert(1)">';

describe("zone label rendering", () => {
    test("admin list label keeps the name as plain text", () => {
        const el = buildZoneLabel(fakeDoc(), { name: EVIL, color: "#ff0000" });
        expect(el.textContent).toBe(`■ ${EVIL}`);
        expect(el.children.some((c) => c.tag === "img")).toBe(false);
    });
    test("map tooltip keeps the name as plain text", () => {
        expect(buildZoneTooltip(fakeDoc(), { name: EVIL }).textContent).toBe(EVIL);
        expect(buildZoneTooltip(fakeDoc(), {}).textContent).toBe("Zone");
    });
});

describe("drafts", () => {
    test("draft is a deep copy of its starting snapshot", () => {
        const list = [{ id: "a", points: [[0, 0]] }];
        const d = createDraft(list, '"v1"', "a");
        list[0].points[0][0] = 99;
        expect(d.baseItems[0].points[0][0]).toBe(0);
        expect(d.baseEtag).toBe('"v1"');
    });
    test("save without a starting version is blocked and never hits the network", async () => {
        let called = false;
        globalThis.fetch = async () => {
            called = true;
            return new Response("{}");
        };
        expect((await saveVersioned("api/zones", [], null, "pw")).status).toBe("no-base");
        expect(called).toBe(false);
    });
    test("save sends exactly the draft version in If-Match and reports 412 as conflict", async () => {
        let sent = null;
        globalThis.fetch = async (_url, init) => {
            sent = init.headers["If-Match"];
            return new Response('{"ok":false}', { status: 412 });
        };
        expect((await saveVersioned("api/zones", [], '"v1"', "pw")).status).toBe("conflict");
        expect(sent).toBe('"v1"');
    });
});

describe("weak ETags added by a proxy (Cloudflare, gzip)", () => {
    test("strongEtag removes the W/ prefix and refuses unquoted values", () => {
        expect(strongEtag('"abc"')).toBe('"abc"');
        expect(strongEtag('W/"abc"')).toBe('"abc"');
        expect(strongEtag("abc")).toBe(null);
        expect(strongEtag(null)).toBe(null);
    });
    test("a weak ETag received on load can still be used to save", async () => {
        globalThis.fetch = async () => new Response("[]", { status: 200, headers: { ETag: 'W/"v1"' } });
        const snap = await fetchVersioned("api/waypoints");
        expect(snap.etag).toBe('"v1"');
    });
    test("after a save, the version from the JSON body wins over a weakened header", async () => {
        globalThis.fetch = async () =>
            new Response('{"ok":true,"etag":"\\"v2\\""}', { status: 200, headers: { ETag: 'W/"v2"' } });
        const res = await saveVersioned("api/waypoints", [], '"v1"', "pw");
        expect(res).toEqual({ status: "ok", etag: '"v2"' });
    });
});

describe("colors the server would refuse", () => {
    test("isHexColor follows the server rule (3, 4, 6 or 8 digits)", () => {
        for (const ok of ["#fff", "#ffaa", "#ffaa00", "#ffaa00cc"]) expect(isHexColor(ok)).toBe(true);
        for (const bad of ["red", "#ff", "#fffff", "#fffffff", "#ggg", "url(x)", "", null, 5]) {
            expect(isHexColor(bad)).toBe(false);
        }
    });
    test("an invalid old color is removed, valid and empty colors are kept, the input is untouched", () => {
        const list = [{ id: "a", color: "red" }, { id: "b", color: "#ffaa00" }, { id: "c", color: "" }, { id: "d" }];
        const out = withoutInvalidColors(list);
        expect(out).toEqual([{ id: "a" }, { id: "b", color: "#ffaa00" }, { id: "c", color: "" }, { id: "d" }]);
        expect(list[0].color).toBe("red");
    });
    test("saving sends the list without the invalid color", async () => {
        let sent = null;
        globalThis.fetch = async (_url, init) => {
            sent = init.body;
            return new Response('{"ok":true,"etag":"\\"v2\\""}', { status: 200 });
        };
        await saveVersioned("api/waypoints", [{ id: "a", color: "red" }], '"v1"', "pw");
        expect(JSON.parse(sent)).toEqual([{ id: "a" }]);
    });
});
