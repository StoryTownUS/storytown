/* ═══════════════════════════════════════════════════════════════
   Picture settings — fal-clarity-upscale (Clarity Upscaler, fal.ai)

   The detail/realism upscale engine that also serves as the Face
   Enhancement finisher. Its prompt settings used to be hidden: no
   prompt was sent, so the maker's default words
   "masterpiece, best quality, highres" applied silently, and
   creativity 0.35 / resemblance 0.6 / steps 18 were hard-coded.
   Every field below is now visible in the image tool, settable by
   the AD, and always sent explicitly.

   Numbers, ranges and defaults come from the maker's API page ONLY:
   https://fal.ai/models/fal-ai/clarity-upscaler/api
   (same schema mirrored at
   https://fal.ai/models/fal-ai/clarity-upscaler/llms.txt and
   https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/clarity-upscaler)
   ═══════════════════════════════════════════════════════════════ */

import type { PictureSpec } from './types';

export const falClarityUpscaleSpec: PictureSpec = {
    providerId: 'fal-clarity-upscale',
    source: 'https://fal.ai/models/fal-ai/clarity-upscaler/api',
    fields: [
        { kind: 'text', key: 'prompt', label: 'Prompt', sendAs: 'prompt', def: 'masterpiece, best quality, highres' },
        { kind: 'text', key: 'avoid', label: 'Avoid', sendAs: 'negative_prompt', def: '(worst quality, low quality, normal quality:2)' },
        // Slider `step` values are UI granularity only — the maker's page publishes ranges
        // and defaults, never steps. Ranges and defaults above are the maker's own numbers.
        { kind: 'slider', key: 'promptStrength', label: 'Prompt strength', sendAs: 'guidance_scale', min: 0, max: 20, step: 0.5, def: 4 },
        { kind: 'slider', key: 'creativity', label: 'Creativity', sendAs: 'creativity', min: 0, max: 1, step: 0.05, def: 0.35 },
        { kind: 'slider', key: 'resemblance', label: 'Resemblance', sendAs: 'resemblance', min: 0, max: 1, step: 0.05, def: 0.6 },
        { kind: 'slider', key: 'steps', label: 'Steps', sendAs: 'num_inference_steps', min: 4, max: 50, step: 1, def: 18 },
        // `upscale_factor` — the maker's actual wire key for the upscale amount
        // (range 1–4, default 2: https://fal.ai/models/fal-ai/clarity-upscaler).
        // The manifest used to send an unknown `scale` key that fal silently
        // ignored, so every run ran at the maker default 2× regardless of what
        // was chosen. Old saved options may carry `scale`; the manifest reads it
        // as a legacy alias only — the wire carries `upscale_factor`.
        { kind: 'slider', key: 'upscaleFactor', label: 'Upscale factor', sendAs: 'upscale_factor', min: 1, max: 4, step: 0.5, def: 2 },
    ],
};
