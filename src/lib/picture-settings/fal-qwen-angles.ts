/* ═══════════════════════════════════════════════════════════════
   Picture settings — Qwen-Image-Edit-2511 Multiple-Angles (via fal.ai)
   ───────────────────────────────────────────────────────────────
   The model writes its OWN prompt from the angle (horizontal_angle /
   vertical_angle / zoom — structural camera inputs, the manifest
   supplies them from the Angle/Coverage presets). These are the
   knobs layered on top.

   Numbers come from the maker's API page (the `source`), read
   2026-10-22. Every field on that page, and where it landed:

   - horizontal_angle / vertical_angle / zoom (defaults 0 / 0 / 5,
     ranges 0–360 / −30–90 / 0–10) — camera structure, driven by the
     Angle/Coverage presets, not person-facing settings rows.
   - additional_prompt (string, optional) — IN THE SPEC below:
     Extra words (appended to the model's own prompt).
   - lora_scale (default 1, range 0–4) — IN THE SPEC: Angle strength.
   - image_size — output resolution; the manifest maps aspectRatio /
     explicit width+height.
   - guidance_scale (default 4.5, range 1–20) — IN THE SPEC:
     Prompt strength.
   - num_inference_steps (default 28, range 1–50) — IN THE SPEC: Steps.
   - acceleration ("none"/"regular", default "regular") — a speed
     knob, not prompt-changing; not sent (maker default applies).
   - negative_prompt (default "") — IN THE SPEC: Avoid.
   - seed (integer, NO default — random when unset) — IN THE SPEC as
     a text box. The shape requires a default and we never invent a
     number: the empty default is NOT sent (the maker's documented
     random); a value is sent as an integer (the manifest handles
     both, loudly rejecting non-numeric junk).
   - sync_mode (boolean, default false) — transport only.
   ═══════════════════════════════════════════════════════════════ */

import type { PictureSpec } from './types';

export const falQwenAnglesSpec: PictureSpec = {
    providerId: 'fal-qwen-angles',
    fields: [
        {
            kind: 'info',
            key: 'anglePrompt',
            label: 'Prompt',
            text: 'Qwen writes its own prompt from the angle you pick',
        },
        { kind: 'text', key: 'extraWords', label: 'Extra words', sendAs: 'additional_prompt', def: '' },
        { kind: 'slider', key: 'promptStrength', label: 'Prompt strength', sendAs: 'guidance_scale', min: 1, max: 20, step: 0.5, def: 4.5 },
        { kind: 'slider', key: 'angleStrength', label: 'Angle strength', sendAs: 'lora_scale', min: 0, max: 4, step: 0.1, def: 1 },
        { kind: 'text', key: 'avoid', label: 'Avoid', sendAs: 'negative_prompt', def: '' },
        { kind: 'slider', key: 'steps', label: 'Steps', sendAs: 'num_inference_steps', min: 1, max: 50, step: 1, def: 28 },
        { kind: 'text', key: 'seed', label: 'Seed', sendAs: 'seed', def: '' },
    ],
    source: 'https://fal.ai/models/fal-ai/qwen-image-edit-2511-multiple-angles/llms.txt',
};
