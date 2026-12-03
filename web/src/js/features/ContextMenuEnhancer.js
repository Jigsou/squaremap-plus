import { S } from "../Squaremap.js";
import { showToast } from "./Toast.js";

const PING_COOLDOWN_MS = 3000;

export class ContextMenuEnhancer {
    constructor() {
        this.pingTimer = null;
        this.initLivePingCooldown();
        this.initCopyFeedback();
        this.initSafety();
    }

    initLivePingCooldown() {
        S.map.on("contextmenu", () => {
            queueMicrotask(() => this.startPingCooldownTicker());
        });
        document.addEventListener("click", () => {
            this.stopPingCooldownTicker();
        });
    }

    startPingCooldownTicker() {
        this.stopPingCooldownTicker();
        const update = () => {
            const menu = document.getElementById("mc-context-menu");
            if (!menu || menu.style.display === "none") {
                this.stopPingCooldownTicker();
                return;
            }
            const btn = menu.querySelector(".mc-ctx-ping");
            if (!btn) {
                return;
            }
            const lastPingAt = S.upgrades?.lastPingAt || 0;
            const remaining = PING_COOLDOWN_MS - (Date.now() - lastPingAt);
            if (remaining > 0) {
                btn.textContent = `● Ping here (${Math.ceil(remaining / 1000)}s)`;
                btn.disabled = true;
            } else {
                btn.textContent = "● Ping here";
                btn.disabled = false;
                this.stopPingCooldownTicker();
            }
        };

        update();
        this.pingTimer = window.setInterval(update, 200);
    }

    stopPingCooldownTicker() {
        if (this.pingTimer != null) {
            window.clearInterval(this.pingTimer);
            this.pingTimer = null;
        }
    }

    initCopyFeedback() {
        const menu = document.getElementById("mc-context-menu");
        if (!menu) {
            return;
        }
        menu.addEventListener("click", (e) => {
            const btn = e.target instanceof Element ? e.target.closest(".mc-ctx-item") : null;
            if (!btn) {
                return;
            }
            const text = btn.textContent || "";
            if (text.startsWith("Copy")) {
                showToast("Copied!");
            }
        });
    }

    initSafety() {
        const closeMenu = () => {
            S.sidebar?.features?.hideContextMenu?.();
            this.stopPingCooldownTicker();
        };
        S.map.on("movestart zoomstart", closeMenu);
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape") {
                closeMenu();
            }
        });
    }
}
