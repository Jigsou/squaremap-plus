import { S } from "../Squaremap.js";
import L from "leaflet";

const AFK_THRESHOLD_MS = 5 * 60 * 1000;
const MAX_TRAIL_POINTS = 120;
const TELEPORT_SNAP_BLOCKS = 128;
const MOVE_ANIM_DURATION_MS = 220;

function formatSessionDuration(seconds) {
    if (seconds == null || seconds < 0) {
        return "";
    }
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    if (hrs > 0) {
        return `${hrs}h${String(mins).padStart(2, "0")}m`;
    }
    if (mins > 0) {
        return `${mins}m`;
    }
    return `${seconds}s`;
}

function shortestAngleDiff(fromDeg, toDeg) {
    return ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
}

/**
 * On a phone the label flips to the left of the player on the right half of the screen, so it stays visible.
 * Same condition as the mobile rules of styles.css.
 *
 * @returns {"auto" | "right"}
 */
function nameplateDirection() {
    return window.matchMedia("(max-width: 768px), (pointer: coarse)").matches ? "auto" : "right";
}

class Player {
    /** @type {string} */
    name;
    /** @type {string} */
    uuid;
    /** @type {string} */
    world;
    /** @type {string} */
    displayName;
    /** @type {{x: number, z: number, yaw: number} | null} */
    position;
    /** @type {number | undefined} */
    armor;
    /** @type {number | undefined} */
    health;
    /** @type {number | undefined} */
    ping;
    /** @type {number | undefined} */
    sessionSeconds;
    /** @type {number | undefined} */
    xpLevel;
    /** @type {string | undefined} */
    biome;
    /** @type {string | undefined} */
    dimension;
    /** @type {L.Tooltip} */
    tooltip;
    /** @type {L.Marker | null} */
    marker;
    /** @type {number} */
    lastMoveTime;
    /** @type {boolean} */
    isAfk;
    /** @type {L.LatLng[]} */
    trailPoints;
    /** @type {L.Polyline | null} */
    trailLine;
    /** @type {number | null} */
    moveAnimFrame;

