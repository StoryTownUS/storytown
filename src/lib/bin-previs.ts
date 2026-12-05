/* ═══════════════════════════════════════════════════════════════
   previs-3-print (2026-11-30) — a printed previs take is its OWN kind of Bin item ("Previs"), the bin-3d-sets pattern
   (lib/bin-set3d.ts): ONE card per take = the Previs file; its Motion guide (depth) is its part — hidden from the grid,
   shown by the card's Previs / Guide switch. A shot's takes stack on one card (bin-grouping ownerKey `previs:<shot>`).
   Keys: MediaKey.shotPrevis = `shot-previs-video:<pid>:<shotId>:<previs|guide>:<takeId>`. Pure; identity = mediaKey.
   ═══════════════════════════════════════════════════════════════ */

import type { BinAsset } from '@/lib/schema';

export const PREVIS_KEY_PREFIX = 'shot-previs-video:';
export type PrevisPart = 'previs' | 'guide';

/** previs | guide, or null when the key is not a printed previs file. */
export function previsPartOf(mediaKey: string): PrevisPart | null {
    if (!mediaKey?.startsWith(PREVIS_KEY_PREFIX)) return null;
    const part = mediaKey.split(':')[3];
    return part === 'previs' || part === 'guide' ? part : null;
}

/** The other file of the same take (previs ↔ guide). */
export function previsSiblingKey(mediaKey: string): string | null {
    const part = previsPartOf(mediaKey);
    if (!part) return null;
    const bits = mediaKey.split(':');
    bits[3] = part === 'previs' ? 'guide' : 'previs';
    return bits.join(':');
}

/** The Motion guide: a part of its take's card, never a loose card. */
export const isHiddenPrevisPart = (a: Pick<BinAsset, 'mediaKey'>): boolean => previsPartOf(a.mediaKey) === 'guide';
export const isPrevisCard = (a: Pick<BinAsset, 'mediaKey' | 'type'>): boolean => a.type === 'previs' && previsPartOf(a.mediaKey) === 'previs';

/** "4.0 s · 1280×704 · 24 fps" under the card's name. */
export function previsCardLine(t: { lengthS: number; width: number; height: number; fps: number }): string {
    return `${t.lengthS.toFixed(1)} s · ${t.width}×${t.height} · ${t.fps} fps`;
}
