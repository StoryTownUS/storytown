/* ═══════════════════════════════════════════════════════════════
   aspect-options.ts — ONE list of aspect ratios for NEW images.

   Shared by the image editor (ImageEditLightbox.tsx — Generate / Recreate)
   and the storyboard (VpbHeader top bar, VpbShotCard per-shot override,
   ImageEngineSelect), so "16:9" means the same six choices everywhere
   (Alejandro, 2026-10-11: "it needs to be the same thing everywhere").

   Only ratios the image models actually accept (nano-banana manifest).
   ═══════════════════════════════════════════════════════════════ */

export interface AspectOption {
    /** Value sent as aspectRatio ('auto' = keep the current/source shape). */
    v: string;
    label: string;
    hint: string;
}

export const ASPECTS: AspectOption[] = [
    { v: 'auto', label: 'Auto', hint: 'same shape as now' },
    { v: '16:9', label: '16:9', hint: 'wide' },
    { v: '9:16', label: '9:16', hint: 'tall' },
    { v: '1:1', label: '1:1', hint: 'square' },
    { v: '4:3', label: '4:3', hint: 'classic' },
    { v: '3:4', label: '3:4', hint: 'portrait' },
];

/** Aspect ratios offered for a per-shot override — no "Auto" (the shot already
 *  has a storyboard default; clearing the override is its own menu item). */
export const SHOT_ASPECTS: AspectOption[] = ASPECTS.filter(a => a.v !== 'auto');
