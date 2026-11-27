/* ═══════════════════════════════════════════════════════════════
   Picture settings — Recraft V4 [pro] (via fal.ai)
   ───────────────────────────────────────────────────────────────
   Numbers come from the maker's API schema (the `source` page —
   fal-ai/recraft/v4/pro/text-to-image, the exact endpoint our
   manifest dispatches). Its FULL settable input is:

     colors                 list<RGBColor>  default []
                            ("An array of preferable colors")
     background_color       RGBColor        (no maker default — optional)
                            ("The preferable background color of the
                             generated images")
     enable_safety_checker  boolean         default true
                            ("Disabling it requires account
                             authorization; unauthorized requests are
                             always checked")

   `image_size` is NOT here — the manifest maps our aspect ratio to it.
   There is NO `style` field on Recraft V4 (that was V3-era Recraft);
   verified against the maker's page 2026-10-22.

   Color fields are modeled as TEXT holding hex (a single color, or a
   comma-separated list for `colors`) because the shared shape has no
   color/list kind and this card forbids adding one. Blank = not set =
   OMITTED from the wire (the field is optional in the maker's schema;
   same pattern as the nano-banana seed). The manifest's transformer
   parses the hex into the maker's { r, g, b } objects and fails LOUDLY
   on a malformed value.
   ═══════════════════════════════════════════════════════════════ */

import type { PictureSpec } from './types';

export const falRecraftV4Spec: PictureSpec = {
    providerId: 'fal-recraft-v4',
    fields: [
        { kind: 'text', key: 'colors', label: 'Preferred colors', sendAs: 'colors', def: '' },
        { kind: 'text', key: 'backgroundColor', label: 'Background color', sendAs: 'background_color', def: '' },
        { kind: 'onoff', key: 'safetyChecker', label: 'Safety checker', sendAs: 'enable_safety_checker', def: true },
    ],
    source: 'https://fal.ai/models/fal-ai/recraft/v4/pro/text-to-image/llms.txt',
};
