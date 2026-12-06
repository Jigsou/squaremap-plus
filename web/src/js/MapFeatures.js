import { AdminEditor } from "./features/AdminEditor.js";
import { ChatPanel } from "./features/ChatPanel.js";
import { ChunkGrid } from "./features/ChunkGrid.js";
import { MapContextMenu } from "./features/MapContextMenu.js";
import { SharedWaypoints } from "./features/SharedWaypoints.js";

/**
 * Puts the menu-side map features together: chunk grid, shared waypoints, chat, the right-click menu
 * and the admin editor. Each feature lives in its own file under features/.
 */
class MapFeatures {
    constructor(sidebar) {
        this.sidebar = sidebar;
        this.grid = new ChunkGrid();
        this.shared = new SharedWaypoints();
        this.chat = new ChatPanel();
        this.contextMenu = new MapContextMenu(sidebar, this);
        this.admin = new AdminEditor(this.shared);
    }

    remove() {
        this.chat.remove();
        this.contextMenu.remove();
        this.grid.remove();
        this.shared.remove();
    }
}

export { MapFeatures };
