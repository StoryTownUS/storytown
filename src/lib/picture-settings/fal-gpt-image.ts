/* ═══════════════════════════════════════════════════════════════
   Picture settings — GPT Image 2.6 Sunburst / Flare (OpenAI, via fal.ai)
   ───────────────────────────────────────────────────────────────
   Field names, options and defaults copied verbatim from fal's own OpenAPI schema
   for all four endpoints (read 2026-12-11; identical on each except where noted):
     https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=openai/gpt-image-2.6/sunburst/text-to-image
     https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=openai/gpt-image-2.6/sunburst/edit
     https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=openai/gpt-image-2.6/flare/text-to-image
     https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=openai/gpt-image-2.6/flare/edit
   quality            auto|low|medium|high|xhigh|max   default high
   reasoning_effort   low|medium|high                  default high
   background         auto|transparent|opaque          default auto
   output_format      jpeg|png|webp (+gif, +svg on text-to-image)   default png
   enable_safety_checker  bool                         default true
   output_compression 0–100 or null (jpeg/webp only)   no default → blank = OMITTED
   NOT offered: gif / svg output (+ their frame_count / frame_duration_ms / svg_model) —
   a picture card, the durable bin and the video makers all expect one still raster picture.
   NOT offered: num_images (1–10, default 1) — the manifest sends 1: a run keeps ONE picture
   (GenerationResult.outputUrl), so more would bill pictures nobody sees. Add with multi-picture takes.
   Size is not here: it is the Picture size row (1K / 2K / 4K words → real pixels, pixel-table FAL_GPT_TABLE).
   ═══════════════════════════════════════════════════════════════ */

import type { PictureSpec } from './types';

export const falGptImageSpec: PictureSpec = {
    providerId: 'fal-gpt-image',
    fields: [
        {
            kind: 'choice',
            key: 'quality',
            label: 'Quality',
            sendAs: 'quality',
            options: [
                { value: 'auto', label: 'Auto' },
                { value: 'low', label: 'Low' },
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' },
                { value: 'xhigh', label: 'Extra high' },
                { value: 'max', label: 'Max' },
            ],
            def: 'high',
            hint: 'Higher = finer detail, costs more',
        },
        {
            kind: 'choice',
            key: 'reasoningEffort',
            label: 'Reasoning effort (planning before it draws)',
            sendAs: 'reasoning_effort',
            options: [
                { value: 'low', label: 'Low' },
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' },
            ],
            def: 'high',
            hint: 'More planning = better layout and text',
        },
        {
            kind: 'choice',
            key: 'background',
            label: 'Background',
            sendAs: 'background',
            options: [
                { value: 'auto', label: 'Auto' },
                { value: 'opaque', label: 'Opaque' },
                { value: 'transparent', label: 'Transparent' },
            ],
            def: 'auto',
            hint: 'Transparent needs PNG or WebP',
        },
        {
            kind: 'choice',
            key: 'outputFormat',
            label: 'Output format',
            sendAs: 'output_format',
            options: [
                { value: 'png', label: 'PNG' },
                { value: 'jpeg', label: 'JPEG' },
                { value: 'webp', label: 'WebP' },
            ],
            def: 'png',
        },
        { kind: 'text', key: 'outputCompression', label: 'Compression 0–100 (JPEG / WebP only; blank = none)', sendAs: 'output_compression', def: '' },
        { kind: 'onoff', key: 'safetyChecker', label: 'Safety checker', sendAs: 'enable_safety_checker', def: true },
    ],
    source: 'https://fal.ai/models/openai/gpt-image-2.6/sunburst/edit/api',
};