    /**
     * @param {PlayerData} json
     */
    constructor(json) {
        this.name = json.name;
        this.uuid = json.uuid;
        this.world = json.world;
        this.displayName = json.display_name !== undefined ? json.display_name : json.name;
        this.lastMoveTime = Date.now();
        this.isAfk = false;
        this.trailPoints = [];
        this.trailLine = null;
        this.moveAnimFrame = null;
        this.updatePosition(json);
        this.armor = json.armor;
        this.health = json.health;
        this.ping = json.ping;
        this.sessionSeconds = json.session_seconds;
        this.xpLevel = json.xp_level;
        this.biome = json.biome;
        this.dimension = json.dimension;
        this.tooltip = L.tooltip({
            permanent: true,
            direction: nameplateDirection(),
            offset: [10, 0],
            pane: "nameplate",
            content: this.makeNameplateContent(json),
        });
        this.marker = null;
        this.syncMarker(json);
    }
    getDisplayHtml() {
        return this.isAfk ? `${this.displayName} <span class="mc-afk-badge">AFK</span>` : this.displayName;
    }
    cancelMoveAnimation() {
        if (this.moveAnimFrame != null) {
            cancelAnimationFrame(this.moveAnimFrame);
            this.moveAnimFrame = null;
        }
    }
    animateMarkerTo(targetLatLng, targetAngle) {
        if (this.marker == null) {
            return;
        }
        this.cancelMoveAnimation();

        const startLatLng = this.marker.getLatLng();
        const startPt = S.toPoint(startLatLng);
        const targetPt = S.toPoint(targetLatLng);
        const distBlocks = Math.hypot(targetPt.x - startPt.x, targetPt.y - startPt.y);

        const startAngle = Number(this.marker.options.rotationAngle ?? targetAngle);
        const angleDiff = shortestAngleDiff(startAngle, targetAngle);

        if (distBlocks > TELEPORT_SNAP_BLOCKS || (distBlocks < 0.05 && Math.abs(angleDiff) < 0.5)) {
            this.marker.setLatLng(targetLatLng);
            this.marker.setRotationAngle(targetAngle);
            return;
        }

        const startTime = performance.now();

        const step = (now) => {
            if (this.marker == null) {
                this.moveAnimFrame = null;
                return;
            }
            const rawT = Math.min(1, (now - startTime) / MOVE_ANIM_DURATION_MS);
            const t = 1 - (1 - rawT) * (1 - rawT);
            const lat = startLatLng.lat + (targetLatLng.lat - startLatLng.lat) * t;
            const lng = startLatLng.lng + (targetLatLng.lng - startLatLng.lng) * t;
            this.marker.setLatLng([lat, lng]);
            if (Math.abs(angleDiff) >= 0.5) {
                this.marker.setRotationAngle(startAngle + angleDiff * t);
            }
            if (rawT < 1) {
                this.moveAnimFrame = requestAnimationFrame(step);
            } else {
                this.moveAnimFrame = null;
            }
        };
        this.moveAnimFrame = requestAnimationFrame(step);
    }
    /**
     * @param {PlayerData} player
     */
    syncMarker(player) {
        const world = S.worldList.curWorld;
        if (world == null || world.name !== this.world || !world.player_tracker.enabled || this.position == null) {
            this.removeMarker();
            return;
        }

        const latlng = S.toLatLng(this.position.x, this.position.z);
        const angle = 180 + this.position.yaw;
        if (this.marker == null) {
            this.marker = L.marker(latlng, {
                icon: L.icon({
                    iconUrl: "images/icon/player.png",
                    iconSize: [17, 16],
                    iconAnchor: [8, 9],
                    tooltipAnchor: [0, 0],
                }),
                rotationAngle: angle,
            });
            this.marker.on("click", (e) => {
                L.DomEvent.stopPropagation(e);
                if (S.sidebar?.tools && (S.sidebar.tools.measuring || S.sidebar.tools.pickingPortal)) {
                    S.sidebar.tools.onMapClick({ latlng: this.marker.getLatLng() });
                    return;
                }
                if (S.playerList.showPlayer(this.uuid)) {
                    S.playerList.followPlayerMarker(this.uuid);
                }
            });
            if (world.player_tracker.nameplates.enabled) {
                this.updateNameplate(player);
                this.marker.bindTooltip(this.tooltip);
            }
        } else {
            this.animateMarkerTo(latlng, angle);
        }
        if (!S.playerList.markers.has(this.uuid)) {
            this.marker.addTo(S.layerControl.playersLayer);
            S.playerList.markers.set(this.uuid, this.marker);
        }

        this.syncTrail(latlng);
    }
    syncTrail(latlng) {
        const enabled = S.sidebar?.trailsEnabled;
        if (!enabled) {
            this.clearTrail();
            return;
        }
        const last = this.trailPoints[this.trailPoints.length - 1];
        if (!last || Math.hypot(last.lat - latlng.lat, last.lng - latlng.lng) > 0.0001) {
            this.trailPoints.push(latlng);
            if (this.trailPoints.length > MAX_TRAIL_POINTS) {
                this.trailPoints.shift();
            }
        }
        if (this.trailPoints.length >= 2) {
            if (this.trailLine == null) {
                this.trailLine = L.polyline(this.trailPoints, {
                    color: "#55ff55",
                    weight: 2,
                    opacity: 0.65,
                    interactive: false,
                }).addTo(S.layerControl.playersLayer);
            } else {
                this.trailLine.setLatLngs(this.trailPoints);
            }
        }
    }
    clearTrail() {
        if (this.trailLine != null) {
            this.trailLine.remove();
            this.trailLine = null;
        }
        this.trailPoints = [];
    }
    setOverlapCompact(compact) {
        const content = this.tooltip?.getContent();
        if (content && content.classList) {
            content.classList.toggle("compact-overlap", compact);
        }
    }
    getHeadUrl() {
        return S.worldList.curWorld.player_tracker.nameplates.heads_url
            .replace(/{uuid}/g, this.uuid)
            .replace(/{name}/g, this.name);
    }
    getFallbackHeadUrl() {
        return `https://mc-heads.net/avatar/${encodeURIComponent(this.name)}/16`;
    }
    formatSidebarMeta() {
        const parts = [];
        if (this.ping != null) {
            parts.push(`${this.ping}ms`);
        }
        if (this.sessionSeconds != null) {
            parts.push(formatSessionDuration(this.sessionSeconds));
        }
        return parts.join(" · ");
    }
    /**
     * @param {PlayerData} player
     */
    formatStats(player) {
        const parts = [];
        if (player.ping != null) {
            parts.push(`${player.ping}ms`);
        }
        if (player.xp_level != null) {
            parts.push(`Lv.${player.xp_level}`);
        }
        if (player.biome) {
            const cleanBiome = player.biome.replace(/^minecraft:/, "").replace(/_/g, " ");
            parts.push(cleanBiome);
        }
        return parts.join(" · ");
    }
    makeNameplateContent(player) {
        const container = document.createElement("div");
        container.classList.add("nameplate-container");

        if (S.worldList.curWorld.player_tracker.nameplates.show_heads) {
            const head = document.createElement("img");
            head.src = this.getHeadUrl();
            head.classList.add("head");
            head.onerror = () => {
                head.onerror = null;
                head.dataset.fallback = "1";
                head.src = this.getFallbackHeadUrl();
            };
            container.appendChild(head);
        }

        const col2 = document.createElement("div");
        col2.classList.add("nameplate-col2");

        const displayName = document.createElement("span");
        displayName.classList.add("display-name");
        displayName.innerHTML = this.getDisplayHtml();
        col2.appendChild(displayName);

        if (S.worldList.curWorld.player_tracker.nameplates.show_health && player.health != null) {
            const health = document.createElement("img");
            health.src = `images/health/${Math.min(Math.max(player.health, 0), 20)}.png`;
            health.classList.add("health");
            col2.appendChild(health);
        }

        if (S.worldList.curWorld.player_tracker.nameplates.show_armor && player.armor != null) {
            const armor = document.createElement("img");
            armor.src = `images/armor/${Math.min(Math.max(player.armor, 0), 20)}.png`;
            armor.classList.add("armor");
            col2.appendChild(armor);
        }

        const statsText = this.formatStats(player);
        if (statsText) {
            const stats = document.createElement("span");
            stats.classList.add("player-stats");
            stats.style.fontSize = "11px";
            stats.style.opacity = "0.85";
            stats.style.display = "block";
            stats.style.whiteSpace = "nowrap";
            stats.textContent = statsText;
            col2.appendChild(stats);
        }

        container.appendChild(col2);
        return container;
    }
    setNameplateContent(player) {
        this.tooltip.setContent(this.makeNameplateContent(player));
    }
    /**
     * @param {PlayerData} player
     */
    updateNameplate(player) {
        const resetOnMismatch = (player, a, b) => {
            if (a !== b) {
                this.setNameplateContent(player);
                return true;
            }
            return false;
        };

        const head = this.tooltip.getContent().querySelectorAll(".head")[0];
        if (resetOnMismatch(player, head !== undefined, S.worldList.curWorld.player_tracker.nameplates.show_heads)) {
            return;
        }
        const armor = this.tooltip.getContent().querySelectorAll(".armor")[0];
        if (
            resetOnMismatch(
                player,
                armor !== undefined,
                S.worldList.curWorld.player_tracker.nameplates.show_armor && player.armor != null,
            )
        ) {
            return;
        }
        const health = this.tooltip.getContent().querySelectorAll(".health")[0];
        if (
            resetOnMismatch(
                player,
                health !== undefined,
                S.worldList.curWorld.player_tracker.nameplates.show_health && player.health != null,
            )
        ) {
            return;
        }
        const statsText = this.formatStats(player);
        const stats = this.tooltip.getContent().querySelectorAll(".player-stats")[0];
        if (resetOnMismatch(player, stats !== undefined, statsText.length > 0)) {
            return;
        }
        /** @type {HTMLSpanElement} */
        const displayName = this.tooltip.getContent().querySelectorAll(".display-name")[0];

        const wantedHtml = this.getDisplayHtml();
        if (displayName.innerHTML !== wantedHtml) {
            displayName.innerHTML = wantedHtml;
        }
        if (head && head.dataset.fallback !== "1") {
            const headSrc = this.getHeadUrl();
            const currentHeadSrc = head.src.split("/").pop();
            if (currentHeadSrc !== headSrc.split("/").pop()) {
                head.src = headSrc;
            }
        }
        if (health && player.health != null) {
            const healthSrc = `images/health/${Math.min(Math.max(player.health, 0), 20)}.png`;
            const currentHealthSrc = health.src.split("/").pop();
            if (currentHealthSrc !== healthSrc.split("/").pop()) {
                health.src = healthSrc;
            }
        }
        if (armor && player.armor != null) {
            const armorSrc = `images/armor/${Math.min(Math.max(player.armor, 0), 20)}.png`;
            const currentArmorSrc = armor.src.split("/").pop();
            if (currentArmorSrc !== armorSrc.split("/").pop()) {
                armor.src = armorSrc;
            }
        }
        if (stats && stats.textContent !== statsText) {
            stats.textContent = statsText;
        }
    }
    /**
     * @param {PlayerData} player
     */
    update(player) {
        const prevPos = this.position;
        const prevWorld = this.world;
        this.updatePosition(player);
        this.world = player.world;
        if (prevWorld !== this.world) {
            this.clearTrail();
            this.lastMoveTime = Date.now();
        } else if (prevPos && this.position && (prevPos.x !== this.position.x || prevPos.z !== this.position.z)) {
            this.lastMoveTime = Date.now();
        }
        this.isAfk = Date.now() - this.lastMoveTime >= AFK_THRESHOLD_MS;

        this.armor = player.armor;
        this.health = player.health;
        this.ping = player.ping;
        this.sessionSeconds = player.session_seconds;
        this.xpLevel = player.xp_level;
        this.biome = player.biome;
        this.dimension = player.dimension;
        this.displayName = player.display_name !== undefined ? player.display_name : player.name;
        const link = document.getElementById(player.uuid);
        if (link != null) {
            const img = link.getElementsByTagName("img")[0];
            const span = link.getElementsByTagName("span")[0];
            const meta = link.querySelector(".mc-player-meta");
            if (span != null) {
                const wantedHtml = this.getDisplayHtml();
                if (span.innerHTML !== wantedHtml) {
                    span.innerHTML = wantedHtml;
                }
            }
            if (meta != null) {
                meta.textContent = this.formatSidebarMeta();
            }
            if (S.worldList.curWorld.name == player.world) {
                img.classList.remove("other-world");
                span.classList.remove("other-world");
            } else {
                img.classList.add("other-world");
                span.classList.add("other-world");
            }
        }
        this.syncMarker(player);
        this.updateNameplate(player);
    }
    removeMarker() {
        this.cancelMoveAnimation();
        this.clearTrail();
        const marker = this.marker;
        if (marker == null) {
            S.playerList.markers.delete(this.uuid);
            return;
        }
        marker.remove();
        S.playerList.markers.delete(this.uuid);
        S.map.removeLayer(marker);
        if (S.layerControl.playersLayer != null) {
            S.layerControl.playersLayer.removeLayer(marker);
        }
        this.marker = null;
    }
    /**
     * @param {PlayerData} player
     */
    updatePosition(player) {
        this.position =
            player.x === undefined
                ? null
                : /** @type {{x: number, z: number, yaw: number}} */ ({
                      x: player.x,
                      z: player.z,
                      yaw: player.yaw,
                  });
    }
}

export { Player, nameplateDirection };
