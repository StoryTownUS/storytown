/* ═══════════════════════════════════════════════════════════════
   Picture settings — the registry + the functions everyone calls
   ───────────────────────────────────────────────────────────────
   TO ADD A MODEL: write its spec file in this folder, then add ONE
   import line + ONE array entry below. Everything else (image tool,
   AD, manifest) finds it by itself.

   `pictureValuesToSend` / `pictureApiFields` always return a value for
   EVERY non-info field — the person's choice when it is valid, otherwise
   the maker's default — so nothing is ever left to a hidden default.
   `pictureRefusal` is the LOUD check the AD runs before saving: plain
   words for why a value can't be taken, or null when it can.
   ═══════════════════════════════════════════════════════════════ */

import type { PictureField, PictureSpec, PictureValues } from './types';
import { falFluxKontextSpec } from './fal-flux-kontext';
import { falClarityUpscaleSpec } from './fal-clarity-upscale';
import { falFluxFillSpec } from './fal-flux-fill';
import { openaiSpec } from './openai';
import { falNanoBananaSpec } from './fal-nano-banana';
import { falQwenAnglesSpec } from './fal-qwen-angles';
import { falTopazUpscaleSpec } from './fal-topaz-upscale';
import { nanoBananaSpec } from './nano-banana';
import { falFaceEnhanceSpec } from './fal-face-enhance';
import { falSeedreamEditSpec } from './fal-seedream-edit';
import { falRecraftV4Spec } from './fal-recraft-v4';
import { falGptImageSpec } from './fal-gpt-image';

// ONE import line per model — the 9 spec bots each add one line here.
const SPECS: PictureSpec[] = [
    falFluxKontextSpec,
    falClarityUpscaleSpec,
    falFluxFillSpec,
    openaiSpec,
    falNanoBananaSpec,
    falQwenAnglesSpec,
    falTopazUpscaleSpec,
    nanoBananaSpec,
    falFaceEnhanceSpec,
    falSeedreamEditSpec,
    falRecraftV4Spec,
    falGptImageSpec,
];

/** Keyed by Studio-Bridge provider id. */
export const PICTURE_SPECS: Record<string, PictureSpec> = Object.fromEntries(SPECS.map((s) => [s.providerId, s]));

export function pictureSpec(providerId: string | undefined | null): PictureSpec | null {
    return (providerId && PICTURE_SPECS[providerId]) || null;
}

/** Is this a value the field's kind and range actually accept? */
function fieldAccepts(field: PictureField, v: unknown): boolean {
    switch (field.kind) {
        case 'slider':
            return typeof v === 'number' && Number.isFinite(v) && v >= field.min && v <= field.max;
        case 'onoff':
            return typeof v === 'boolean';
        case 'choice':
            return typeof v === 'string' && field.options.some((o) => o.value === v);
        case 'text':
            return typeof v === 'string';
        default:
            return false;
    }
}

/**
 * The values that will be SENT, keyed by field key: the person's choice if
 * valid, else the maker's default — for EVERY non-info field. Null when the
 * model has no spec.
 */
/** The providerOptions a picked model must carry so the model that RUNS is the one on screen:
 *  its exact model id (Nano Banana 2 vs Pro share a provider) + its picture settings as sent.
 *  ONE rule for the image tool and the Storyboard (Maya test #42). Undefined = nothing to add. */
export function pickedModelOptions(
    eng: { providerId: string; modelId: string } | undefined | null,
    chosen?: PictureValues,
): Record<string, unknown> | undefined {
    if (!eng) return undefined;
    const prompt = pictureValuesToSend(eng.providerId, chosen) ?? {};
    const model = eng.modelId === eng.providerId ? {} : { model: eng.modelId };
    if (!Object.keys(prompt).length && !Object.keys(model).length) return undefined;
    return { ...model, ...prompt };
}

