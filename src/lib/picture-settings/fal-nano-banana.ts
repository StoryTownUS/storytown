/* ═══════════════════════════════════════════════════════════════
   Picture settings — Nano Banana Pro (Gemini 3 Pro Image, via fal.ai)
   ───────────────────────────────────────────────────────────────
   Numbers come from the maker's API schema (the `source` page; same
   fields confirmed in fal's own OpenAPI schema for BOTH endpoints,
   fal-ai/nano-banana-pro and fal-ai/nano-banana-pro/edit):
     system_prompt      text    default ''   ("Leave blank to omit")
     enable_web_search  on/off  default false
     safety_tolerance   choice '1'..'6'  default '4'
                        (1 = strictest, blocks most content;
                         6 = least strict)
     seed               integer with NO maker default — the API's
                        documented behavior for a blank seed is
                        "random", so a blank seed is OMITTED (never
                        sent as ''); when the person types one it is
                        sent as a whole number.
   Both endpoints of this model accept the same four settings.
   ═══════════════════════════════════════════════════════════════ */

import type { PictureSpec } from './types';

export const falNanoBananaSpec: PictureSpec = {
    providerId: 'fal-nano-banana',
    fields: [
        { kind: 'text', key: 'systemPrompt', label: 'System prompt', sendAs: 'system_prompt', def: '' },
        { kind: 'onoff', key: 'webSearch', label: 'Web search', sendAs: 'enable_web_search', def: false },
        {
            kind: 'choice',
            key: 'safetyTolerance',
            label: 'Safety tolerance',
            sendAs: 'safety_tolerance',
            options: [
                { value: '1', label: '1 — Strictest (blocks most content)' },
                { value: '2', label: '2 — Very strict' },
                { value: '3', label: '3 — Strict' },
                { value: '4', label: '4 — Balanced (maker default)' },
                { value: '5', label: '5 — Loose' },
                { value: '6', label: '6 — Loosest (least strict)' },
            ],
            def: '4',
        },
        { kind: 'text', key: 'seed', label: 'Seed (blank = random)', sendAs: 'seed', def: '' },
    ],
    source: 'https://fal.ai/models/fal-ai/nano-banana-pro/edit/api',
};
