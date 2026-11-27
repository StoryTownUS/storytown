/* ═══════════════════════════════════════════════════════════════
   aspect-options.ts — ONE list of aspect ratios (shapes) for NEW pictures and the project.

   Shared by the image editor (ImageEditLightbox.tsx — Generate / Recreate), the storyboard
   (Film menu Aspect, VpbShotCard per-shot override), the AD's setFrameShape (FRAME_SHAPES) and
   Safe lines' "Also for" (SAFE_ALSO_FOR), so "16:9" means the same choices everywhere
   (the owner, 2026-10-11: "it needs to be the same thing everywhere").

   Any shape here reaches the picture EXACTLY (owner GO 2026-11-25, shapes-menu): a picture model
   that lacks it is asked its nearest shape and the answer is trimmed (lib/shape-fit.ts). So a
   shape no model makes natively (2.39:1) belongs here too. Lock: shapes-menu-lock.test.ts.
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
    { v: '4:5', label: '4:5', hint: 'social portrait' },
    { v: '2.39:1', label: '2.39:1', hint: 'cinema widescreen' },
];

/** Aspect ratios offered for a per-shot override — no "Auto" (the shot already
 *  has a storyboard default; clearing the override is its own menu item). */
export const SHOT_ASPECTS: AspectOption[] = ASPECTS.filter(a => a.v !== 'auto');

/** The menu's words for a saved shape: its label, or "Custom (x:y)" for a shape not on the list (an old project). */
export function aspectLabel(v: string | null | undefined): string {
    if (!v) return '';
    return ASPECTS.find(a => a.v === v)?.label ?? `Custom (${v})`;
}

/** The list a menu shows for the saved shape `v`: ASPECTS, plus a "Custom (x:y)" row when `v` isn't on it. */
export function aspectsWith(v: string | null | undefined, list: AspectOption[] = ASPECTS): AspectOption[] {
    return !v || list.some(a => a.v === v) ? list : [...list, { v, label: aspectLabel(v), hint: 'saved on this project' }];
}
