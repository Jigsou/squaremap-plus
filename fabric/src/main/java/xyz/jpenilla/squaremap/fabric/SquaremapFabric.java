package xyz.jpenilla.squaremap.fabric;

import com.google.inject.Guice;
import com.google.inject.Inject;
import com.google.inject.Injector;
import java.util.concurrent.atomic.AtomicBoolean;
import net.fabricmc.api.EnvType;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientLifecycleEvents;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;
import net.fabricmc.fabric.api.event.Event;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerLevelEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerLifecycleEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerTickEvents;
import net.fabricmc.fabric.api.message.v1.ServerMessageEvents;
import net.fabricmc.fabric.api.networking.v1.ServerPlayConnectionEvents;
import net.fabricmc.loader.api.FabricLoader;
import net.fabricmc.loader.api.ModContainer;
import net.minecraft.network.chat.contents.TranslatableContents;
import net.minecraft.resources.Identifier;
import net.minecraft.server.MinecraftServer;
import org.checkerframework.checker.nullness.qual.NonNull;
import org.checkerframework.checker.nullness.qual.Nullable;
import org.checkerframework.framework.qual.DefaultQualifier;
import xyz.jpenilla.squaremap.common.SquaremapCommon;
import xyz.jpenilla.squaremap.common.SquaremapPlatform;
import xyz.jpenilla.squaremap.common.inject.SquaremapModulesBuilder;
import xyz.jpenilla.squaremap.common.web.ChatLogPublisher;
import xyz.jpenilla.squaremap.common.web.PlayerDataPublisher;
import xyz.jpenilla.squaremap.common.web.WebSettingsPublisher;
import xyz.jpenilla.squaremap.common.world.MapWorldInternal;
import xyz.jpenilla.squaremap.common.world.WorldManagerImpl;
import xyz.jpenilla.squaremap.fabric.client.FabricFluidColorExporter;
import xyz.jpenilla.squaremap.fabric.inject.module.FabricModule;
import xyz.jpenilla.squaremap.fabric.listener.FabricMapUpdates;
import xyz.jpenilla.squaremap.fabric.player.FabricPlayerManager;
import xyz.jpenilla.squaremap.fabric.server.FabricServerAccess;
import xyz.jpenilla.squaremap.fabric.world.FabricMapWorld;

@DefaultQualifier(NonNull.class)
public final class SquaremapFabric implements SquaremapPlatform {
    private final Injector injector;
    private final SquaremapCommon common;
    private final FabricServerAccess serverAccess;
    private final WorldManagerImpl worldManager;
    private final ModContainer modContainer;
    private final ChatLogPublisher chatLogPublisher;
    private @Nullable PlayerDataPublisher updatePlayers;
    private @Nullable WebSettingsPublisher updateWorldData;

    SquaremapFabric() {
        this.injector = Guice.createInjector(
            SquaremapModulesBuilder.forPlatform(this)
                .mapWorld(FabricMapWorld.class)
                .withModule(new FabricModule(this))
                .vanillaChunkSnapshotProviderFactory()
                .vanillaRegionFileDirectoryResolver()
                .squaremapJarAccess(FabricSquaremapJarAccess.class)
                .build()
        );
        this.modContainer = this.injector.getInstance(ModContainer.class);
        this.common = this.injector.getInstance(SquaremapCommon.class);
        this.common.init();
        this.worldManager = this.injector.getInstance(WorldManagerImpl.class);
        this.serverAccess = this.injector.getInstance(FabricServerAccess.class);
        this.chatLogPublisher = this.injector.getInstance(ChatLogPublisher.class);
        this.registerLifecycleListeners();
        this.injector.getInstance(FabricMapUpdates.class).register();
        this.injector.getInstance(FabricPlayerManager.class).setupAttachments();
    }