export function pictureValuesToSend(providerId: string | undefined | null, chosen?: PictureValues): PictureValues | null {
    const spec = pictureSpec(providerId);
    if (!spec) return null;
    const out: PictureValues = {};
    for (const f of spec.fields) {
        if (f.kind === 'info') continue;
        const v = chosen?.[f.key];
        out[f.key] = fieldAccepts(f, v) ? (v as number | boolean | string) : f.def;
    }
    return out;
}

/**
 * The same values keyed by `sendAs` — what a manifest puts in the request
 * body. Null when the model has no spec. Info fields are NEVER sent.
 */
export function pictureApiFields(providerId: string | undefined | null, chosen?: PictureValues): Record<string, number | boolean | string> | null {
    const spec = pictureSpec(providerId);
    if (!spec) return null;
    const sent = pictureValuesToSend(providerId, chosen)!; // non-null: spec exists
    const out: Record<string, number | boolean | string> = {};
    for (const f of spec.fields) {
        if (f.kind === 'info') continue;
        out[f.sendAs] = sent[f.key];
    }
    return out;
}

/**
 * Check values against a model's spec — a LOUD plain-words reason when one
 * can't be taken, null when all are fine (or nothing was given).
 */
export function pictureRefusal(modelName: string, providerId: string, values?: PictureValues | null): string | null {
    if (!values || Object.keys(values).length === 0) return null;
    const spec = pictureSpec(providerId);
    if (!spec) return `No picture settings are on record for ${modelName} — what it accepts isn't known yet.`;
    const labels = spec.fields.map((f) => f.label).join(', ');
    for (const [key, v] of Object.entries(values)) {
        const field = spec.fields.find((f) => f.key === key);
        if (!field) return `${modelName} has no '${key}' setting; it has: ${labels || 'none'}.`;
        switch (field.kind) {
            case 'info':
                return `${modelName}'s ${field.label} can't be changed — it's a fixed fact about the model.`;
            case 'slider':
                if (typeof v !== 'number' || !Number.isFinite(v)) return `${modelName}'s ${field.label} expects a number, got ${JSON.stringify(v) ?? String(v)}.`;
                if (v < field.min || v > field.max) return `${modelName}'s ${field.label} goes from ${field.min} to ${field.max}, maker's default ${field.def}.`;
                break;
            case 'onoff':
                if (typeof v !== 'boolean') return `${modelName}'s ${field.label} expects On or Off (true/false), got ${JSON.stringify(v) ?? String(v)}.`;
                break;
            case 'choice': {
                const labelsList = field.options.map((o) => o.label).join(', ');
                if (typeof v !== 'string' || !field.options.some((o) => o.value === v)) return `${modelName}'s ${field.label} must be one of: ${labelsList}.`;
                break;
            }
            case 'text':
                if (typeof v !== 'string') return `${modelName}'s ${field.label} expects text, got ${JSON.stringify(v) ?? String(v)}.`;
                break;
        }
    }
    return null;
}

/** Slider position (0–100) ↔ value, with the maker's default at the CENTER (owner: cooking sliders sit
 *  centered on the maker's default). Left half = min→default, right half = default→max. */
export function strengthToPos(v: number, s: { min: number; max: number; def: number }): number {
    // A default sitting ON the min (e.g. Topaz Face creativity, maker default 0)
    // has no left half — the collapsed side maps flat to 0, never NaN.
    const left = s.def > s.min ? ((v - s.min) / (s.def - s.min)) * 50 : 0;
    const right = s.def < s.max ? ((v - s.def) / (s.max - s.def)) * 50 : 0;
    return v <= s.def ? left : 50 + right;
}
export function posToStrength(pos: number, s: { min: number; max: number; step: number; def: number }): number {
    const raw = pos <= 50 ? s.min + (pos / 50) * (s.def - s.min) : s.def + ((pos - 50) / 50) * (s.max - s.def);
    const v = Math.round(raw / s.step) * s.step;
    return Math.min(s.max, Math.max(s.min, Number(v.toFixed(2))));
}

export type { PictureField, PictureSpec, PictureValues };
export { showWhen } from './types';
