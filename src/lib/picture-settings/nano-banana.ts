/* ═══════════════════════════════════════════════════════════════
   Picture settings — Nano Banana (Google Gemini image models)
   ───────────────────────────────────────────────────────────────
   Covers the Studio-Bridge provider `nano-banana` (Nano Banana 2 =
   Gemini 3.1 Flash Image by default, Gemini 3 Pro Image on opt-in).
   Numbers and option lists come from the maker's docs page (the
   `source`), read 2026-10-22. Every option on that page, and where
   it lives:

   - prompt / reference images (image inputs) — structural, the
     manifest supplies them.
   - response_format.mime_type ("image/png"/"image/jpeg") — output
     encoding only; the manifest pins PNG (editor pipeline
     expectation, same as the FLUX manifests).
   - response_format.aspect_ratio + image size (1K/2K/4K) — shape;
     the manifest sends them in imageConfig from the editor's
     format picker.
   - generation_config.thinking_level — IN THE SPEC below: Thinking
     level. The page's controlling-thinking-levels table lists for
     Gemini 3.1 Flash Image: `minimal`, `high`; default `minimal`.
     Gemini 3 Pro Image is NOT in that table, so the manifest
     (src/lib/studio-bridge/manifests/nano-banana.ts) only puts
     thinking_level on the wire when the dispatched model id is
     gemini-3.1-flash-image — Pro never gets it, even though this one
     spec is shared by both models (same Studio-Bridge provider id).
     t_8ddb57e4: the image tool still shows this field regardless of
     which of the two models is picked — PictureField has no
     model-conditional visibility yet, so hiding it for Pro in the UI
     is a follow-up for whichever bot owns the image-editor panel,
     not this spec file.

   t_8ddb57e4 (Job 22): Search grounding (tools.googleSearch) was
   REMOVED from this spec. The maker's page: grounded responses
   return `search_suggestions` that the maker's Terms of Service
   require the product to display, and Story Town has no UI for
   that yet. Until that display exists, don't offer the setting and
   don't put it on the wire — re-add it here (and the matching wire
   code in the manifest) only once that UI lands.
   ═══════════════════════════════════════════════════════════════ */

import type { PictureSpec } from './types';

export const nanoBananaSpec: PictureSpec = {
    providerId: 'nano-banana',
    fields: [
        {
            kind: 'choice',
            key: 'thinkingLevel',
            label: 'Thinking level',
            sendAs: 'thinking_level',
            onlyModels: ['gemini-3.1-flash-image'], // Job 25: panel hides it for Nano Banana Pro (wire gate stays in the manifest)
            options: [
                { value: 'minimal', label: 'Minimal' },
                { value: 'high', label: 'High' },
            ],
            def: 'minimal',
        },
    ],
    source: 'https://ai.google.dev/gemini-api/docs/image-generation',
};
