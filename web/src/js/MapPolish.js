import { installPollingGuard } from "./features/PollingGuard.js";
import { AdminUIEnhancer } from "./features/AdminUIEnhancer.js";
import { ContextMenuEnhancer } from "./features/ContextMenuEnhancer.js";
import { ZonesToggle } from "./features/ZonesToggle.js";
import { LayersBridge } from "./features/LayersBridge.js";
import { SettingsOrganizer } from "./features/SettingsOrganizer.js";
import { DynamicMinZoom } from "./features/DynamicMinZoom.js";
import { PanLimit } from "./features/PanLimit.js";

class MapPolish {
    constructor() {
        installPollingGuard();
        this.adminUI = new AdminUIEnhancer();
        this.contextMenu = new ContextMenuEnhancer();
        this.zonesToggle = new ZonesToggle();
        this.layersBridge = new LayersBridge();
        this.settingsOrganizer = new SettingsOrganizer();
        this.dynamicMinZoom = new DynamicMinZoom();
        this.panLimit = new PanLimit();
    }
}

export { MapPolish };
