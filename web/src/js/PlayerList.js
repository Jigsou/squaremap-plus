import { Player, nameplateDirection } from "./util/Player.js";
import { S } from "./Squaremap.js";
import { fetchJSON } from "./util/fetch.ts";
import { largestFreeRect, rectCenter } from "./util/freeArea.js";

/** @typedef {import("./types.ts").PlayersData} PlayersData */

class PlayerList {
    /** @type {Map<string, Player>} */
    players;
    /** @type {Map} */
    markers;
    /** @type {string | null} */
    following;
    /** @type {boolean} */
    firstTick;
    /** @type {boolean} */
    isZooming;
    /** @type {string} */
    label;
    /** @type {PlayersData | null} */
    jsonCache;
    /** @type {boolean} */
    recenterQueued;

    /**
     * @param {Settings_UI_Sidebar} json
     */
    constructor(json) {
        this.players = new Map();
        this.markers = new Map();
        this.jsonCache = null;
        this.following = null;
        this.firstTick = true;
        this.isZooming = false;
        this.recenterQueued = false;
        this.label = json.player_list_label;
        S.map.createPane("nameplate").style.zIndex = 1000;
        // Leaflet picks the side of a label ("auto") only when it is placed, so place it again after the view moved
        // or the screen changed (a phone turned sideways, a window resized)
        S.map.on("moveend zoomend resize", () => {
            const direction = nameplateDirection();
            for (const player of this.players.values()) {
                if (direction === "auto" || player.tooltip.options.direction !== direction) {
                    player.tooltip.options.direction = direction;
                    player.tooltip.update();
                }
            }
        });

        S.map.on("zoomstart", () => {
            this.isZooming = true;
        });
        S.map.on("zoomend", () => {
            this.isZooming = false;
            if (this.following != null) {
                const player = this.players.get(this.following);
                if (player != null) {
                    this.panToPlayer(player, false);
                }
            }
            this.updateOverlapCompact();
        });
        S.map.on("moveend", () => {
            this.updateOverlapCompact();
        });
        S.map.on("dragstart", () => {
            if (this.following != null) {
                this.followPlayerMarker(null);
            }
        });
        window.addEventListener("resize", () => this.recenterFollowed());
    }
    updateOverlapCompact() {
        const autoCompact = S.sidebar?.autoCompactOverlap ?? true;
        const visible = [];
        for (const player of this.players.values()) {
            if (player.marker != null) {
                visible.push({
                    player,
                    pt: S.map.latLngToContainerPoint(player.marker.getLatLng()),
                });
            }
        }
        if (!autoCompact || visible.length < 2) {
            visible.forEach(({ player }) => player.setOverlapCompact(false));
            return;
        }
        const overlapping = new Set();
        for (let i = 0; i < visible.length; i++) {
            for (let j = i + 1; j < visible.length; j++) {
                const dx = Math.abs(visible[i].pt.x - visible[j].pt.x);
                const dy = Math.abs(visible[i].pt.y - visible[j].pt.y);
                if (dx < 120 && dy < 48) {
                    overlapping.add(visible[i].player.uuid);
                    overlapping.add(visible[j].player.uuid);
                }
            }
        }
        visible.forEach(({ player }) => {
            player.setOverlapCompact(overlapping.has(player.uuid));
        });
    }
    clearAllTrails() {
        for (const player of this.players.values()) {
            player.clearTrail();
        }
    }
    tick() {
        const update = () => {
            this.updatePlayerList(this.jsonCache.players);
            const title = `${this.label}`
                .replace(/{cur}/g, this.jsonCache.players.length)
                .replace(/{max}/g, this.jsonCache.max == null ? "???" : this.jsonCache.max);
            if (S.sidebar.players.legend.innerHTML !== title) {
                S.sidebar.players.legend.innerHTML = title;
            }
        };
        const fetchPlayers = (callback) => {
            void fetchJSON("tiles/players.json").then(
                /** @param {PlayersData | null} json */
                (json) => {
                    if (json === null) {
                        return;
                    }
                    this.jsonCache = json;
                    callback();
                },
            );
        };

        if (S.tick_count % S.worldList.curWorld.player_tracker.update_interval === 0) {
            if (S.staticMode) {
                if (this.jsonCache === null) {
                    fetchPlayers(() => update());
                } else {
                    update();
                }
            } else {
                fetchPlayers(() => update());
            }
        }
    }
    /**
     * @param {string} uuid
     */
    showPlayer(uuid) {
        const player = this.players.get(uuid);
        if (player == null || !S.worldList.worlds.has(player.world)) {
            return false;
        }
        S.worldList.showWorld(player.world, () => this.panToPlayer(player, true));
        return true;
    }
    /**
     * @param {Player} player
     * @param {boolean} [animate=true]
     */
    panToPlayer(player, animate = true) {
        if (this.isZooming || S.worldList.curWorld?.name !== player.world || player.position == null) {
            return;
        }
        const wanted = this.focusPoint();
        const now = S.map.latLngToContainerPoint(S.toLatLng(player.position.x, player.position.z));
        const dx = now.x - wanted.x;
        const dy = now.y - wanted.y;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) {
            return;
        }
        S.map.panBy([dx, dy], { animate, duration: 0.2, noMoveStart: true });
    }
    /**
     * Where a followed player should be on the map (in map pixels): the middle of the largest part of the map
     * that the menu does not cover. With no menu open this is the exact center of the map.
     */
    focusPoint() {
        const size = S.map.getSize();
        const view = { left: 0, top: 0, right: size.x, bottom: size.y };
        const covers = [];
        const menu = S.sidebar?.sidebar;
        if (menu != null && menu.classList.contains("show")) {
            const origin = S.map.getContainer().getBoundingClientRect();
            const r = menu.getBoundingClientRect();
            covers.push({
                left: r.left - origin.left,
                top: r.top - origin.top,
                right: r.right - origin.left,
                bottom: r.bottom - origin.top,
            });
        }
        return rectCenter(largestFreeRect(view, covers));
    }
    /** Moves the view again to the followed player, for example after the menu opened or closed. */
    recenterFollowed() {
        if (this.following == null || this.recenterQueued) {
            return;
        }
        this.recenterQueued = true;
        // Next frame: the menu has finished changing its size by then.
        requestAnimationFrame(() => {
            this.recenterQueued = false;
            const player = this.following == null ? null : this.players.get(this.following);
            if (player != null) {
                this.panToPlayer(player, true);
            }
        });
    }
    /**
     * @param {Player} player
     */
    addToList(player) {
        const head = document.createElement("img");
        head.classList.add("head");
        head.alt = player.name;
        head.src = player.getHeadUrl();
        head.onerror = () => {
            head.onerror = null;
            head.src = player.getFallbackHeadUrl();
        };

        const span = document.createElement("span");
        span.className = "mc-player-name";
        span.innerHTML = player.getDisplayHtml();

        const meta = document.createElement("span");
        meta.className = "mc-player-meta";
        meta.textContent = player.formatSidebarMeta();

        const link = S.createElement("a", player.uuid, this);
        link.onclick = function (e) {
            e.stopPropagation();
            if (this.parent.following === this.id) {
                this.parent.followPlayerMarker(null);
                return;
            }
            if (this.parent.showPlayer(this.id)) {
                this.parent.followPlayerMarker(this.id);
                if (window.innerWidth <= 768) {
                    document.getElementById("sidebar")?.classList.remove("show");
                }
            }
        };
        link.appendChild(head);
        link.appendChild(span);
        link.appendChild(meta);
        const fieldset = S.sidebar.players.element;
        fieldset.appendChild(link);
        Array.from(fieldset.getElementsByTagName("a"))
            .sort((a, b) => {
                return plain(a.getElementsByTagName("span")[0]).localeCompare(plain(b.getElementsByTagName("span")[0]));
            })
            .forEach((link) => fieldset.appendChild(link));
    }
    /**
     * @param {Player} player
     */
    removeFromList(player) {
        const link = document.getElementById(player.uuid);
        if (link != null) {
            link.remove();
        }
        if (this.following === player.uuid) {
            this.followPlayerMarker(null);
        }
        this.players.delete(player.uuid);
        player.removeMarker();
    }
    /**
     * @param {PlayerData[]} players
     */
    updatePlayerList(players) {
        const playersToRemove = Array.from(this.players.keys());

        let needsSort = false;

        for (let i = 0; i < players.length; i++) {
            let player = this.players.get(players[i].uuid);
            if (player == null) {
                player = new Player(players[i]);
                this.players.set(player.uuid, player);
                this.addToList(player);
            } else {
                const oldDisplayName = player.displayName;
                player.update(players[i]);
                if (oldDisplayName !== player.displayName) {
                    needsSort = true;
                    document.getElementById(player.uuid).getElementsByTagName("span")[0].innerHTML =
                        player.getDisplayHtml();
                }
            }
            playersToRemove.remove(players[i].uuid);
        }

        for (let i = 0; i < playersToRemove.length; i++) {
            const player = this.players.get(playersToRemove[i]);
            this.removeFromList(player);
        }

        if (needsSort) {
            const fieldset = S.sidebar.players.element;
            Array.from(fieldset.getElementsByTagName("a"))
                .sort((a, b) => {
                    return plain(a.getElementsByTagName("span")[0]).localeCompare(
                        plain(b.getElementsByTagName("span")[0]),
                    );
                })
                .forEach((link) => fieldset.appendChild(link));
        }

        if (this.firstTick) {
            this.firstTick = false;

            const follow = S.getUrlParam("uuid", null);
            if (follow != null && this.players.get(follow) != null) {
                this.followPlayerMarker(follow);
            }
        }

        if (this.following != null && !this.isZooming) {
            const player = this.players.get(this.following);
            if (player != null && S.worldList.curWorld != null && S.worldList.worlds.has(player.world)) {
                if (player.world !== S.worldList.curWorld.name) {
                    S.worldList.showWorld(player.world, () => this.panToPlayer(player, true));
                } else {
                    this.panToPlayer(player, true);
                }
            }
        }

        this.updateOverlapCompact();
    }
    clearPlayerMarkers() {
        const playersToRemove = Array.from(this.players.keys());
        for (let i = 0; i < playersToRemove.length; i++) {
            const player = this.players.get(playersToRemove[i]);
            player.removeMarker();
        }
        this.markers.clear();
    }
    /**
     * @param {string | null} uuid
     */
    followPlayerMarker(uuid) {
        if (this.following !== null && this.following !== uuid) {
            document.getElementById(this.following)?.classList.remove("following");
        }
        this.following = uuid;
        if (this.following != null) {
            document.getElementById(this.following)?.classList.add("following");
        }
    }
}

/**
 * @param {HTMLElement} element
 */
function plain(element) {
    return element.textContent || element.innerText || "";
}

export { PlayerList };
