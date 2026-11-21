/* ═══════════════════════════════════════════════════════════════
   Picture settings — FLUX.1 [pro] Fill (via fal.ai)
   ───────────────────────────────────────────────────────────────
   Mask-driven inpaint/outpaint. Numbers come from the maker's API
   page (the `source`), read 2026-10-22. Every field on that page,
   and where it landed:

   - prompt / image_url / mask_url (required) — structural, the
     manifest supplies them (lines 33–35, 64–70 of llms.txt).
   - enhance_prompt (boolean, default false, lines 60–62) — IN THE
     SPEC below: Prompt rewrite.
   - num_images (integer, default 1, range 1–4, lines 45–48) — not
     a feed/adherence setting (each generation gets the same input);
     the pipeline returns ONE image, and the manifest sends 1
     explicitly, so nothing is left to a hidden default.
   - output_format ("jpeg"/"png", default "jpeg", lines 50–53) —
     output encoding only; the manifest pins 'png' (editor pipeline
     expectation, same as the Kontext manifest).
   - safety_tolerance ("1"–"6", default "2", lines 55–58) — output
     safety-checker level, not fed to the model; the manifest sends
     2 explicitly.
   - seed (integer, NO default — random when unset, lines 37–39) —
     fed to the model, but the shape requires a default and we never
     invent a number; sending a fixed seed would freeze every rerun
     to one image. Left unsent = the maker's documented random.
   - sync_mode (boolean, default false, lines 41–43) — transport
     only (URL vs data URI), not a model setting.
   ═══════════════════════════════════════════════════════════════ */

import type { PictureSpec } from './types';

export const falFluxFillSpec: PictureSpec = {
    providerId: 'fal-flux-fill',
    fields: [
        { kind: 'onoff', key: 'promptRewrite', label: 'Prompt rewrite', sendAs: 'enhance_prompt', def: false },
    ],
    source: 'https://fal.ai/models/fal-ai/flux-pro/v1/fill/llms.txt',
};
