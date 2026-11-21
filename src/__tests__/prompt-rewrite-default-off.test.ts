/* ═══════════════════════════════════════════════════════════════
   prompt-rewrite-default-off.test.ts — Card K (t_3a9793ae)

   OWNER RULE (2026-10-22): we feed the model exactly what we write;
   any model-side rewrite is a VISIBLE choice, default OFF.

   Proves:
     - Wan 3.0 ALWAYS sends `enable_prompt_expansion`, and it is
       false when providerOptions.promptRewrite is unset (fal's own
       default is TRUE — leaving it unset would silently rewrite).
     - Wan 3.0 turns it true only for 'balanced' | 'quality' | 'on'.
     - Seedream V4 Edit ALWAYS sends `enhance_prompt_mode`; fal has
       NO off value (standard|fast only), so the least-rewriting
       value 'fast' is the default, and 'balanced'/'quality' ask for
       the fuller rewrite ('standard').

   NO paid calls — the requestTransformer is pure; the fal queue is
   never contacted. Fake keys only.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { FAL_WAN3_MANIFEST as falWan3Manifest } from '@/lib/studio-bridge/manifests/fal-wan3';
import { falSeedreamEditManifest } from '@/lib/studio-bridge/manifests/fal-seedream-edit';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const FIRST_FRAME = 'https://cdn.example.com/first.png';
const SOURCE = 'https://cdn.example.com/source.png';

function videoReq(over: Partial<Record<string, unknown>> = {}): GenerationRequest {
    return {
        type: 'video',
        capability: 'text-to-video',
        prompt: 'A red panda walks along a mossy log',
        ...over,
    } as unknown as GenerationRequest;
}

function editReq(over: Partial<Record<string, unknown>> = {}): GenerationRequest {
    return {
        type: 'image',
        capability: 'instruct-edit',
        prompt: 'make it snow',
        image: SOURCE,
        ...over,
    } as unknown as GenerationRequest;
}

describe('Wan 3.0 — enable_prompt_expansion is ALWAYS sent, default false', () => {
    it('unset providerOptions → false (fal default TRUE is overridden)', () => {
        const out = falWan3Manifest.requestTransformer(videoReq());
        expect(out.body.enable_prompt_expansion).toBe(false);
    });

    it("explicit 'off' → false", () => {
        const out = falWan3Manifest.requestTransformer(
            videoReq({ providerOptions: { promptRewrite: 'off' } }),
        );
        expect(out.body.enable_prompt_expansion).toBe(false);
    });

    it("'on' | 'balanced' | 'quality' → true", () => {
        for (const v of ['on', 'balanced', 'quality']) {
            const out = falWan3Manifest.requestTransformer(
                videoReq({ providerOptions: { promptRewrite: v } }),
            );
            expect(out.body.enable_prompt_expansion).toBe(true);
        }
    });

    it('an unknown value falls back to OFF, never a silent rewrite', () => {
        const out = falWan3Manifest.requestTransformer(
            videoReq({ providerOptions: { promptRewrite: 'whatever' } }),
        );
        expect(out.body.enable_prompt_expansion).toBe(false);
    });

    it('advertises the prompt-rewrite capability', () => {
        expect(falWan3Manifest.capabilities).toContain('prompt-rewrite');
    });

    it('the key is present on an i2v shot too (first frame sent)', () => {
        const out = falWan3Manifest.requestTransformer(
            videoReq({ capability: 'keyframed-start-end', firstFrame: FIRST_FRAME }),
        );
        expect(out.body.start_image_url).toBe(FIRST_FRAME);
        expect('enable_prompt_expansion' in out.body).toBe(true);
        expect(out.body.enable_prompt_expansion).toBe(false);
    });
});

describe('Seedream V4 Edit — enhance_prompt_mode is ALWAYS sent, default fast', () => {
    it('unset providerOptions → fast (fal default standard is overridden)', () => {
        const out = falSeedreamEditManifest.requestTransformer(editReq());
        expect(out.body.enhance_prompt_mode).toBe('fast');
    });

    it("'off' → still 'fast' — fal has no true off value", () => {
        const out = falSeedreamEditManifest.requestTransformer(
            editReq({ providerOptions: { promptRewrite: 'off' } }),
        );
        expect(out.body.enhance_prompt_mode).toBe('fast');
    });

    it("only 'standard' (the model's own value) → 'standard'; the app's abstract values fall back to the default", () => {
        // Seedream's panel is a CHOICE between exactly two values the model documents — 'fast'
        // (our default) and 'standard'. There is no 'balanced'/'quality' in this spec, so those
        // names aren't valid picture values; the app sends its default 'fast' (least rewrite) for
        // them. fal's official enhance_prompt_mode enum is 'standard' | 'fast' only (no off),
        // re-read 2026-10-22 (fal llms.txt + the endpoint's OpenAPI schema).
        const std = falSeedreamEditManifest.requestTransformer(
            editReq({ providerOptions: { promptRewrite: 'standard' } }),
        );
        expect(std.body.enhance_prompt_mode).toBe('standard');

        for (const v of ['balanced', 'quality']) {
            const out = falSeedreamEditManifest.requestTransformer(
                editReq({ providerOptions: { promptRewrite: v } }),
            );
            expect(out.body.enhance_prompt_mode).toBe('fast');
        }
    });

    it('advertises the prompt-rewrite capability (panel can say "can\'t be fully off")', () => {
        expect(falSeedreamEditManifest.models[0].supportedFeatures).toContain('prompt-rewrite');
    });
});
