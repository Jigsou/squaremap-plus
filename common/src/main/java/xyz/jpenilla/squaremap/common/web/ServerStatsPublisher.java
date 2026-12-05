package xyz.jpenilla.squaremap.common.web;

import com.google.inject.Inject;
import com.google.inject.Singleton;
import java.util.Collection;
import java.util.HashMap;
import java.util.Map;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.stats.ServerStatsCounter;
import net.minecraft.stats.Stats;
import org.checkerframework.checker.nullness.qual.NonNull;
import org.checkerframework.checker.nullness.qual.Nullable;
import org.checkerframework.framework.qual.DefaultQualifier;
import xyz.jpenilla.squaremap.common.SquaremapDirectories;
import xyz.jpenilla.squaremap.common.config.ConfigManager;
import xyz.jpenilla.squaremap.common.config.WorldConfig;
import xyz.jpenilla.squaremap.common.player.AbstractPlayerManager;
import xyz.jpenilla.squaremap.common.server.ServerAccess;
import xyz.jpenilla.squaremap.common.util.Json;
import xyz.jpenilla.squaremap.common.util.concurrent.GlobalBackgroundExecutor;
import xyz.jpenilla.squaremap.common.world.WorldIdentifiers;

@Singleton
@DefaultQualifier(NonNull.class)
public final class ServerStatsPublisher implements Runnable {
    private final ServerAccess serverAccess;
    private final SquaremapDirectories directories;
    private final WebJsonStore jsonStore;
    private final GlobalBackgroundExecutor executor;
    private final ConfigManager configManager;
    private final AbstractPlayerManager playerManager;
    private @Nullable Map<String, Object> lastData = null;

    @Inject
    private ServerStatsPublisher(
        final ServerAccess serverAccess,
        final SquaremapDirectories directories,
        final WebJsonStore jsonStore,
        final GlobalBackgroundExecutor executor,
        final ConfigManager configManager,
        final AbstractPlayerManager playerManager
    ) {
        this.serverAccess = serverAccess;
        this.directories = directories;
        this.jsonStore = jsonStore;
        this.executor = executor;
        this.configManager = configManager;
        this.playerManager = playerManager;
    }

    @Override
    public void run() {
        final @Nullable Map<String, Object> prev = this.lastData;
        final Map<String, Object> data = this.collectData();
        this.lastData = data;

        this.executor.execute(() -> {
            if (prev == null || !prev.equals(data)) {
                final String json = Json.gson().toJson(data);
                this.jsonStore.put(this.directories.tilesDirectory().resolve("stats.json"), json);
            }
        });
    }

    private Map<String, Object> collectData() {
        final Map<String, Object> map = new HashMap<>();
        final Map<String, Object> worlds = new HashMap<>();
        final Map<String, Object> playerStats = new HashMap<>();
        final Collection<ServerLevel> levels = this.serverAccess.levels();

        int totalChunks = 0;
        @Nullable MinecraftServer server = null;

        for (final ServerLevel world : levels) {
            if (server == null) {
                server = world.getServer();
            }
            final int loadedChunks = world.getChunkSource().getLoadedChunksCount();
            totalChunks += loadedChunks;

            final Map<String, Object> worldStats = new HashMap<>();
            worldStats.put("time", Math.floorMod(world.getOverworldClockTime(), 24000L));
            worldStats.put("weather", world.isThundering() ? "thunder" : (world.isRaining() ? "rain" : "clear"));
            worldStats.put("loaded_chunks", loadedChunks);
            worlds.put(WorldIdentifiers.webName(world), worldStats);

            final WorldConfig worldConfig = this.configManager.worldConfig(world);
            for (final ServerPlayer player : world.players()) {
                // Same rule as players.json: a hidden, spectating or invisible player must not show up here either.
                if (PlayerDataPublisher.hiddenFromMap(worldConfig, this.playerManager, player)) {
                    continue;
                }
                final ServerStatsCounter counter = player.getStats();
                final Map<String, Object> pStats = new HashMap<>();
                pStats.put("name", player.getGameProfile().name());
                pStats.put("play_time_ticks", counter.getValue(Stats.CUSTOM.get(Stats.PLAY_TIME)));
                pStats.put("deaths", counter.getValue(Stats.CUSTOM.get(Stats.DEATHS)));
                pStats.put("mob_kills", counter.getValue(Stats.CUSTOM.get(Stats.MOB_KILLS)));
                pStats.put("player_kills", counter.getValue(Stats.CUSTOM.get(Stats.PLAYER_KILLS)));
                pStats.put("walk_cm", counter.getValue(Stats.CUSTOM.get(Stats.WALK_ONE_CM)));
                pStats.put("sprint_cm", counter.getValue(Stats.CUSTOM.get(Stats.SPRINT_ONE_CM)));
                pStats.put("aviate_cm", counter.getValue(Stats.CUSTOM.get(Stats.AVIATE_ONE_CM)));
                pStats.put("jumps", counter.getValue(Stats.CUSTOM.get(Stats.JUMP)));
                pStats.put("damage_dealt", counter.getValue(Stats.CUSTOM.get(Stats.DAMAGE_DEALT)));
                playerStats.put(player.getUUID().toString().replace("-", ""), pStats);
            }
        }

        if (server != null) {
            final double avgTickMs = server.getAverageTickTimeNanos() / 1_000_000.0;
            final double tps = Math.min(20.0, 1000.0 / Math.max(avgTickMs, 50.0));
            map.put("mspt", Math.round(avgTickMs * 10.0) / 10.0);
            map.put("tps", Math.round(tps * 10.0) / 10.0);
        } else {
            map.put("mspt", 0.0);
            map.put("tps", 20.0);
        }

        map.put("total_loaded_chunks", totalChunks);
        map.put("worlds", worlds);
        map.put("players", playerStats);
        return map;
    }
}
