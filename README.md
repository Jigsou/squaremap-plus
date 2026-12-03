# squaremap-plus

A customized fork of [jpenilla/squaremap](https://github.com/jpenilla/squaremap) for **Minecraft Fabric 26.3**, featuring a dark Minecraft-inspired UI, real-time player & server telemetry, interactive map tools, and smoother navigation.

---

## Features

### Interface & Navigation
- **Minecraft-style dark UI** with beveled controls, collapsible floating drawer, and 3 clean tabs (`Map`, `Tools`, `Stats`) plus a dedicated settings (`⚙`) panel.
- **Extended zoom-out (`minZoom: -3`)** for an 8x wider overview while keeping native zoom-0 tiles crisp.
- **Dynamic block scale bar** in the bottom-right corner that updates live with zoom level.
- **Improved player following**: click a player to follow, click again or drag the map to unfollow, and zoom freely without fighting the camera.
- **Keyboard shortcuts**:
  - `M` — Toggle sidebar menu
  - `R` — Toggle Distance Ruler
  - `1` / `2` / `3` — Switch between Overworld, Nether, and The End
  - `Esc` — Stop following / cancel active tool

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
