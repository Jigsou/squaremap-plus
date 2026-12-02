import { World } from "./util/World.js";
import { S } from "./Squaremap.js";

function formatWorldName(rawName) {
    if (!rawName) {
        return "World";
    }
    const clean = rawName.includes(":") ? rawName.split(":").pop() : rawName;
    const known = {
        overworld: "Overworld",
        the_nether: "Nether",
        nether: "Nether",
        the_end: "The End",
        end: "The End",
    };
    if (known[clean.toLowerCase()]) {
        return known[clean.toLowerCase()];
    }
    return clean
        .replace(/[_-]+/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());
}

function createWorldIconSvg(type) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    svg.classList.add("mc-world-icon");

    if (type === "nether") {
        svg.innerHTML =
            '<rect width="16" height="16" fill="#3b1212"/>' +
            '<rect x="1" y="1" width="14" height="14" fill="#6e2323"/>' +
            '<rect x="3" y="3" width="4" height="4" fill="#8c3030"/>' +
            '<rect x="9" y="5" width="4" height="3" fill="#4f1818"/>' +
            '<rect x="4" y="10" width="5" height="3" fill="#4f1818"/>' +
            '<rect x="10" y="10" width="3" height="3" fill="#d96b1c"/>';
    } else if (type === "the_end") {
        svg.innerHTML =
            '<rect width="16" height="16" fill="#2c2a1e"/>' +
            '<rect x="1" y="1" width="14" height="14" fill="#d8d49c"/>' +
            '<rect x="3" y="3" width="3" height="3" fill="#bdb87d"/>' +
            '<rect x="9" y="4" width="4" height="3" fill="#bdb87d"/>' +
            '<rect x="4" y="9" width="4" height="4" fill="#bdb87d"/>' +
            '<rect x="10" y="10" width="3" height="3" fill="#9c6ad6"/>';
    } else {
        svg.innerHTML =
            '<rect width="16" height="16" fill="#1b140d"/>' +
            '<rect x="1" y="1" width="14" height="5" fill="#5b9e38"/>' +
            '<rect x="2" y="5" width="3" height="2" fill="#5b9e38"/>' +
            '<rect x="9" y="5" width="4" height="2" fill="#4a852c"/>' +
            '<rect x="1" y="6" width="14" height="9" fill="#7c5536"/>' +
            '<rect x="3" y="8" width="3" height="3" fill="#634229"/>' +
            '<rect x="10" y="10" width="3" height="3" fill="#634229"/>';
    }
    return svg;
}

class WorldList {
    /** @type {Map<string, World>} */
    worlds;
    /** @type {World} */
    curWorld;

    /**
     * @param json {Settings_World[]}
     */
    constructor(json) {
        /** @type {Map<string, World>} */
        const unorderedMap = new Map();
        for (let i = 0; i < json.length; i++) {
            const world = new World(json[i]);
            unorderedMap.set(world.name, world);
        }

        this.worlds = new Map([...unorderedMap].sort((a, b) => a[1].order - b[1].order));

        for (const [name, world] of this.worlds) {
            const link = S.createElement("a", name, this);
            link.onclick = function () {
                const curWorld = this.parent.curWorld;
                if (curWorld.name === name) {
                    S.centerOn(world.spawn.x, world.spawn.z, world.zoom.def);
                    return;
                }
                S.playerList.clearPlayerMarkers();
                this.parent.loadWorld(name, (world) => {
                    S.centerOn(world.spawn.x, world.spawn.z, world.zoom.def);
                });
            };

            link.appendChild(createWorldIconSvg(world.type));
            link.appendChild(S.createTextElement("span", formatWorldName(world.display_name || world.name)));

            S.sidebar.worlds.element.appendChild(link);
        }
    }
    /**
     * @param json {Settings}
     * @param callback {(world: World) => void}
     */
    loadInitialWorld(json, callback) {
        let updateUrl = false;
        let name = S.getUrlParam("world", null);
        if (name != null) {
            const world = this.worlds.get(name);
            if (world == null) {
                updateUrl = true;
                name = null;
            }
        }
        if (name == null) {
            name = json.worlds.sort((a, b) => a.order - b.order)[0].name;
        }
        this.loadWorld(name, (a) => {
            callback(a);
            if (updateUrl) {
                S.updateBrowserUrl(`?world=${this.curWorld.name}`);
            }
        });
    }
    /**
     * @param {string} name
     * @param {(world: World) => void} callback
     */
    loadWorld(name, callback) {
        if (this.curWorld != null) {
            this.curWorld.unload();
        }

        const world = this.worlds.get(name);
        this.curWorld = world;
        world.load(callback);
    }
    /**
     * @param {string} name
     * @param {(world: World) => void} callback
     */
    showWorld(name, callback) {
        if (this.curWorld.name === name) {
            if (callback != null) {
                callback();
            }
            return;
        }
        this.loadWorld(name, () => {
            callback();
            S.updateBrowserUrl(`?world=${this.curWorld.name}`);
        });
    }
}

export { WorldList };
