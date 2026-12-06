// Crisp 16x16 Minecraft-styled SVG waypoint icons (no emojis)
export const WAYPOINT_ICONS = [
    {
        id: "star",
        label: "Star",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 1.5l1.9 4.1 4.6.5-3.4 3.1.9 4.5L8 11.4 4 13.7l.9-4.5-3.4-3.1 4.6-.5z"/></svg>',
    },
    {
        id: "base",
        label: "Base",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 2L1.5 7.5H3.5V14H6.5V10H9.5V14H12.5V7.5H14.5L8 2z"/></svg>',
    },
    {
        id: "portal",
        label: "Portal",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M3 1.5h10v13H3v-13zm2.5 2.5v8h5V4h-5z"/></svg>',
    },
    {
        id: "farm",
        label: "Farm",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M7 2h2v3H7V2zM3.5 5.5H7v2.5H3.5V5.5zm5.5 0h3.5v2.5H9V5.5zM7 8.5h2V14H7V8.5z"/></svg>',
    },
    {
        id: "fortress",
        label: "Fortress",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M2 2h2.5v2.5H6.8V2h2.4v2.5h2.3V2H14v12H9.5v-3.5h-3V14H2V2z"/></svg>',
    },
    {
        id: "sword",
        label: "Combat",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M12.5 2H14v1.5L8.2 9.3l1.6 1.6-1.1 1.1-1.6-1.6-2 2L4 11.3l2-2-1.6-1.6 1.1-1.1 1.6 1.6L12.5 2z"/></svg>',
    },
    {
        id: "chest",
        label: "Storage",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M2 4h12v9H2V4zm1.5 1.5v2.5h3.2V7h2.6v1h3.2V5.5h-9zm0 4v2h9v-2H9.3v1H6.7v-1H3.5z"/></svg>',
    },
    {
        id: "spawn",
        label: "Spawn",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 1.5L9.8 6.2 14.5 8 9.8 9.8 8 14.5 6.2 9.8 1.5 8 6.2 6.2 8 1.5zm0 4.8a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4z"/></svg>',
    },
    {
        id: "diamond",
        label: "Mine / Shop",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M5 2.5h6L14.5 6.5 8 14 1.5 6.5 5 2.5z"/></svg>',
    },
    {
        id: "pin",
        label: "Marker",
        svg: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 1.5a4.5 4.5 0 0 0-4.5 4.5c0 3.2 4.5 8.5 4.5 8.5s4.5-5.3 4.5-8.5A4.5 4.5 0 0 0 8 1.5zm0 2.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"/></svg>',
    },
];

export function getIconSvg(iconId) {
    const found = WAYPOINT_ICONS.find((ic) => ic.id === iconId);
    return found ? found.svg : WAYPOINT_ICONS[0].svg;
}
