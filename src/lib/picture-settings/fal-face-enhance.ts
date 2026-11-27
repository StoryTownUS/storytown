/* ═══════════════════════════════════════════════════════════════
   Picture settings — fal-face-enhance (Face Enhancement, fal.ai)
   ───────────────────────────────────────────────────────────────
   The pure face-retouch endpoint (fal-ai/image-editing/
   face-enhancement). Its settings used to be hidden: the manifest
   sent only image_url + output_format, so prompt adherence ran on
   the maker's silent defaults. Every field below is now visible in
   the image tool, settable by the AD, and always sent explicitly.

   Numbers come from the maker's API page ONLY (read 2026-10-22,
   same schema mirrored at …/llms.txt):
   https://fal.ai/models/fal-ai/image-editing/face-enhancement/api

   The maker page's remaining fields, and where they landed:
   - image_url (required) — structural; the manifest supplies it.
   - guidance_scale (float, default 3.5, range 0–20) — IN THE SPEC
     below: Prompt strength.
   - num_inference_steps (integer, default 30, range 1–50) — IN THE
     SPEC below: Steps.
   - safety_tolerance ("1"–"6", default "2") — output safety-checker
     level, not fed to the model (same treatment as FLUX.1 Fill);
     the manifest sends "2" explicitly, so nothing is left to a
     hidden default.
   - output_format ("jpeg"/"png", default "jpeg") — output encoding
     only; the manifest pins 'png' (editor pipeline expectation).
   - seed (integer, NO default — random when unset) — fed to the
     model, but the shape requires a default and no picture spec
     exposes seed; sending a fixed seed would freeze every rerun to
     one face result. Left unsent = the maker's documented random.
   - aspect_ratio / sync_mode — structural / transport, not model
     settings (this endpoint keeps the input's face framing).
   ═══════════════════════════════════════════════════════════════ */

import type { PictureSpec } from './types';

export const falFaceEnhanceSpec: PictureSpec = {
    providerId: 'fal-face-enhance',
    fields: [
        { kind: 'slider', key: 'promptStrength', label: 'Prompt strength', sendAs: 'guidance_scale', min: 0, max: 20, step: 0.5, def: 3.5 },
        { kind: 'slider', key: 'steps', label: 'Steps', sendAs: 'num_inference_steps', min: 1, max: 50, step: 1, def: 30 },
    ],
    source: 'https://fal.ai/models/fal-ai/image-editing/face-enhancement/api',
};
