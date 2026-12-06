/**
 * Enter in a text field of the menu presses the most likely "submit" button of that block.
 *
 * @param {{ onZoneNameEnter: () => void }} options  Enter in the zone name field saves the zone.
 */
export function initEnterToSubmit({ onZoneNameEnter }) {
    document.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.defaultPrevented) {
            return;
        }
        const target = e.target;
        if (!(target instanceof HTMLInputElement)) {
            return;
        }
        if (target.type === "checkbox" || target.type === "radio" || target.type === "color") {
            return;
        }
        if (target.id === "mc-chat-broadcast-input") {
            return;
        }
        if (target.id === "mc-zone-name-input") {
            // Never fall back to Draw/Cancel or the conflict buttons (Discard) from the name field.
            e.preventDefault();
            if (!e.repeat) {
                onZoneNameEnter();
            }
            return;
        }
        if (!target.closest("#sidebar")) {
            return;
        }

        const scope =
            target.closest(".mc-input-row") ||
            target.closest(".mc-admin-pwd-box") ||
            target.closest(".mc-admin-upgrades") ||
            target.closest(".mc-tool-body") ||
            target.closest("fieldset");
        if (!scope) {
            return;
        }

        const findSubmitBtn = (root) => {
            const buttons = Array.from(root.querySelectorAll("button:not([disabled])")).filter(
                (b) =>
                    b.offsetParent !== null &&
                    !b.classList.contains("mc-admin-collapse-btn") &&
                    !b.classList.contains("mc-mini-del") &&
                    !b.classList.contains("mc-mini-edit") &&
                    b.id !== "mc-zone-undo-btn" &&
                    b.id !== "mc-zone-draw-btn",
            );
            if (buttons.length === 0) {
                return null;
            }
            return (
                buttons.find((b) => b.classList.contains("active")) ||
                buttons.find((b) =>
                    /login|unlock|save|update|set|add|go|send|apply|confirm/i.test(b.textContent || ""),
                ) ||
                buttons[buttons.length - 1]
            );
        };

        const btn = findSubmitBtn(scope) || (scope.parentElement ? findSubmitBtn(scope.parentElement) : null);
        if (btn) {
            e.preventDefault();
            btn.click();
        }
    });
}
