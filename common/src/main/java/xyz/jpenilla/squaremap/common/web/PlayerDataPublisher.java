package xyz.jpenilla.squaremap.common.web;

import com.google.inject.Inject;
import com.google.inject.Provider;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import net.kyori.adventure.text.flattener.ComponentFlattener;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.tags.ItemTags;
import net.minecraft.util.Mth;
import net.minecraft.world.entity.EquipmentSlot;
import net.minecraft.world.entity.ai.attributes.AttributeInstance;
import net.minecraft.world.entity.ai.attributes.Attributes;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.level.GameType;
import net.minecraft.world.phys.Vec3;
import org.checkerframework.checker.nullness.qual.NonNull;
import org.checkerframework.checker.nullness.qual.Nullable;
import org.checkerframework.framework.qual.DefaultQualifier;
import xyz.jpenilla.squaremap.api.HtmlComponentSerializer;
import xyz.jpenilla.squaremap.common.SquaremapDirectories;
import xyz.jpenilla.squaremap.common.config.ConfigManager;
import xyz.jpenilla.squaremap.common.config.WorldConfig;
import xyz.jpenilla.squaremap.common.player.AbstractPlayerManager;
import xyz.jpenilla.squaremap.common.server.ServerAccess;
import xyz.jpenilla.squaremap.common.util.Json;
import xyz.jpenilla.squaremap.common.util.concurrent.GlobalBackgroundExecutor;
import xyz.jpenilla.squaremap.common.web.httpd.AdminWaypointsHandler;
import xyz.jpenilla.squaremap.common.world.WorldIdentifiers;

@DefaultQualifier(NonNull.class)
public final class PlayerDataPublisher implements Runnable {
    private final Provider<ComponentFlattener> flattener;
    private final AbstractPlayerManager playerManager;
    private final ServerAccess serverAccess;
    private final ConfigManager configManager;
    private final SquaremapDirectories directories;
    private final WebJsonStore jsonStore;
    private final GlobalBackgroundExecutor executor;
    private final ServerStatsPublisher serverStatsPublisher;
    private final Map<UUID, Long> sessionStartTimes = new HashMap<>();
    private @Nullable Map<String, Object> lastData = null;
    private long runCount = 0;

    @Inject
    private PlayerDataPublisher(
        final Provider<ComponentFlattener> flattener,
        final AbstractPlayerManager playerManager,
        final ServerAccess serverAccess,
        final ConfigManager configManager,
        final SquaremapDirectories directories,
        final WebJsonStore jsonStore,
        final GlobalBackgroundExecutor executor,
        final ServerStatsPublisher serverStatsPublisher
    ) {
        this.flattener = flattener;
        this.playerManager = playerManager;
        this.serverAccess = serverAccess;
        this.configManager = configManager;
        this.directories = directories;
        this.jsonStore = jsonStore;
        this.executor = executor;
        this.serverStatsPublisher = serverStatsPublisher;
        AdminWaypointsHandler.setServerAccess(serverAccess);
    }

    @Override
    public void run() {
        if (this.runCount % 20 == 0) {
            this.serverStatsPublisher.run();
        }
        this.runCount++;

        final @Nullable Map<String, Object> prev = this.lastData;
        final Map<String, Object> data = this.collectData();
        this.lastData = data;

        this.executor.execute(() -> {
            if (prev == null || !prev.equals(data)) {
                final String json = Json.gson().toJson(data);
                this.jsonStore.put(this.directories.tilesDirectory().resolve("players.json"), json);
            }
        });
    }

