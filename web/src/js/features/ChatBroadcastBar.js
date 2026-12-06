import { showToast } from "./Toast.js";
import { getAdminPassword, isAdminLoggedIn } from "./adminAccess.js";

/* The "Broadcast as [Server]" input under the chat box, visible only to a logged-in admin. */
export class ChatBroadcastBar {
    constructor() {
        let obs = null;
        const tryInject = () => {
            const chatBox = document.getElementById("mc-chat-box");
            if (!chatBox) {
                return;
            }
            let bar = document.getElementById("mc-chat-admin-bar");
            if (!bar) {
                bar = document.createElement("div");
                bar.id = "mc-chat-admin-bar";
                bar.className = "mc-chat-admin-bar";
                bar.style.display = "none";
                bar.innerHTML = `
                    <input type="text" id="mc-chat-broadcast-input" class="mc-input" placeholder="Broadcast as [Server]..." maxlength="256">
                    <button type="button" id="mc-chat-broadcast-btn" class="mc-btn mc-btn-compact">Send</button>
                `;
                chatBox.appendChild(bar);

                const sendBtn = bar.querySelector("#mc-chat-broadcast-btn");
                let sending = false;
                const sendBroadcast = async () => {
                    const input = bar.querySelector("#mc-chat-broadcast-input");
                    const msg = input.value.trim();
                    if (sending || !msg || !isAdminLoggedIn()) {
                        return;
                    }
                    sending = true;
                    sendBtn.disabled = true;
                    try {
                        const res = await fetch("api/admin/broadcast", {
                            method: "POST",
                            headers: {
                                "Content-Type": "text/plain; charset=utf-8",
                                "X-Admin-Password": getAdminPassword(),
                            },
                            body: msg,
                        });
                        if (res.ok) {
                            input.value = "";
                        } else {
                            const err = await res.json().catch(() => ({}));
                            showToast(`Message not sent: ${err.error || `HTTP ${res.status}`}`, 3000);
                        }
                    } catch {
                        showToast("Message not sent: network error", 3000);
                    } finally {
                        sending = false;
                        sendBtn.disabled = false;
                    }
                };
                sendBtn.onclick = sendBroadcast;
                bar.querySelector("#mc-chat-broadcast-input").onkeydown = (e) => {
                    if (e.key === "Enter" && !e.repeat) {
                        void sendBroadcast();
                    }
                };
            }
            bar.style.display = isAdminLoggedIn() ? "flex" : "none";
            if (obs) {
                obs.disconnect();
                obs = null;
            }
        };
        obs = new MutationObserver(tryInject);
        obs.observe(document.body, { childList: true, subtree: true });
        this.update = tryInject;
        tryInject();
    }
}
