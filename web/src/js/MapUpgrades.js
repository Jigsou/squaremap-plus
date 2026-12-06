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
        // The menu is built before this class, so its Settings tab and admin box are already in the page.
        this.injectSettingsToggles();
        injectAdminPanel({ zones: this.zones, pings: this.pings });
        this.chatBar = new ChatBroadcastBar();
        initEnterToSubmit({ onZoneNameEnter: () => this.zones.finishZoneFromKeyboard(false) });

        void this.pings.poll();
        void this.dayNight.update();
    }

    // Day/night and off-screen switches in the Settings tab.
    injectSettingsToggles() {
        const container = document.getElementById("settings-content");
        if (!container || document.getElementById("mc-day-night-toggle")) {
            return;
        }
        container.appendChild(this.dayNight.buildToggleLabel());
        container.appendChild(this.offscreen.buildToggleLabel());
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
