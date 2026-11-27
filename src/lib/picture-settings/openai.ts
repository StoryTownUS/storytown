/* ═══════════════════════════════════════════════════════════════
   Picture settings — OpenAI GPT Image 2 (gpt-image-2)
   ───────────────────────────────────────────────────────────────
   Numbers, options and defaults come ONLY from OpenAI's maker pages
   (checked 2026-10-22):
     - Generate: https://developers.openai.com/api/reference/resources/images/methods/generate
     - Edit:     https://developers.openai.com/api/reference/resources/images/methods/edit
     - Guide:    https://developers.openai.com/api/docs/guides/image-generation.md

   PROMPT HANDLING — verified from the docs, not assumed:
   Nothing on the Image API rewrites the prompt. `prompt` goes in as
   typed (max 32,000 characters, generate reference), and the response
   field `revised_prompt` is "Not returned by GPT image models"
   (generate reference, Image object). Prompt revision exists ONLY on
   the Responses API's image-generation tool ("the mainline model ...
   will automatically revise your prompt", guide §Revised prompt) —
   a different path than the /v1/images one this bridge uses.
   Also verified: the edit reference says for gpt-image-2 "omit this
   parameter" for input_fidelity — so we never send it.

   DEFAULTS — deliberate deviation, documented:
   OpenAI's documented quality default is `auto` ("will automatically
   select the best quality for the given model", generate reference).
   This spec defaults to `high` instead — the value already sent by
   the bridge manifest before settings existed — because OpenAI's own
   pricing guidance says to use explicit quality for cost estimates:
   "auto depends on the generated image" (guide, Pricing). `auto`
   stays OFF the option list for the same reason: there is no
   published per-image price for it, and the honesty law requires
   costs from the provider's published per-model price.

   Transparent background is IN PREVIEW for gpt-image-2 and requires
   output_format png or webp (generate + edit references, guide §
   Customize Image Output). A transparent+jpeg combination is not
   pre-blocked here — OpenAI rejects it and the bridge surfaces the
   error loudly (loud-errors law).
   ═══════════════════════════════════════════════════════════════ */

import type { PictureSpec } from './types';

export const openaiSpec: PictureSpec = {
    providerId: 'openai',
    fields: [
        {
            kind: 'choice',
            key: 'quality',
            label: 'Quality',
            sendAs: 'quality',
            options: [
                { value: 'low', label: 'Low' },
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' },
            ],
            def: 'high', // maker default is 'auto' — see header note (cost estimate needs an explicit tier)
        },
        {
            kind: 'choice',
            key: 'moderation',
            label: 'Moderation',
            sendAs: 'moderation',
            options: [
                { value: 'auto', label: 'Auto' },
                { value: 'low', label: 'Low (less restrictive filtering)' },
            ],
            def: 'auto',
        },
        {
            kind: 'choice',
            key: 'background',
            label: 'Background',
            sendAs: 'background',
            options: [
                { value: 'auto', label: 'Auto' },
                { value: 'opaque', label: 'Opaque' },
                { value: 'transparent', label: 'Transparent (preview — needs PNG or WebP output)' },
            ],
            def: 'auto',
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
            def: 'png', // guide §Output format: "The default format is png"
        },
        {
            kind: 'info',
            key: 'promptHandling',
            label: 'Prompt handling',
            text: "OpenAI's docs: this model never rewrites your prompt — it is sent exactly as typed (up to 32,000 characters) and no revised prompt is returned by GPT image models. Prompt revision only exists on the Responses API's image tool, which StoryTown doesn't use.",
        },
    ],
    source: 'https://developers.openai.com/api/reference/resources/images/methods/generate',
};
