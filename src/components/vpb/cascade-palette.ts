/**
 * cascade-palette.ts — Single source of truth for every signal color.
 *
 * §3b + §3c: the cascade palette. Gold (structure) on top → Bronze (prompt) →
 * Nickel (audio) → Steel (image) at the bottom. Every dot, wire, glow, hover,
 * marker, and label references these values. NO raw rgba elsewhere.
 *
 * Each metal has:
 *   body — the saturated mid-tone (wire paint, dot fill)
 *   rim  — the dark contour (wire rim, dot border)
 *   core — the bright highlight (wire core, dot specular)
 *   w    — wire gauge (thickness): gold thickest → steel thinnest
 */

export interface Metal {
    body: string;
    rim:  string;
    core: string;
    /** Wire gauge (px) — gold thickest → steel thinnest */
    w:    number;
}

/* ── The four cascade metals ── */
export const GOLD:   Metal = { body: '#d2a23c', rim: '#3a2a08', core: '#fff0b0', w: 5.0 };
export const BRONZE: Metal = { body: '#b3793a', rim: '#301f0c', core: '#f3cd93', w: 4.2 };
export const NICKEL: Metal = { body: '#bcc3cd', rim: '#3a4048', core: '#ffffff', w: 3.6 };
export const STEEL:  Metal = { body: '#7f9fc4', rim: '#27384e', core: '#cdddf0', w: 3.0 };
/** Video output — not part of the cascade proper but needs a metal */
export const PURPLE: Metal = { body: '#a06ad0', rim: '#3a2a4a', core: '#e0c8ff', w: 3.6 };

/** Signal kind enum for type safety */
export type SignalKind = 'sequence' | 'prompt' | 'audio' | 'image' | 'video';

/** Metal by signal kind */
export const SIGNAL_METAL: Record<SignalKind, Metal> = {
    sequence: GOLD,
    prompt:   BRONZE,
    audio:    NICKEL,
    image:    STEEL,
    video:    PURPLE,
};

/** Resolve signal kind from a source handle id */
export function signalKindFromHandle(handle?: string | null): SignalKind {
    if (!handle) return 'sequence';
    if (handle === 'sequence-out')  return 'sequence';
    if (handle === 'prompt-out')    return 'prompt';
    if (handle === 'audio-out')     return 'audio';
    if (handle === 'video-out')     return 'video';
    // image family — all frame handles + image-out + style-out + reframed-out
    // ('reframed-out' = a modifier's image output; it's MEDIA, not sequence — without
    //  this it fell through to the gold 'sequence' fallback, painting modifier wires gold.)
    if (['first-frame', 'mid-frame', 'last-frame', 'grab-out', 'image-out', 'style-out', 'reframed-out'].includes(handle))
        return 'image';
    // GOLD = sequence ONLY. An unrecognized handle must NOT silently paint gold — default
    // it to the neutral media (image) kind so a wiring gap can't masquerade as a sequence.
    return 'image';
}

/** Metal for a given source handle */
export function metalForHandle(handle?: string | null): Metal {
    return SIGNAL_METAL[signalKindFromHandle(handle)];
}

/** Resolve signal kind from a target handle id */
export function signalKindFromTargetHandle(handle?: string | null): SignalKind {
    if (!handle) return 'sequence';
    if (handle === 'sequence-in')       return 'sequence';
    if (handle === 'prompt-in' || handle === 'prompt') return 'prompt';
    if (handle === 'sfx')               return 'audio';
    if (['frame-in', 'image-in', 'first', 'mid', 'last'].includes(handle)) return 'image';
    return 'sequence';
}

/* ── CSS-safe color strings (for inline styles / JS consumers) ── */

/** Body color at full opacity — wire body, dot fill */
export function bodyColor(metal: Metal, opacity = 1): string {
    return opacity >= 1 ? metal.body : hexToRgba(metal.body, opacity);
}

/** Rim color — wire rim, dot border */
export function rimColor(metal: Metal, opacity = 1): string {
    return opacity >= 1 ? metal.rim : hexToRgba(metal.rim, opacity);
}

/** Core/highlight color */
export function coreColor(metal: Metal, opacity = 1): string {
    return opacity >= 1 ? metal.core : hexToRgba(metal.core, opacity);
}

/** Glow shadow for a metal (subtle aura) */
export function glowShadow(metal: Metal, alpha = 0.25): string {
    return `0 0 12px ${hexToRgba(metal.body, alpha)}, 0 0 24px ${hexToRgba(metal.body, alpha * 0.4)}`;
}

/* ── Hex → rgba helper ── */
function hexToRgba(hex: string, alpha: number): string {
    const h = hex.replace('#', '');
    const r = parseInt(h.substring(0, 2), 16);
    const g = parseInt(h.substring(2, 4), 16);
    const b = parseInt(h.substring(4, 6), 16);
    return `rgba(${r},${g},${b},${alpha})`;
}