    private Map<String, Object> collectData() {
        final List<Object> players = new ArrayList<>();
        final Set<UUID> onlineUuids = new HashSet<>();
        final long nowMs = System.currentTimeMillis();

        final HtmlComponentSerializer htmlComponentSerializer = HtmlComponentSerializer.withFlattener(this.flattener.get());

        this.serverAccess.levels().forEach(world -> {
            final WorldConfig worldConfig = this.configManager.worldConfig(world);

            world.players().forEach(player -> {
                final UUID uuid = player.getUUID();
                onlineUuids.add(uuid);
                final long startMs = this.sessionStartTimes.computeIfAbsent(uuid, k -> nowMs);

                if (hiddenFromMap(worldConfig, this.playerManager, player)) {
                    return;
                }
                final boolean hideMapPosition = AdminWaypointsHandler.isHideSneaking() && (player.isShiftKeyDown() || player.isCrouching());
                final Map<String, Object> playerEntry = new HashMap<>();
                final Vec3 playerLoc = player.position();
                final String worldName = WorldIdentifiers.webName(world);
                playerEntry.put("name", player.getGameProfile().name());
                if (worldConfig.PLAYER_TRACKER_USE_DISPLAY_NAME) {
                    playerEntry.put("display_name", htmlComponentSerializer.serialize(this.playerManager.displayName(player)));
                }
                playerEntry.put("uuid", uuid.toString().replace("-", ""));
                playerEntry.put("world", worldName);
                playerEntry.put("dimension", worldName);
                playerEntry.put("ping", player.connection.latency());
                playerEntry.put("session_seconds", Math.max(0L, (nowMs - startMs) / 1000L));
                playerEntry.put("xp_level", player.experienceLevel);
                if (!hideMapPosition) {
                    playerEntry.put("biome", biomeName(world, player));
                }
                if (worldConfig.PLAYER_TRACKER_ENABLED && !hideMapPosition) {
                    playerEntry.put("x", Mth.floor(playerLoc.x()));
                    playerEntry.put("y", Mth.floor(playerLoc.y()));
                    playerEntry.put("z", Mth.floor(playerLoc.z()));
                    playerEntry.put("yaw", Math.round(player.getYHeadRot()));
                    if (worldConfig.PLAYER_TRACKER_NAMEPLATE_SHOW_ARMOR) {
                        playerEntry.put("armor", armorPoints(player));
                    }
                    if (worldConfig.PLAYER_TRACKER_NAMEPLATE_SHOW_HEALTH) {
                        playerEntry.put("health", (int) player.getHealth());
                    }
                }
                players.add(playerEntry);
            });
        });

        this.sessionStartTimes.keySet().retainAll(onlineUuids);

        final Map<String, Object> map = new HashMap<>();

        map.put("players", players);
        map.put("max", this.serverAccess.maxPlayers());

        return map;
    }

    /** True when this player must not appear anywhere on the public map (players.json and stats.json). */
    static boolean hiddenFromMap(final WorldConfig worldConfig, final AbstractPlayerManager playerManager, final ServerPlayer player) {
        if (worldConfig.PLAYER_TRACKER_HIDE_SPECTATORS && player.gameMode.getGameModeForPlayer() == GameType.SPECTATOR) {
            return true;
        }
        if (worldConfig.PLAYER_TRACKER_HIDE_INVISIBLE && player.isInvisible()) {
            return true;
        }
        if (worldConfig.PLAYER_TRACKER_HIDE_MAP_INVISIBILITY_EQUIPMENT && hasMapInvisibilityItemEquipped(player)) {
            return true;
        }
        return playerManager.hidden(player) || playerManager.otherwiseHidden(player);
    }

    private static String biomeName(final ServerLevel world, final ServerPlayer player) {
        return world.getBiome(player.blockPosition()).unwrapKey().map(key -> {
            final String raw = key.toString();
            final int slash = raw.lastIndexOf('/');
            if (slash >= 0 && raw.endsWith("]")) {
                return raw.substring(slash + 1, raw.length() - 1).trim();
            }
            return raw;
        }).orElse("unknown");
    }

    private static int armorPoints(final ServerPlayer player) {
        final @Nullable AttributeInstance attribute = player.getAttribute(Attributes.ARMOR);
        return attribute == null ? 0 : (int) attribute.getValue();
    }

    // Copied from MapItemSavedData#hasMapInvisibilityItemEquipped(Player)
    private static boolean hasMapInvisibilityItemEquipped(final Player player) {
        for (final EquipmentSlot slot : EquipmentSlot.values()) {
            if (slot != EquipmentSlot.MAINHAND && slot != EquipmentSlot.OFFHAND && player.getItemBySlot(slot).is(ItemTags.MAP_INVISIBILITY_EQUIPMENT)) {
                return true;
            }
        }
        return false;
    }
}
