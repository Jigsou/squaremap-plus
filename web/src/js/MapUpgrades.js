import { S } from "./Squaremap.js";
import { injectAdminPanel } from "./features/AdminPanel.js";
import { ChatBroadcastBar } from "./features/ChatBroadcastBar.js";
import { DayNightTint } from "./features/DayNightTint.js";
import { initEnterToSubmit } from "./features/EnterToSubmit.js";
import { initMobileDoubleTap } from "./features/MobileDoubleTap.js";
import { OffscreenIndicators } from "./features/OffscreenIndicators.js";
import { Pings } from "./features/Pings.js";
import { ZoneEditor } from "./features/ZoneEditor.js";

/**
 * Puts the extra map features together: off-screen arrows, pings, day/night tint, admin zones and
 * the chat broadcast bar. Each feature lives in its own file under features/.
 */
class MapUpgrades {
    constructor() {
        this.dayNight = new DayNightTint();
        this.offscreen = new OffscreenIndicators();
        this.pings = new Pings();
        this.zones = new ZoneEditor();
        this.lastWorld = null;
        this.tickCounter = 0;

        initMobileDoubleTap({ isDrawingZone: () => this.zones.drawingZone });
        this.initSettingsObserver();
        this.initAdminObserver();
        this.chatBar = new ChatBroadcastBar();
        initEnterToSubmit({ onZoneNameEnter: () => this.zones.finishZoneFromKeyboard(false) });

        void this.pings.poll();
        void this.dayNight.update();
    }

    // Day/night and off-screen switches in the Settings tab.
    initSettingsObserver() {
        let obs = null;
        const tryInject = () => {
            const container = document.getElementById("settings-content");
            if (!container) {
                return;
            }
            if (!document.getElementById("mc-day-night-toggle")) {
                container.appendChild(this.dayNight.buildToggleLabel());
                container.appendChild(this.offscreen.buildToggleLabel());
            }
            if (obs) {
                obs.disconnect();
                obs = null;
            }
        };
        obs = new MutationObserver(tryInject);
        obs.observe(document.body, { childList: true, subtree: true });
        tryInject();
    }

    // Zone and ping tools in the admin editor of the Settings tab.
    initAdminObserver() {
        let obs = null;
        const tryInject = () => {
            if (!injectAdminPanel({ zones: this.zones, pings: this.pings })) {
                return;
            }
            if (obs) {
                obs.disconnect();
                obs = null;
            }
        };
        obs = new MutationObserver(tryInject);
        obs.observe(document.body, { childList: true, subtree: true });
        tryInject();
    }

    tick() {
        this.tickCounter++;
        const curWorld = S.worldList.curWorld?.name || null;
        if (curWorld !== this.lastWorld) {
            this.lastWorld = curWorld;
            this.zones.onWorldChanged();
            this.pings.clear();
            void this.pings.poll();
            void this.dayNight.update();
        }
        this.offscreen.update();
        this.chatBar.update();
        this.zones.refreshAdminListIfEmpty();
        if (this.tickCounter % 4 === 0) {
            void this.pings.poll();
        }
        if (this.tickCounter % 12 === 0) {
            void this.dayNight.update();
        }
    }
}

export { MapUpgrades };
