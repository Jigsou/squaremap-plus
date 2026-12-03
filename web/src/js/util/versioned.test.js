import { describe, expect, test } from "bun:test";
import { buildZoneLabel, buildZoneTooltip, createDraft, saveVersioned } from "./versioned.js";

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
