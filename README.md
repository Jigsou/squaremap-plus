# squaremap-plus

A live web map for **Minecraft Fabric 26.3**, built on top of [squaremap](https://github.com/jpenilla/squaremap) and developed independently. It features a dark Minecraft-inspired UI, live server chat & admin broadcasts, shared waypoints & territory zones, real-time map pings, off-screen player indicators, hover biome lookup, visual day/night cycle, and interactive map tools.

<p align="center">
  <img src="https://github.com/user-attachments/assets/daffe902-7265-4ed2-bb10-02c684143f49" alt="squaremap-plus: main map view" width="100%" />
</p>

<table>
  <tr>
    <td width="30%" align="center"><img src="https://github.com/user-attachments/assets/1e9adc0c-1402-4588-90cf-3aa09c412221" alt="squaremap-plus: phone view" width="100%" /></td>
    <td width="70%" align="center"><img src="https://github.com/user-attachments/assets/8283a73e-c7a3-475b-be9a-bb8149664edb" alt="squaremap-plus: second map view" width="100%" /></td>
  </tr>
</table>

---

## Features

### Interface & Navigation
- **Minecraft-style dark UI** with beveled controls, collapsible floating drawer, 3 clean tabs (`Map`, `Tools`, `Stats`), and a dedicated top-right Settings & Admin (`⚙`) button.
- **Unified Settings & Layers** organized into **Map Layers** (*Shared waypoints + Spawn*, *Territory zones*, *World border*, *Chunk/Region grid*, *Day/Night tint*) and **Players** (*Show players*, *Auto-compact*, *Always compact*, *Movement trails*, *Off-screen arrows*, *Update rate*).
- **Dynamic max zoom-out**: prevents zooming out past the full map bounds on load, world switch, and window resize.
- **Frameless block scale bar** in the bottom-right corner that updates live with zoom level.
- **Hover biome display**: shows the biome under the cursor right beside the bottom-left coordinates.
- **Visual Day/Night cycle**: subtle Overworld tint synced to real server time (toggleable in Settings).
- **Right-click context menu** (double-tap on mobile): drop a shared **● Ping here** marker, copy coordinates or `/tp` commands, send coordinates to the Nether Portal Calculator, start measuring, or add a waypoint (when Admin Mode is unlocked).
- **Fullscreen mode** via the `⛶` header button or `F` key.
- **Mobile-friendly**: compact touch menus, double-tap context menu, and automatic sidebar close when tapping a player.
- **Keyboard shortcuts**:
  - `M` — Toggle sidebar menu (opens on `Map`)
  - `F` — Toggle fullscreen
  - `R` — Toggle Distance Ruler
  - `1` / `2` / `3` — Switch between Overworld, Nether, and The End
  - `Esc` — Stop following / cancel active tool
  - `Enter` — Submit any active sidebar input

### Live Chat, Pings & Admin Tools
- **Live Server Chat**: collapsible **Chat** overlay in the bottom-left corner displaying recent chat, join/leave, and death messages in real time.
- **Admin Server Broadcast**: send `[Server]` announcements directly to Minecraft chat and Live Chat from the Live Chat bar when logged in as Admin.
- **Shared Map Pings**: drop a 12-second diamond ping visible to all viewers (toggleable by Admin).
- **Shared Server Waypoints**: visible to all map users with custom icon, color, live preview, coordinates, and description popup.
- **Admin Zones / Territories**: draw, edit, and delete colored polygon zones on the map with hover tooltips.
- **Password-Protected Admin Mode**: collapsed by default in `⚙` → **Admin**; unlock to manage waypoints, territory zones, sneaking visibility, and map pings.

### Live Player Tracking
- **Smooth player movement** with click-to-follow on the map (dragging unfollows).
- **Off-screen player indicators**: clickable edge avatars showing direction, player head, and name for off-screen players.
- **Sneaking privacy**: sneaking hides players on the map while keeping them visible in the Player List.
- **Rich nameplates**: player head, health, armor, ping, XP level, and current biome, with smart auto-compact on overlap.
- **AFK detection & movement trails**: `AFK` badge after 5 minutes without movement, plus optional movement trails.

### Map Tools & Stats
- **Nether Portal Calculator**: converts Overworld <-> Nether coordinates with one-click map picking and clipboard copy.
- **Distance Ruler**: multi-point measurement with player snapping and travel time estimates (Walk, Sprint, Elytra, Nether).
- **Server & Player Stats**: live TPS, MSPT, time & weather, loaded chunks, Play Time, Kills/Deaths, Distance On Foot, Elytra distance, and Jumps.

---

## Security
- On first start, a **random 16-character admin password** is generated in `config/squaremap/admin-password.txt` (it is never printed in server logs).
- Built-in IP rate-limiting protects admin login, map pings, and biome lookups.
- If you expose your map publicly on the Internet, put it behind an **HTTPS reverse proxy** (e.g. Nginx, Caddy, or Cloudflare Tunnel) so admin credentials are encrypted in transit.
- Failed-login blocks, admin password changes and admin broadcasts are written to the server log (never the password itself).

### Behind Docker or a tunnel (for example Cloudflare Tunnel)
The rate limits work per visitor address. The web server only believes the visitor address written by a proxy
when the connection itself comes from a **trusted proxy**. In `config/squaremap/config.yml`:

```yaml
settings:
  internal-webserver:
    # Connections from these addresses (IP or range) may tell us the real visitor address.
    trusted-proxies: ["127.0.0.0/8", "::1"]
    # Header that carries the visitor address. If you choose X-Forwarded-For, the LAST entry is used.
    client-ip-header: CF-Connecting-IP
```

The defaults fit a Cloudflare Tunnel that runs on the same machine as the server. If the server runs in Docker,
the connection may come from Docker's network instead. Add that range (for example `172.16.0.0/12`) **only if a
proxy that sets the visitor header (such as cloudflared) sits in front of the map**. If nothing sets that header,
leave the defaults: otherwise anyone who can reach the port could forge their address and skip the rate limits.
Do not publish the map port to the Internet directly when you trust a proxy range.
If the proxy address is not trusted, every visitor looks like the same address and five wrong passwords block
the admin login for everyone for a minute.

---

## Building from Source

> Only **Fabric 26.3** is actively maintained and tested in this project.

### Requirements
- **Java 25** (e.g. Eclipse Temurin 25)
- **Bun** (for bundling the web frontend)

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
cd web; bun install; cd ..
.\gradlew.bat :squaremap-fabric:build
```

The compiled Fabric mod JAR will be located in `fabric/build/libs/`.

---

## Credits
Based on [squaremap](https://github.com/jpenilla/squaremap) by **jpenilla** and contributors, licensed under the MIT License (see `LICENSE`). squaremap-plus is developed independently by **Jigsou**.
