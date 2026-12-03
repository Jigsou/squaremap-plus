import { installPollingGuard } from "./features/PollingGuard.js";
import { AdminUIEnhancer } from "./features/AdminUIEnhancer.js";
import { ContextMenuEnhancer } from "./features/ContextMenuEnhancer.js";
import { ZonesToggle } from "./features/ZonesToggle.js";

class MapPolish {
    constructor() {
        installPollingGuard();
        this.adminUI = new AdminUIEnhancer();
        this.contextMenu = new ContextMenuEnhancer();
        this.zonesToggle = new ZonesToggle();
    }
}

export { MapPolish };
