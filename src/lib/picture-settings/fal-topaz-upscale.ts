/* ═══════════════════════════════════════════════════════════════
   Picture settings — Topaz Generative Upscale (via fal.ai)
   ───────────────────────────────────────────────────────────────
   Numbers come from the maker's API page (the `source`), fetched
   2026-10-22. Every field below is quoted from that page:

     model        — choice of 9, maker's default "Wonder 3"
                    (Wonder 3.5 / Wonder 3 / Wonder 2 / Wonder /
                    Recover 3 / Standard MAX / Redefine / Recovery V2 /
                    Recovery)
     creativity   — integer, range 1–6, Redefine ONLY. fal publishes
                    NO default → we choose 3 (middle of the range)
                    and always send it, so nothing rides on a hidden
                    default.
     texture      — integer, range 1–5, Redefine ONLY. NO maker
                    default → we choose 3 (middle of the range).
     prompt       — text, max 1024 chars, Redefine ONLY. Default ''
                    (no prompt = no guidance).
     autoprompt   — boolean, Redefine ONLY. fal publishes NO default →
                    off unless the person turns it on (never fire an
                    auto-written prompt they didn't ask for).
     sharpen      — float, range 0.0–1.0, Redefine ONLY. NO maker
                    default → we choose 0.5 (middle of the range).
     denoise      — float, range 0.0–1.0, Redefine ONLY. NO maker
                    default → we choose 0.5 (middle of the range).
     detail       — float, range 0.0–1.0, Recovery V2 ONLY. NO maker
                    default → we choose 0.5 (middle of the range).
     enhancement_strength — enum "low" | "medium" | "high", Wonder 3
                    and Wonder 3.5 ONLY. NO maker default — the maker
                    says "When omitted, Topaz auto-configures it" →
                    we always send the chosen value, ours defaults to
                    'medium' (middle of the three).
     subject_detection — enum "All" | "Foreground" | "Background",
                    maker default "All". Applies to Wonder 3, Recovery
                    and Recovery V2.
     face_enhancement          — boolean, maker default true.
     face_enhancement_creativity — float, range 0.0–1.0, maker default
                    0 ("0.0 means no creativity"). Ignored if face
                    enhancement is disabled.
     face_enhancement_strength   — float, range 0.0–1.0, maker default
                    0.8. Ignored if face enhancement is disabled.
     crop_to_fill              — boolean, maker default false.

   Which model uses which field ships as the spec's info fields
   (read-only, never sent): the Redefine-only group (creativity,
   texture, prompt, autoprompt, sharpen, denoise), Enhancement
   strength (Wonder 3 / 3.5), Subject detection (Wonder 3, Recovery,
   Recovery V2) and Detail (Recovery V2). The face fields and
   crop_to_fill carry no model restriction on the maker's page.
   ═══════════════════════════════════════════════════════════════ */

import type { PictureSpec } from './types';

const TOPAZ_MODELS = ['Wonder 3.5', 'Wonder 3', 'Wonder 2', 'Wonder', 'Recover 3', 'Standard MAX', 'Redefine', 'Recovery V2', 'Recovery'] as const;

export const falTopazUpscaleSpec: PictureSpec = {
    providerId: 'fal-topaz-upscale',
    fields: [
        { kind: 'choice', key: 'model', label: 'Model', sendAs: 'model', options: TOPAZ_MODELS.map((m) => ({ value: m, label: m })), def: 'Wonder 3' },
        // ── faces — all models ──
        { kind: 'onoff', key: 'faceEnhancement', label: 'Face enhancement', sendAs: 'face_enhancement', def: true },
        { kind: 'slider', key: 'faceCreativity', label: 'Face creativity', sendAs: 'face_enhancement_creativity', min: 0, max: 1, step: 0.05, def: 0 },
        { kind: 'slider', key: 'faceStrength', label: 'Face strength', sendAs: 'face_enhancement_strength', min: 0, max: 1, step: 0.05, def: 0.8 },
        // ── Wonder 3 / 3.5 ──
        { kind: 'choice', key: 'enhancementStrength', label: 'Enhancement strength', sendAs: 'enhancement_strength', options: [{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }], def: 'medium', hint: 'Used by Wonder 3 and 3.5 only.' },
        { kind: 'info', key: 'wonderOnly', label: 'Wonder 3 & 3.5 only', text: 'Enhancement strength is used by the Wonder 3 and Wonder 3.5 models only; the other Topaz models ignore it. The maker auto-configures it when omitted — here it is always sent.' },
        // ── Wonder 3, Recovery, Recovery V2 ──
        { kind: 'choice', key: 'subjectDetection', label: 'Subject detection', sendAs: 'subject_detection', options: [{ value: 'All', label: 'All' }, { value: 'Foreground', label: 'Foreground' }, { value: 'Background', label: 'Background' }], def: 'All', hint: 'Used by Wonder 3 and Recovery only.' },
        { kind: 'info', key: 'subjectDetectionModels', label: 'Wonder 3, Recovery, Recovery V2', text: 'Subject detection is used by the Wonder 3, Recovery and Recovery V2 models only; the other Topaz models ignore it.' },
        // ── Redefine ──
        { kind: 'slider', key: 'creativity', label: 'Creativity', sendAs: 'creativity', min: 1, max: 6, step: 1, def: 3 },
        { kind: 'slider', key: 'texture', label: 'Texture', sendAs: 'texture', min: 1, max: 5, step: 1, def: 3 },
        { kind: 'text', key: 'prompt', label: 'Prompt', sendAs: 'prompt', def: '' },
        { kind: 'onoff', key: 'autoprompt', label: 'Autoprompt', sendAs: 'autoprompt', def: false },
        { kind: 'slider', key: 'sharpen', label: 'Sharpen', sendAs: 'sharpen', min: 0, max: 1, step: 0.05, def: 0.5 },
        { kind: 'slider', key: 'denoise', label: 'Denoise', sendAs: 'denoise', min: 0, max: 1, step: 0.05, def: 0.5 },
        { kind: 'info', key: 'redefineOnly', label: 'Redefine only', text: 'Creativity, Texture, Prompt, Autoprompt, Sharpen and Denoise are used by the Redefine model only; the other Topaz models ignore them.' },
        // ── Recovery V2 ──
        { kind: 'slider', key: 'detail', label: 'Detail', sendAs: 'detail', min: 0, max: 1, step: 0.05, def: 0.5 },
        { kind: 'info', key: 'recoveryV2Only', label: 'Recovery V2 only', text: 'Detail is used by the Recovery V2 model only; the other Topaz models ignore it.' },
        // ── framing — all models ──
        { kind: 'onoff', key: 'cropToFill', label: 'Crop to fill', sendAs: 'crop_to_fill', def: false },
    ],
    source: 'https://fal.ai/models/topaz/upscale/image/generative/llms.txt',
};
