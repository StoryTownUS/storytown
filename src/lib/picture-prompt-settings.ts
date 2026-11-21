/* ═══════════════════════════════════════════════════════════════
   Picture prompt settings — THIN ADAPTER over lib/picture-settings/
   ───────────────────────────────────────────────────────────────
   The real shape moved to `src/lib/picture-settings/` (one spec file per
   model, one import line each). This file stays ONLY so the existing
   imports keep working (ImageEditLightbox, image-engine-store) until card
   B swaps the image-tool rows over; the manifest now goes through
   `pictureApiFields` directly.

   The old view knew two settings — Prompt strength + Prompt rewrite — so
   this adapter projects the richer PictureSpec onto that legacy shape.
   Same behaviour, same names, no caller broken.
   ═══════════════════════════════════════════════════════════════ */

import {
    PICTURE_SPECS,
    pictureSpec,
    pictureValuesToSend,
    pictureRefusal,
    strengthToPos,
    posToStrength,
    type PictureValues,
} from './picture-settings';

export { strengthToPos, posToStrength };
export type { PictureValues };

export interface PicturePromptSpec {
    /** Prompt strength (the maker's guidance / CFG): how strictly it follows the words. */
    strength?: { min: number; max: number; step: number; def: number };
    /** Prompt rewrite: whether the MODEL rewrites our words before it draws. */
    rewrite?: { def: boolean };
    /** Where the numbers come from. */
    source: string;
}

/** The old two-setting view of each spec (derived from picture-settings/). */
export const PICTURE_PROMPT_SPECS: Record<string, PicturePromptSpec> = Object.fromEntries(
    Object.values(PICTURE_SPECS).map((spec) => {
        const legacy: PicturePromptSpec = { source: spec.source };
        for (const f of spec.fields) {
            if (f.kind === 'slider' && f.key === 'promptStrength') legacy.strength = { min: f.min, max: f.max, step: f.step, def: f.def };
            if (f.kind === 'onoff' && f.key === 'promptRewrite') legacy.rewrite = { def: f.def };
        }
        return [spec.providerId, legacy];
    }),
);

export function picturePromptSpec(providerId: string | undefined | null): PicturePromptSpec | null {
    return (providerId && PICTURE_PROMPT_SPECS[providerId]) || null;
}

export interface PicturePromptValues { promptStrength?: number; promptRewrite?: boolean }

/** The values that will be SENT: the person's choice, else the maker's default. Null when the model has none.
 *  Accepts the full PictureValues shape too (the store keeps every key, not just the legacy two). */
export function picturePromptToSend(providerId: string | undefined | null, chosen?: PictureValues): Required<PicturePromptValues> | Partial<PicturePromptValues> | null {
    const sent = pictureValuesToSend(providerId, chosen as PictureValues | undefined);
    if (!sent) return null;
    const out: Partial<PicturePromptValues> = {};
    if (sent.promptStrength != null) out.promptStrength = sent.promptStrength as number;
    if (sent.promptRewrite != null) out.promptRewrite = sent.promptRewrite as boolean;
    return out;
}

/** Check an AD/user value against the model's own range — a LOUD reason when it can't take it, null when fine. */
export function picturePromptRefusal(modelName: string, providerId: string, v: PicturePromptValues): string | null {
    const values: PictureValues = {};
    if (v.promptStrength != null) values.promptStrength = v.promptStrength;
    if (v.promptRewrite != null) values.promptRewrite = v.promptRewrite;
    return pictureRefusal(modelName, providerId, values);
}

/** Re-exported so a caller that wants the full shape gets it in one place. */
export { PICTURE_SPECS, pictureSpec, pictureValuesToSend, pictureRefusal };
