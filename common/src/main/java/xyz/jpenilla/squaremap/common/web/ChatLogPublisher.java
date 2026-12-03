package xyz.jpenilla.squaremap.common.web;

import com.google.gson.Gson;
import com.google.inject.Inject;
import com.google.inject.Singleton;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.checkerframework.checker.nullness.qual.NonNull;
import org.checkerframework.framework.qual.DefaultQualifier;

@DefaultQualifier(NonNull.class)
@Singleton
public final class ChatLogPublisher {
    private static final int MAX_MESSAGES = 50;
    private final Gson gson = new Gson();
    private final WebJsonStore jsonStore;
    private final Deque<Map<String, Object>> messages = new ArrayDeque<>();

    @Inject
    public ChatLogPublisher(final WebJsonStore jsonStore) {
        this.jsonStore = jsonStore;
        this.publish();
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
        this.jsonStore.publish("tiles/chat.json", this.gson.toJson(root));
    }
}
