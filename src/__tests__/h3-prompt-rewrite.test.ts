/* ═══════════════════════════════════════════════════════════════
   h3-prompt-rewrite.test.ts — Card L (t_2cfe6257)

   OWNER RULE (2026-10-22): we feed the model exactly what we write;
   any model-side rewrite is a VISIBLE choice, default OFF.

   MiniMax H3 Max family exposes fal's `prompt_expansion_mode`
   (disabled | balanced | quality). The panel gives it a third
   Prompt-rewrite kind: 'off-balanced-quality' ⇒ Off | Balanced | Quality,
   default OFF.

   Proves:
     - H3 Max t2v ALWAYS sends `prompt_expansion_mode`; it is
       'disabled' when providerOptions.promptRewrite is unset (fal's own
       default is balanced — leaving it unset would silently rewrite).
     - 'quality' / 'balanced' pass through; unset / 'off' / unknown →
       'disabled' (never a silent rewrite).
     - H3 Max Turbo (i2v) behaves the same.
     - The capability-map parser reads `prompt-rewrite:off-balanced-quality`
       from the H3 Max extras and the panel would show Off | Balanced | Quality.

   NO paid calls — the requestTransformer is pure; the fal queue is
   never contacted. Fake keys only.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { FAL_MINIMAX_H3_MAX_MANIFEST as h3max } from '@/lib/studio-bridge/manifests/fal-minimax-h3-max';
import { FAL_MINIMAX_H3_MAX_TURBO_MANIFEST as h3maxTurbo } from '@/lib/studio-bridge/manifests/fal-minimax-h3-max-extras';
import { CAPABILITY_MAP } from '@/lib/capability-map.data';
import { extraSupportFor } from '@/lib/capability-map';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const FIRST_FRAME = 'https://cdn.example.com/first.png';

function videoReq(over: Partial<Record<string, unknown>> = {}): GenerationRequest {
    return {
        type: 'video',
        capability: 'text-to-video',
        prompt: 'A red panda walks along a mossy log',
        ...over,
    } as unknown as GenerationRequest;
}

describe('MiniMax H3 Max — prompt_expansion_mode is ALWAYS sent, default disabled', () => {
    it('unset providerOptions → disabled (fal default balanced is overridden)', () => {
        const out = h3max.requestTransformer(videoReq());
        expect(out.body.prompt_expansion_mode).toBe('disabled');
    });

    it("explicit 'off' → disabled", () => {
        const out = h3max.requestTransformer(
            videoReq({ providerOptions: { promptRewrite: 'off' } }),
        );
        expect(out.body.prompt_expansion_mode).toBe('disabled');
    });

    it("'balanced' → balanced, 'quality' → quality", () => {
        const b = h3max.requestTransformer(
            videoReq({ providerOptions: { promptRewrite: 'balanced' } }),
        );
        expect(b.body.prompt_expansion_mode).toBe('balanced');
        const q = h3max.requestTransformer(
            videoReq({ providerOptions: { promptRewrite: 'quality' } }),
        );
        expect(q.body.prompt_expansion_mode).toBe('quality');
    });

    it('an unknown value falls back to OFF, never a silent rewrite', () => {
        const out = h3max.requestTransformer(
            videoReq({ providerOptions: { promptRewrite: 'whatever' } }),
        );
        expect(out.body.prompt_expansion_mode).toBe('disabled');
    });
});

describe('MiniMax H3 Max Turbo — prompt_expansion_mode is ALWAYS sent, default disabled', () => {
    it('unset providerOptions → disabled', () => {
        const out = h3maxTurbo.requestTransformer(videoReq());
        expect(out.body.prompt_expansion_mode).toBe('disabled');
    });

    it("'quality' → quality", () => {
        const out = h3maxTurbo.requestTransformer(
            videoReq({ providerOptions: { promptRewrite: 'quality' } }),
        );
        expect(out.body.prompt_expansion_mode).toBe('quality');
    });

    it('unset on an i2v shot (first frame sent) → still disabled', () => {
        const out = h3maxTurbo.requestTransformer(
            videoReq({ capability: 'keyframed-start-end', firstFrame: FIRST_FRAME }),
        );
        expect(out.body.prompt_expansion_mode).toBe('disabled');
    });
});

describe('capability-map — H3 Max family advertises the off-balanced-quality kind', () => {
    it("parser returns 'off-balanced-quality' for the H3 Max entry", () => {
        const entry = CAPABILITY_MAP.find(m => m.manifestId === 'fal-minimax-h3-max');
        expect(entry).toBeTruthy();
        const t2v = entry!.jobs.find(j => j.job === 'text-to-video')!;
        expect(extraSupportFor(t2v).promptRewrite).toBe('off-balanced-quality');
    });

    it("parser returns 'off-balanced-quality' for the H3 Max Turbo entry", () => {
        const entry = CAPABILITY_MAP.find(m => m.manifestId === 'fal-minimax-h3-max-turbo');
        expect(entry).toBeTruthy();
        const t2v = entry!.jobs.find(j => j.job === 'text-to-video')!;
        expect(extraSupportFor(t2v).promptRewrite).toBe('off-balanced-quality');
    });
});
