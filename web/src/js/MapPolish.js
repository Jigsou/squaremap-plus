import { installPollingGuard } from "./features/PollingGuard.js";
import { AdminUIEnhancer } from "./features/AdminUIEnhancer.js";
import { ContextMenuEnhancer } from "./features/ContextMenuEnhancer.js";
import { ZonesToggle } from "./features/ZonesToggle.js";
import { SettingsOrganizer } from "./features/SettingsOrganizer.js";

class MapPolish {
    constructor() {
        installPollingGuard();
        this.adminUI = new AdminUIEnhancer();
        this.contextMenu = new ContextMenuEnhancer();
        this.zonesToggle = new ZonesToggle();
        this.settingsOrganizer = new SettingsOrganizer();
    }
}

export { MapPolish };
