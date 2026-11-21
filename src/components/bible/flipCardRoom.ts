// The flip card lives INSIDE `.pipeline-zoom-wrapper` (CSS `zoom: --app-zoom`), so its CSS px (width, translate)
// are multiplied by the zoom on screen. window.innerWidth, clientX, getBoundingClientRect and --ad-dock-w are all
// SCREEN px. Divide screen px by the zoom to get the card's own CSS px (same rule as NarrativeTimeline, A11).

/** Current app zoom read from the zoom wrapper's `--app-zoom` (1 when absent/invalid). */
export function readAppZoom(el: Element | null): number {
    if (!el || typeof getComputedStyle === 'undefined') return 1;
    return parseZoom(getComputedStyle(el).getPropertyValue('--app-zoom'));
}

/** `--app-zoom` string → a positive number (1 when absent/invalid). */
export function parseZoom(raw: string): number {
    const z = parseFloat(raw);
    return Number.isFinite(z) && z > 0 ? z : 1;
}

/** Screen px → the zoomed element's CSS px. */
export function toZoomedPx(screenPx: number, zoom: number): number {
    return zoom > 0 ? screenPx / zoom : screenPx;
}

/** Free width left of a docked AD, in the card's CSS px. */
export function freeRoomPx(innerWidth: number, dockW: number, zoom: number): number {
    return toZoomedPx(innerWidth - dockW, zoom);
}
