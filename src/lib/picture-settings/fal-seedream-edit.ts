/* ═══════════════════════════════════════════════════════════════
   Picture settings — Seedream 4.0 Edit (ByteDance, via fal.ai)
   ───────────────────────────────────────────────────────────────
   Numbers come from the maker's API page (the `source`; re-read
   2026-10-22):
     enhance_prompt_mode    choice 'standard' | 'fast', maker
                            default 'standard'. The enum has NO
                            off value — Seedream ALWAYS rewrites
                            the prompt. Owner rule (2026-10-22,
                            lib/picture-settings/types.ts): when no
                            off exists, default to the LEAST
                            rewriting value — so OUR default is
                            'fast', and the panel says it can't be
                            fully off.
     enable_safety_checker  on/off, maker default true (maker:
                            disabling needs account authorization;
                            unauthorized requests are always checked)
     seed                   integer, optional, NO maker default —
                            the documented behavior for an unset
                            seed is "random", so a blank seed is
                            OMITTED (never sent as ''); a filled
                            seed is sent as a whole number.
   ═══════════════════════════════════════════════════════════════ */

import type { PictureSpec } from './types';

export const falSeedreamEditSpec: PictureSpec = {
    providerId: 'fal-seedream-edit',
    fields: [
        {
            kind: 'choice',
            key: 'promptRewrite',
            label: 'Prompt rewrite',
            sendAs: 'enhance_prompt_mode',
            options: [
                { value: 'fast', label: 'Fast — average quality, quicker (default; rewrites the least)' },
                { value: 'standard', label: 'Standard — higher quality, slower (maker default)' },
            ],
            def: 'fast',
        },
        { kind: 'info', key: 'rewriteNote', label: 'Prompt rewrite note', text: 'Seedream always rewrites your prompt; there is no Off. Fast rewrites the least, so it is the default.' },
        { kind: 'onoff', key: 'safetyChecker', label: 'Safety checker', sendAs: 'enable_safety_checker', def: true, hint: 'Off needs fal.ai account approval.' },
        { kind: 'info', key: 'safetyNote', label: 'Safety checker note', text: 'Turning this Off needs account authorization at fal.ai; without it fal always checks, whatever is sent.' },
        { kind: 'text', key: 'seed', label: 'Seed (blank = random)', sendAs: 'seed', def: '' },
    ],
    source: 'https://fal.ai/models/fal-ai/bytedance/seedream/v4/edit/api',
};
