/* SOURCE-SIZE TRUTH (owner 2026-12-08, proof runs on shot 1A Take 1): every Finish / Upscale / Reimagine / pay-card path
   reads the clip's MEASURED pixels — the same numbers its take label shows ("Take 1 · 1472 × 624") — never the size the
   shot asked for (1280 × 720), the project's shape, or the asset's first take. Unmeasured → measured once from the file
   (the app's own probe) and stored on the take; unreadable → the run is refused in plain words. Pure. */
export const SIZE_UNREAD = "I can't read this clip's size — open it once in the viewer";

export interface Px { w: number; h: number }
/** A take (or a takeless asset) as stored: its probed width/height. */
export interface MeasuredTake { width?: number; height?: number }

/** THE source size of a take — its probed pixels, or null when it was never measured. */
export function sourceSizeOf(t: MeasuredTake | null | undefined): Px | null {
    return t?.width && t.height && t.width > 0 && t.height > 0 ? { w: t.width, h: t.height } : null;
}

/** Measure once: the stored size, else the file's probed size (stored back on the take through `store`), else the
 *  plain refusal. `probe` = the app's own media probe (clip-ai `probeMedia`) of THAT take's file. */
export async function measuredSourceSize(t: MeasuredTake | null | undefined, probe: () => Promise<MeasuredTake>, store?: (s: Px) => void): Promise<Px | { error: string }> {
    const known = sourceSizeOf(t);
    if (known) return known;
    const read = sourceSizeOf(await probe().catch(() => ({})));
    if (!read) return { error: SIZE_UNREAD };
    store?.(read);
    return read;
}
