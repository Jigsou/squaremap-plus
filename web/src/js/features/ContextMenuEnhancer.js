import { S } from "../Squaremap.js";

const PING_COOLDOWN_MS = 3000;

export class ContextMenuEnhancer {
    constructor() {
        this.pingTimer = null;
        this.initLivePingCooldown();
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
            const lastPingAt = S.upgrades?.pings?.lastPingAt || 0;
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
