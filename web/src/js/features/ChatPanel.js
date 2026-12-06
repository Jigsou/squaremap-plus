import { fetchJSON } from "../util/fetch.ts";
import { escapeHtml } from "../util/escapeHtml.js";

function formatChatTime(ms) {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/* The live server chat box (Chat button, bottom left). */
export class ChatPanel {
    constructor() {
        this.buildChatUI();
        this.chatTimer = window.setInterval(() => this.refresh(), 2000);
        this.refresh();
    }

    buildChatUI() {
        this.chatToggle = document.createElement("button");
        this.chatToggle.id = "mc-chat-toggle";
        this.chatToggle.type = "button";
        this.chatToggle.textContent = "Chat";
        this.chatToggle.addEventListener("click", (e) => {
            e.stopPropagation();
            this.chatBox.classList.toggle("open");
            this.chatToggle.classList.toggle("active", this.chatBox.classList.contains("open"));
            if (this.chatBox.classList.contains("open")) {
                this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
            }
        });

        this.chatBox = document.createElement("div");
        this.chatBox.id = "mc-chat-box";
        this.chatBox.addEventListener("click", (e) => e.stopPropagation());

        const header = document.createElement("div");
        header.className = "mc-chat-header";
        header.innerHTML = "<span>SERVER CHAT</span>";
        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "mc-icon-btn";
        closeBtn.title = "Close chat";
        closeBtn.setAttribute("aria-label", "Close chat");
        closeBtn.textContent = "✕";
        closeBtn.addEventListener("click", () => {
            this.chatBox.classList.remove("open");
            this.chatToggle.classList.remove("active");
        });
        header.appendChild(closeBtn);

        this.chatMessages = document.createElement("div");
        this.chatMessages.className = "mc-chat-messages";
        this.chatMessages.innerHTML = '<div class="mc-chat-empty">No recent messages</div>';

        this.chatBox.appendChild(header);
        this.chatBox.appendChild(this.chatMessages);

        document.body.appendChild(this.chatToggle);
        document.body.appendChild(this.chatBox);
    }

    refresh() {
        void fetchJSON("tiles/chat.json").then((json) => {
            if (!json || !Array.isArray(json.messages)) {
                return;
            }
            if (json.messages.length === 0) {
                this.chatMessages.innerHTML = '<div class="mc-chat-empty">No recent messages</div>';
                return;
            }
            const wasAtBottom =
                this.chatMessages.scrollHeight - this.chatMessages.scrollTop - this.chatMessages.clientHeight < 24;
            this.chatMessages.innerHTML = json.messages
                .map((m) => {
                    const t = formatChatTime(m.time);
                    if (m.type === "join" || m.type === "leave") {
                        return `<div class="mc-chat-line mc-chat-sys"><span class="mc-chat-time">${t}</span> ${escapeHtml(m.sender)} ${escapeHtml(m.message)}</div>`;
                    }
                    if (m.type === "death") {
                        return `<div class="mc-chat-line mc-chat-death"><span class="mc-chat-time">${t}</span> ${escapeHtml(m.message)}</div>`;
                    }
                    if (m.type === "server") {
                        const prefix = m.sender ? `[${escapeHtml(m.sender)}] ` : "";
                        return `<div class="mc-chat-line mc-chat-server"><span class="mc-chat-time">${t}</span> <strong>${prefix}</strong>${escapeHtml(m.message)}</div>`;
                    }
                    return `<div class="mc-chat-line"><span class="mc-chat-time">${t}</span> <strong>&lt;${escapeHtml(m.sender)}&gt;</strong> ${escapeHtml(m.message)}</div>`;
                })
                .join("");
            if (wasAtBottom) {
                this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
            }
        });
    }

    remove() {
        clearInterval(this.chatTimer);
        this.chatToggle.remove();
        this.chatBox.remove();
    }
}
