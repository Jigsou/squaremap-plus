let toastEl = null;
let toastTimer = null;

export function showToast(message, durationMs = 1400) {
    if (!toastEl) {
        toastEl = document.createElement("div");
        toastEl.id = "mc-toast";
        toastEl.setAttribute("role", "status");
        toastEl.setAttribute("aria-live", "polite");
        document.body.appendChild(toastEl);
    }
    toastEl.textContent = message;
    toastEl.classList.add("show");
    if (toastTimer != null) {
        window.clearTimeout(toastTimer);
    }
    toastTimer = window.setTimeout(() => {
        toastEl?.classList.remove("show");
        toastTimer = null;
    }, durationMs);
}
