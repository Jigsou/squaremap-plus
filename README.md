# squaremap-plus

A customized fork of [jpenilla/squaremap](https://github.com/jpenilla/squaremap) for **Minecraft Fabric 26.3**, featuring a dark Minecraft-inspired UI, live server chat & admin broadcasts, shared waypoints & territory zones, real-time map pings, off-screen player indicators, hover biome lookup, visual day/night cycle, and interactive map tools.

---

## Features

### Interface & Navigation
- **Minecraft-style dark UI** with beveled controls, collapsible floating drawer, 3 clean tabs (`Map`, `Tools`, `Stats`), and a dedicated top-right Settings & Admin (`⚙`) button.
- **Unified Settings & Layers** organized into **Map Layers** (*Shared waypoints + Spawn*, *Territory zones*, *World border*, *Chunk/Region grid*, *Day/Night tint*) and **Players** (*Show players*, *Auto-compact*, *Always compact*, *Movement trails*, *Off-screen arrows*, *Update rate*).
- **Dynamic max zoom-out**: automatically adapts `minZoom` to the world border or rendered tile bounds on load, world switch, and window resize.
- **Frameless block scale bar** in the bottom-right corner that updates live with zoom level.
- **Hover biome display**: shows the biome under the cursor right beside the bottom-left coordinates (debounced & cached via `/api/biome`).
- **Visual Day/Night cycle**: subtle Overworld tint synced to real server `dayTime` with smooth transitions (toggleable in Settings).
- **Right-click context menu** (double-tap on mobile): drop a shared **● Ping here** marker, copy `X Z` or `/tp @s X ~ Z` (with a subtle `"Copied!"` toast), send coordinates to the Nether Portal Calculator, start measuring, or add a waypoint (when Admin Mode is unlocked).
- **Fullscreen mode** via the `⛶` header button or `F` key.
- **Mobile-friendly**: compact touch sizing, double-tap context menu, and automatic sidebar close when tapping a player.
- **Keyboard shortcuts**:
  - `M` — Toggle sidebar menu (opens on `Map`)
  - `F` — Toggle fullscreen
  - `R` — Toggle Distance Ruler
  - `1` / `2` / `3` — Switch between Overworld, Nether, and The End
  - `Esc` — Stop following / cancel active tool
  - `Enter` — Submit any active sidebar input

### Live Chat, Pings & Admin Tools
- **Live Server Chat**: collapsible **Chat** overlay in the bottom-left corner displaying the last 50 chat messages plus join/leave and death notifications in real time.
- **Admin Server Broadcast**: send `[Server]` announcements directly to Minecraft chat and Live Chat from the bottom of the Live Chat overlay when logged in as Admin.
- **Shared Map Pings**: drop a 12-second Minecraft-styled diamond ping visible to all viewers (3-second cooldown, live-toggleable by Admin).
- **Shared Server Waypoints**: visible to all map users with custom SVG icon, live icon/color preview in the editor, coordinates, and description popup.
- **Admin Zones / Territories**: draw, edit, and delete colored polygon zones on the map with live vertex/cursor preview, undo (`↩`), hover tooltips, and server-side persistence.
- **Password-Protected Admin Mode**: collapsed by default in `⚙` → **Admin**; unlock to manage waypoints, territory zones, sneaking visibility, and map pings.
  - The admin password is stored in `config/squaremap/admin-password.txt` (created automatically on first start with default password `changeme`).

### Live Player Tracking
- **Smooth interpolated movement**: 220ms `requestAnimationFrame` interpolation for player position and facing angle (instant snap on teleports > 128 blocks).
- **Click-to-follow**: click any player on the map or in the list to follow them; drag the map to unfollow.
- **Off-screen player indicators**: frameless, flicker-free edge avatars with player head, name, and directional arrow — click any indicator to jump to that player.
- **Sneaking privacy**: sneaking hides players on the map while keeping them visible in the Player List (coordinates are omitted server-side).
- **Fast polling & background guard**: configurable update rate (`250ms`, `500ms`, `1000ms`, `2000ms`) with automatic polling pause when the browser tab is hidden and in-flight request deduplication.
- **Rich nameplates**: player head (with automatic fallback), health, armor, ping, XP level, and current biome, with smooth fade-in and smart auto-compact on overlap.
- **AFK detection & movement trails**: `AFK` badge after 5 minutes without movement, plus optional player movement trails.

### Map Tools
- **Nether Portal Calculator**: converts Overworld <-> Nether coordinates (`/8` and `x8`) with one-click map picking and clipboard copy.
- **Distance Ruler**: multi-point measurement with a double-stroke gold/black line, live rubber-band preview, click-to-snap on player markers, and travel time estimates (Walk, Sprint, Elytra, Nether `/8`).

### Server & Player Stats
- **Server telemetry**: live TPS, MSPT, in-game time & weather, and loaded chunk count.
- **Native Minecraft player stats**: Play Time, Mob Kills / Deaths, Distance On Foot (walk + sprint combined), Elytra distance, and Jumps.

---

## Building from Source

### Requirements
- **Java 25** (e.g. Eclipse Temurin 25)
- **Bun** (used for bundling the web frontend)

### Build (Linux / macOS)
```bash
git clone https://github.com/Jigsou/squaremap-plus.git
cd squaremap-plus
(cd web && bun install)
./gradlew :squaremap-fabric:build
```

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
