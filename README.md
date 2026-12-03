# squaremap-plus

A customized fork of [jpenilla/squaremap](https://github.com/jpenilla/squaremap) for **Minecraft Fabric 26.3**, featuring a dark Minecraft-inspired UI, live server chat, password-protected shared waypoints, real-time player & server telemetry, and interactive map tools.

---

## Features

### Interface & Navigation
- **Minecraft-style dark UI** with beveled controls, collapsible floating drawer, and 3 clean tabs (`Map`, `Tools`, `Stats`) plus a dedicated Settings & Admin (`⚙`) panel.
- **Fullscreen mode** via the `⛶` header button or `F` key.
- **Extended zoom-out (`minZoom: -3`)** for an 8x wider overview while keeping native zoom-0 tiles crisp.
- **Dynamic block scale bar** in the bottom-right corner that updates live with zoom level.
- **Right-click context menu**: copy `X Z`, copy `/tp @s X ~ Z`, send coordinates to the Nether Portal Calculator, start measuring from that point, or add a waypoint (when Admin Mode is unlocked).
- **Toggleable layers** in `⚙` Settings: Chunk (`16×16`) / Region (`512×512`) grid and Shared Waypoints.
- **Improved player following**: click a player to follow, click again or drag the map to unfollow, and zoom freely without fighting the camera.
- **Keyboard shortcuts**:
  - `M` — Toggle sidebar menu
  - `F` — Toggle fullscreen
  - `R` — Toggle Distance Ruler
  - `1` / `2` / `3` — Switch between Overworld, Nether, and The End
  - `Esc` — Stop following / cancel active tool

### Live Chat & Shared Waypoints (Admin Mode)
- **Live Server Chat**: collapsible **Chat** overlay in the bottom-left corner displaying the last 50 chat messages plus join/leave notifications in real time.
- **Shared Server Waypoints**: visible to all map users with custom icon, color, coordinates, and description popup.
- **Password-Protected Admin Mode**: unlock in `⚙` → **Admin** to create, edit, pick on map, and delete shared waypoints live.
  - The admin password is stored in `config/squaremap/admin-password.txt` (created automatically on first start with default password `changeme`).

### Live Player Tracking
- **Fast polling**: configurable player update rate (`250ms`, `500ms`, `1000ms`, `2000ms`) and 1s world tile refresh.
- **Rich nameplates**: player head (with automatic fallback), health, armor, ping, XP level, and current biome.
- **Smart auto-compact on overlap** (enabled by default): automatically compacts only players whose nameplates overlap at the current zoom level, expanding them back individually as you zoom in.
- **AFK detection**: displays an `AFK` badge on the map and in the player list after 5 minutes without movement.
- **Player movement trails**: optional toggle in Settings to draw recent player paths on the map.
- **Sidebar metadata**: shows live ping and session duration next to each online player.

### Map Tools
- **Nether Portal Calculator**: converts Overworld <-> Nether coordinates (`/8` and `x8`) with one-click map picking and clipboard copy.
- **Distance Ruler**: multi-point measurement with a double-stroke gold/black line, live rubber-band preview attached to the cursor, click-to-snap on player markers, and travel time estimates (Walk, Sprint, Elytra, Nether `/8`).

### Server & Player Stats
- **Server telemetry**: live TPS, MSPT, in-game time & weather, and loaded chunk count.
- **Native Minecraft player stats**: Play Time, Mob Kills / Deaths, Distance On Foot (walk + sprint combined), Elytra distance, and Jumps.

---

## Building from Source

### Requirements
- **Java 25** (e.g. Eclipse Temurin 25)
- **Bun** (used for bundling the web frontend)

### Build (Windows PowerShell)
```powershell
git clone https://github.com/Jigsou/squaremap-plus.git
cd squaremap-plus
.\gradlew.bat :squaremap-fabric:build
```

The compiled Fabric mod JAR will be located in `fabric/build/libs/`.

---

## Credits
Based on [squaremap](https://github.com/jpenilla/squaremap) by **jpenilla** and contributors, licensed under the MIT License.