    private void registerLifecycleListeners() {
        ServerLifecycleEvents.SERVER_STARTING.register(this.serverAccess::setServer);
        ServerLifecycleEvents.SERVER_STOPPED.register(server -> {
            if (server.isDedicatedServer()) {
                this.common.shutdown();
            }
            this.serverAccess.clearServer();
        });
        if (FabricLoader.getInstance().getEnvironmentType() == EnvType.CLIENT) {
            this.injector.getInstance(ClientLifecycleListeners.class).register();
        } else {
            ServerLifecycleEvents.SERVER_STARTED.register($ -> this.common.updateCheck());
        }

        final Identifier early = Identifier.parse("squaremap:early");
        ServerLevelEvents.LOAD.register(early, (server, level) -> this.worldManager.initWorld(level));
        ServerLevelEvents.LOAD.addPhaseOrdering(early, Event.DEFAULT_PHASE);

        ServerLevelEvents.UNLOAD.register((server, level) -> this.worldManager.worldUnloaded(level));

        ServerMessageEvents.CHAT_MESSAGE.register((message, sender, params) -> {
            this.chatLogPublisher.addMessage(sender.getScoreboardName(), message.signedContent(), "chat");
        });
        ServerMessageEvents.COMMAND_MESSAGE.register((message, source, params) -> {
            this.chatLogPublisher.addMessage(source.getTextName(), message.signedContent(), "server");
        });
        ServerMessageEvents.GAME_MESSAGE.register((server, message, overlay) -> {
            if (overlay) {
                return;
            }
            final String text = message.getString().trim();
            if (text.isEmpty()) {
                return;
            }
            if (text.endsWith(" joined the game") || text.endsWith(" left the game") || text.startsWith("[Server] ")) {
                return;
            }
            if (message.getContents() instanceof TranslatableContents tc) {
                final String key = tc.getKey();
                if (key.startsWith("death.")) {
                    this.chatLogPublisher.addMessage("", text, "death");
                    return;
                }
                if (key.startsWith("multiplayer.player.joined") || key.startsWith("multiplayer.player.left")) {
                    return;
                }
            }
            this.chatLogPublisher.addMessage("Server", text, "server");
        });
        ServerPlayConnectionEvents.JOIN.register((handler, sender, server) -> {
            this.chatLogPublisher.addMessage(handler.player.getScoreboardName(), "joined the game", "join");
        });
        ServerPlayConnectionEvents.DISCONNECT.register((handler, server) -> {
            this.chatLogPublisher.addMessage(handler.player.getScoreboardName(), "left the game", "leave");
        });

        ServerTickEvents.END_SERVER_TICK.register(new TickEndListener());
    }

    @Override
    public void startCallback() {
        this.updatePlayers = this.injector.getInstance(PlayerDataPublisher.class);
        this.updateWorldData = this.injector.getInstance(WebSettingsPublisher.class);
    }

    @Override
    public void stopCallback() {
        this.updatePlayers = null;
        this.updateWorldData = null;
    }

    @Override
    public String version() {
        return this.modContainer.getMetadata().getVersion().getFriendlyString();
    }

    @Override
    public boolean hasMod(final String id) {
        return FabricLoader.getInstance().isModLoaded(id);
    }

    private final class TickEndListener implements ServerTickEvents.EndTick {
        private long tick = 0;

        @Override
        public void onEndTick(final MinecraftServer server) {
            if (this.tick % 5 == 0) {
                if (SquaremapFabric.this.updatePlayers != null) {
                    SquaremapFabric.this.updatePlayers.run();
                }
            }

            if (this.tick % 20 == 0) {
                if (this.tick % 100 == 0) {
                    if (SquaremapFabric.this.updateWorldData != null) {
                        SquaremapFabric.this.updateWorldData.run();
                    }
                }

                for (final MapWorldInternal mapWorld : SquaremapFabric.this.worldManager.worlds()) {
                    ((FabricMapWorld) mapWorld).tickEachSecond(this.tick);
                }
            }

            this.tick++;
        }
    }

    private static final class ClientLifecycleListeners {
        private final FabricFluidColorExporter fluidColorExporter;
        private final SquaremapCommon squaremap;

        @Inject
        ClientLifecycleListeners(
            final FabricFluidColorExporter fluidColorExporter,
            final SquaremapCommon squaremap
        ) {
            this.fluidColorExporter = fluidColorExporter;
            this.squaremap = squaremap;
        }

        void register() {
            ClientLifecycleEvents.CLIENT_STARTED.register($ -> this.squaremap.updateCheck());
            ClientLifecycleEvents.CLIENT_STOPPING.register($ -> this.squaremap.shutdown());

            final AtomicBoolean exportedFluids = new AtomicBoolean(false);
            ClientTickEvents.START_LEVEL_TICK.register((clientLevel) -> {
                if (!exportedFluids.getAndSet(true)) {
                    this.fluidColorExporter.export(clientLevel.registryAccess());
                }
            });
            ClientPlayConnectionEvents.DISCONNECT.register(($, $$) -> exportedFluids.set(false));
        }
    }
}
