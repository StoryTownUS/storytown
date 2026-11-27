/* ═══════════════════════════════════════════════════════════════
   t_d80c22d5 — lenses the 35 mm film way (owner 2026-10-29: "18 wide angle, 24 wide, 35 wide normal, 50 normal…").
   ONE table of lens names, read by the camera card's Lens row (first in Simple), the Blocking cone's label
   ("35mm · 54°") and the Model gets words ("35mm wide-normal lens", dance.ts lensWords).
   The lens itself is the SHOT LIST's focalLength (withShotList fills setup.lens); 'none' = 50mm normal (default).
   PURE: no React, no store, no randomness.
   ═══════════════════════════════════════════════════════════════ */
import type { Composition } from '@/lib/schema';
import type { FocalLengthId } from '@/lib/camera-vocabulary';
import { DEFAULT_LENS_MM, horizontalFov, lensMm } from './geometry';

/** The lens list the card shows, in mm order. '14mm' is not offered but still loads (old saves / the AD). */
const LENS_LIST: readonly FocalLengthId[] = ['18mm', '24mm', '28mm', '35mm', '50mm', '85mm', '135mm', '200mm'];

/** The film kind of a lens by its millimetres (full frame). Exact for every lens in the list; in-between mm get
 *  the nearest kind. */
export function lensKind(mm: number): string {
    if (mm < 21) return 'ultra-wide';
    if (mm < 32) return 'wide';
    if (mm < 43) return 'wide-normal';
    if (mm < 70) return 'normal';
    if (mm < 110) return 'portrait';
    if (mm < 170) return 'telephoto';
    return 'long telephoto';
}

/** "35mm wide-normal"; 'none' / nothing = "50mm normal (default)". */
export function lensName(lens: FocalLengthId | undefined | null): string {
    if (!lens || lens === 'none') return `${DEFAULT_LENS_MM}mm ${lensKind(DEFAULT_LENS_MM)} (default)`;
    const mm = lensMm(lens);
    return `${mm}mm ${lensKind(mm)}`;
}

/** The card's Lens choices (value = the shot list's focalLength id). */
export const LENS_CHOICES: readonly { value: FocalLengthId; label: string }[] = LENS_LIST.map((v) => ({ value: v, label: lensName(v) }));

/** The cone's label beside the camera: "35mm · 54°" (the real full-frame horizontal angle). */
export function lensAngleLabel(lens: FocalLengthId | undefined | null): string {
    const mm = lensMm(lens ?? undefined);
    return `${mm}mm · ${Math.round(horizontalFov(mm))}°`;
}

/** Single / Two-shot / Group worked out from how many people the shot is on. A saved Over the shoulder stays
 *  while two are picked (Advanced's In frame may override). */
export function compositionOfCount(count: number, saved: Composition | undefined | null): Composition {
    if (count >= 3) return 'group';
    if (count === 2) return saved === 'over-shoulder' ? 'over-shoulder' : 'two-shot';
    return 'single';
}
