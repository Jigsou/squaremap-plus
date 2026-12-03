package xyz.jpenilla.squaremap.common.web;

import com.google.inject.Inject;
import com.google.inject.Singleton;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.Map;
import org.checkerframework.checker.nullness.qual.NonNull;
import org.checkerframework.checker.nullness.qual.Nullable;
import org.checkerframework.framework.qual.DefaultQualifier;
import xyz.jpenilla.squaremap.common.SquaremapDirectories;
import xyz.jpenilla.squaremap.common.util.Json;

@DefaultQualifier(NonNull.class)
@Singleton
public final class ChatLogPublisher {
    private static final int MAX_MESSAGES = 50;
    private static volatile @Nullable ChatLogPublisher INSTANCE;
    private final SquaremapDirectories directories;
    private final WebJsonStore jsonStore;
    private final Deque<Map<String, Object>> messages = new ArrayDeque<>();

    @Inject
    public ChatLogPublisher(final SquaremapDirectories directories, final WebJsonStore jsonStore) {
        this.directories = directories;
        this.jsonStore = jsonStore;
        INSTANCE = this;
        this.publish();
    }

    public static @Nullable ChatLogPublisher instance() {
        return INSTANCE;
    }

    public synchronized void addMessage(final String sender, final String message, final String type) {
        final Map<String, Object> entry = new LinkedHashMap<>();
        entry.put("time", System.currentTimeMillis());
        entry.put("sender", sender);
        entry.put("message", message);
        entry.put("type", type);
        this.messages.addLast(entry);
        while (this.messages.size() > MAX_MESSAGES) {
            this.messages.removeFirst();
        }
        this.publish();
    }

    private void publish() {
        final Map<String, Object> root = new LinkedHashMap<>();
        root.put("messages", new ArrayList<>(this.messages));
        this.jsonStore.put(this.directories.tilesDirectory().resolve("chat.json"), Json.gson().toJson(root));
    }
}
