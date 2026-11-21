/* ═══════════════════════════════════════════════════════════════
   prompt-strength.test.ts

   "Prompt strength" — the model's own adherence number (Kling 3
   `cfg_scale` 0–1, LTX 2.5 a2v `guidance_scale` 1–20). Owner rule
   2026-10-22: visible + controllable, default = the maker's value.

   Covers the two seams that make the panel slider actually reach the
   wire: (1) shotProviderOptions forwards `promptStrength` to BOTH
   `cfgScale` and `guidanceScale` so each manifest reads its own key,
   and (2) promptStrengthFor() gates the row by manifest id.

   NO real paid calls — requestTransformer is pure; only its output is
   asserted. The fal queue is never contacted.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { shotProviderOptions, type VideoRequest } from '@/lib/ai/video-router';
import { promptStrengthFor } from '@/lib/capability-map';

function req(over: Partial<VideoRequest> = {}): VideoRequest {
    return {
        model: 'fal-ltx-a2v',
        prompt: 'a red panda walks along a mossy log',
        ...over,
    } as VideoRequest;
}

describe('shotProviderOptions — prompt strength', () => {
    it('forwards promptStrength to both cfgScale (Kling 3) and guidanceScale (LTX a2v)', () => {
        const o = shotProviderOptions(req({ promptStrength: 0.8 }))!;
        expect(o.cfgScale).toBe(0.8);
        expect(o.guidanceScale).toBe(0.8);
    });

    it('sends nothing for prompt strength when unset (maker default preserved)', () => {
        const o = shotProviderOptions(req()) ?? {};
        expect(o.cfgScale).toBeUndefined();
        expect(o.guidanceScale).toBeUndefined();
    });

    it('allows the maker lowest value 0 (not dropped as falsy)', () => {
        const o = shotProviderOptions(req({ promptStrength: 0 }))!;
        expect(o.cfgScale).toBe(0);
    });
});

describe('promptStrengthFor — which models expose it', () => {
    it('Kling 3: 0–1, maker default 0.5', () => {
        expect(promptStrengthFor('fal-kling-v3')).toEqual({ min: 0, max: 1, step: 0.05, def: 0.5 });
    });

    it('LTX 2.5 audio-to-video (quality / pro / fast): 1–20, maker default 5', () => {
        for (const id of ['fal-ltx-a2v', 'fal-ltx-pro-a2v', 'fal-ltx-fast-a2v']) {
            expect(promptStrengthFor(id)).toEqual({ min: 1, max: 20, step: 0.5, def: 5 });
        }
    });

    it('anything else: no such control', () => {
        expect(promptStrengthFor('fal-flux-3-max')).toBeNull();
        expect(promptStrengthFor('comfyui')).toBeNull();
        expect(promptStrengthFor('ltx-direct')).toBeNull();
    });
});
