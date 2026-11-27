/* ═══════════════════════════════════════════════════════════════
   Picture settings — FLUX.1 Kontext [pro] (via fal.ai)
   ───────────────────────────────────────────────────────────────
   Moved UNCHANGED from lib/picture-prompt-settings.ts (2026-10-22).
   Numbers come from the maker's API page (the `source`):
     guidance_scale 1–20, default 3.5, step 0.5
     enhance_prompt default false
   ═══════════════════════════════════════════════════════════════ */

import type { PictureSpec } from './types';

export const falFluxKontextSpec: PictureSpec = {
    providerId: 'fal-flux-kontext',
    fields: [
        { kind: 'slider', key: 'promptStrength', label: 'Prompt strength', sendAs: 'guidance_scale', min: 1, max: 20, step: 0.5, def: 3.5 },
        { kind: 'onoff', key: 'promptRewrite', label: 'Prompt rewrite', sendAs: 'enhance_prompt', def: false },
    ],
    source: 'https://fal.ai/models/fal-ai/flux-pro/kontext/llms.txt',
};
