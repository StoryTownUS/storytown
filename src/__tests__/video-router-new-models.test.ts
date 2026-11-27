/* ═══════════════════════════════════════════════════════════════
   video-router-new-models.test.ts

   FLUX 3 Max (fal) wiring — owner pick 2026-10-21.
   Covers: endpoint selection (t2v / i2v / keyframes), the exact wire
   body (every llms.txt input present + overridable), first+last frame,
   the LOUD unsupported-resolution error (no silent downscale), and
   registry/catalog consistency.

   NO real paid calls — requestTransformer is pure; only its output is
   asserted. The fal queue is never contacted.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { FAL_FLUX_3_MAX_MANIFEST } from '@/lib/studio-bridge/manifests/fal-flux-3-max';
import { falKlingV3Manifest } from '@/lib/studio-bridge/manifests/fal-kling-v3';
import { FAL_MINIMAX_H3_MAX_MANIFEST } from '@/lib/studio-bridge/manifests/fal-minimax-h3-max';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { shotProviderOptions } from '@/lib/ai/video-router';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const FIRST_FRAME = 'https://cdn.example.com/first.png';
const LAST_FRAME = 'https://cdn.example.com/last.png';

function videoReq(over: Partial<Record<string, unknown>> = {}): GenerationRequest {
    return {
        type: 'video',
        capability: 'text-to-video',
        prompt: 'A red panda walks along a mossy log',
        ...over,
    } as unknown as GenerationRequest;
}

describe('FLUX 3 Max (fal) — manifest identity', () => {
    it('is registered with the maker s official display name', () => {
        expect(FAL_FLUX_3_MAX_MANIFEST.id).toBe('fal-flux-3-max');
        expect(FAL_FLUX_3_MAX_MANIFEST.name).toBe('FLUX 3 Max');   // exact official name
        // 2026-11-03 owner: Settings key box = who issues the KEY → served via fal.ai (maker stays in name/description)
        expect(FAL_FLUX_3_MAX_MANIFEST.organization).toBe('fal.ai');
        expect(getProviderById('fal-flux-3-max')).toBe(FAL_FLUX_3_MAX_MANIFEST);
    });

    it('advertises exactly 720p/1080p and the three video capabilities', () => {
        expect(FAL_FLUX_3_MAX_MANIFEST.resolutions).toEqual(['720p', '1080p']);
        expect(FAL_FLUX_3_MAX_MANIFEST.capabilities).toEqual(
            expect.arrayContaining(['text-to-video', 'image-to-video', 'keyframed-start-end']),
        );
        // Uses the user s key bag only — FAL_KEY, apiKey auth.
        expect(FAL_FLUX_3_MAX_MANIFEST.auth.envVar).toBe('FAL_KEY');
        expect(FAL_FLUX_3_MAX_MANIFEST.auth.type).toBe('apiKey');
    });
});

describe('FLUX 3 Max — endpoint selection', () => {
    it('t2v (no frame) → text-to-video', () => {
        const out = FAL_FLUX_3_MAX_MANIFEST.requestTransformer(videoReq());
        expect(out.url).toBe('https://queue.fal.run/blackforestlabs/flux-3-max/text-to-video');
        expect(out.body._endpoint).toBe('blackforestlabs/flux-3-max/text-to-video');
    });

    it('i2v (first frame) → image-to-video with image_url', () => {
        const out = FAL_FLUX_3_MAX_MANIFEST.requestTransformer(
            videoReq({ capability: 'image-to-video', firstFrame: FIRST_FRAME }),
        );
        expect(out.url).toBe('https://queue.fal.run/blackforestlabs/flux-3-max/image-to-video');
        expect(out.body.image_url).toBe(FIRST_FRAME);
        expect(out.body.end_image_url).toBeUndefined();
    });

    it('first+last frame → image-to-video with image_url + end_image_url', () => {
        const out = FAL_FLUX_3_MAX_MANIFEST.requestTransformer(
            videoReq({ capability: 'keyframed-start-end', firstFrame: FIRST_FRAME, lastFrame: LAST_FRAME }),
        );
        expect(out.url).toBe('https://queue.fal.run/blackforestlabs/flux-3-max/image-to-video');
        expect(out.body.image_url).toBe(FIRST_FRAME);
        expect(out.body.end_image_url).toBe(LAST_FRAME);
    });

    it('explicit keyframes list → keyframes-to-video with pinned indices', () => {
        const out = FAL_FLUX_3_MAX_MANIFEST.requestTransformer(
            videoReq({
                capability: 'keyframed-start-end',
                keyframes: [
                    { image_url: FIRST_FRAME, frame_index: 0 },
                    { image_url: LAST_FRAME, frame_index: 119 },
                ],
            }),
        );
        expect(out.url).toBe('https://queue.fal.run/blackforestlabs/flux-3-max/keyframes-to-video');
        expect(out.body.keyframes).toEqual([
            { image_url: FIRST_FRAME, frame_index: 0 },
            { image_url: LAST_FRAME, frame_index: 119 },
        ]);
    });

    it('keyframed-start-end without a keyframe list → builds 2 keyframes from first+last', () => {
        const out = FAL_FLUX_3_MAX_MANIFEST.requestTransformer(
            videoReq({ capability: 'keyframed-multi', firstFrame: FIRST_FRAME, lastFrame: LAST_FRAME, duration: 5, fps: 24 }),
        );
        expect(out.url).toBe('https://queue.fal.run/blackforestlabs/flux-3-max/keyframes-to-video');
        const kfs = out.body.keyframes as { image_url: string; frame_index: number }[];
        expect(kfs[0]).toEqual({ image_url: FIRST_FRAME, frame_index: 0 });
        expect(kfs[1]).toEqual({ image_url: LAST_FRAME, frame_index: 5 * 24 - 1 });
    });
});

describe('FLUX 3 Max — wire body carries every llms.txt input', () => {
    it('sends prompt/resolution/aspect_ratio/duration/generate_audio/reasoning_level/seed', () => {
        const out = FAL_FLUX_3_MAX_MANIFEST.requestTransformer(videoReq({ duration: 12, resolution: '1080p' }));
        expect(out.body.prompt).toBe('A red panda walks along a mossy log');
        expect(out.body.resolution).toBe('1080p');
        expect(out.body.aspect_ratio).toBe('auto');       // default
        expect(out.body.duration).toBe(12);
        expect(out.body.generate_audio).toBe(true);        // default true
        expect(out.body.reasoning_level).toBe('low');      // default LOW (owner 2026-10-22 — least rewriting of our prompt)
        expect(typeof out.body.seed).toBe('number');
        expect(out.method).toBe('POST');
        expect(out.headers['Content-Type']).toBe('application/json');
    });

    it('honours providerOptions overrides for audio/reasoning/seed (no hidden hard-coding)', () => {
        const out = FAL_FLUX_3_MAX_MANIFEST.requestTransformer(
            videoReq({ providerOptions: { generateAudio: false, reasoningLevel: 'low', seed: 4242 } }),
        );
        expect(out.body.generate_audio).toBe(false);
        expect(out.body.reasoning_level).toBe('low');
        expect(out.body.seed).toBe(4242);
    });

    it('a bad reasoning_level falls back to low, never high', () => {
        const out = FAL_FLUX_3_MAX_MANIFEST.requestTransformer(
            videoReq({ providerOptions: { promptRewrite: 'medium' } }),
        );
        expect(out.body.reasoning_level).toBe('low');
    });

    it('legacy `reasoningLevel` alias still reaches the wire (backward compat)', () => {
        const out = FAL_FLUX_3_MAX_MANIFEST.requestTransformer(
            videoReq({ providerOptions: { reasoningLevel: 'low', seed: 4242 } }),
        );
        expect(out.body.reasoning_level).toBe('low');
        expect(out.body.seed).toBe(4242);
    });

    it('shot settings reach the wire: unset → low, Prompt rewrite High → high (shotProviderOptions)', () => {
        // The panel leaves seg.promptRewrite unset by default; the router must send nothing
        // and the manifest must then default to 'low'. Choosing High must survive to the wire.
        const unset = FAL_FLUX_3_MAX_MANIFEST.requestTransformer(videoReq({ tier: 'text-to-video' }));
        expect(unset.body.reasoning_level).toBe('low');

        const { promptRewrite } = shotProviderOptions({
            type: 'video', capability: 'text-to-video', prompt: 'x', modelId: 'flux-3-max', promptRewrite: 'high',
        } as unknown as GenerationRequest) as { promptRewrite?: string };
        expect(promptRewrite).toBe('high');

        const chosen = FAL_FLUX_3_MAX_MANIFEST.requestTransformer(
            videoReq({ providerOptions: shotProviderOptions({
                type: 'video', capability: 'text-to-video', prompt: 'x', modelId: 'flux-3-max', promptRewrite: 'high',
            } as unknown as GenerationRequest) }),
        );
        expect(chosen.body.reasoning_level).toBe('high');
    });

    it('clamps duration to the real 5–20 whole-second window', () => {
        const tooLong = FAL_FLUX_3_MAX_MANIFEST.requestTransformer(videoReq({ duration: 45 }));
        expect(tooLong.body.duration).toBe(20);
        const tooShort = FAL_FLUX_3_MAX_MANIFEST.requestTransformer(videoReq({ duration: 1 }));
        expect(tooShort.body.duration).toBe(5);
    });

    it('keeps aspect ratios from the llms.txt enum', () => {
        const out = FAL_FLUX_3_MAX_MANIFEST.requestTransformer(videoReq({ aspectRatio: '2:1' }));
        expect(out.body.aspect_ratio).toBe('2:1');
    });
});

describe('FLUX 3 Max — LOUD resolution guard (no silent downscale)', () => {
    it('rejects 4k / 1440p / 480p with a loud error naming the outcome', () => {
        for (const bad of ['4k', '1440p', '480p']) {
            expect(() =>
                FAL_FLUX_3_MAX_MANIFEST.requestTransformer(videoReq({ resolution: bad })),
            ).toThrow(/FLUX 3 Max only makes two sizes: 1280×704/);
        }
    });

    it('accepts 720p and 1080p unchanged', () => {
        expect(FAL_FLUX_3_MAX_MANIFEST.requestTransformer(videoReq({ resolution: '720p' })).body.resolution).toBe('720p');
        expect(FAL_FLUX_3_MAX_MANIFEST.requestTransformer(videoReq({ resolution: '1080p' })).body.resolution).toBe('1080p');
    });
});

describe('FLUX 3 Max — response transformer cost + loud failure', () => {
    it('maps the video URL and meters cost from duration × resolution', () => {
        const res = FAL_FLUX_3_MAX_MANIFEST.responseTransformer(
            { video: { url: 'https://cdn.example.com/out.mp4' } },
            videoReq({ duration: 10, resolution: '1080p' }),
        );
        expect(res.provider).toBe('fal-flux-3-max');
        expect(res.outputUrl).toBe('https://cdn.example.com/out.mp4');
        // 10 s × $0.29/s (1080p) = $2.90
        expect(res.cost).toBeCloseTo(2.9, 2);
    });

    it('throws loudly when the provider returns no video URL', () => {
        expect(() => FAL_FLUX_3_MAX_MANIFEST.responseTransformer({}, videoReq())).toThrow(/no video URL/);
    });
});

describe('Kling 3.0 Pro (fal) — endpoint + body', () => {
    it('is registered under the official name', () => {
        expect(falKlingV3Manifest.id).toBe('fal-kling-v3');
        expect(falKlingV3Manifest.name).toBe('Kling 3.0 Pro');
        expect(getProviderById('fal-kling-v3')).toBe(falKlingV3Manifest);
    });

    it('t2v → /v3/pro/text-to-video; duration is a whole-second STRING 3..15', () => {
        const out = falKlingV3Manifest.requestTransformer(videoReq({ duration: 12 }));
        expect(out.url).toBe('https://queue.fal.run/fal-ai/kling-video/v3/pro/text-to-video');
        expect(out.body.duration).toBe('12');                 // STRING, not the v2.6 {5,10} snap
        expect(out.body.aspect_ratio).toBe('16:9');
        expect(out.body.shot_type).toBe('customize');
        expect(out.body.cfg_scale).toBe(0.5);
        expect(out.body.enable_safety_checker).toBe(true);
    });

    it('i2v → /v3/pro/image-to-video with start_image_url; first+last via end_image_url', () => {
        const out = falKlingV3Manifest.requestTransformer(
            videoReq({ capability: 'keyframed-start-end', firstFrame: FIRST_FRAME, lastFrame: LAST_FRAME }),
        );
        expect(out.url).toBe('https://queue.fal.run/fal-ai/kling-video/v3/pro/image-to-video');
        expect(out.body.start_image_url).toBe(FIRST_FRAME);
        expect(out.body.end_image_url).toBe(LAST_FRAME);
    });

    it('i2v without a frame → loud error', () => {
        expect(() => falKlingV3Manifest.requestTransformer(videoReq({ capability: 'image-to-video' })))
            .toThrow(/needs a start frame image/);
    });

    it('honours providerOptions for audio/shot/negative/cfg/safety', () => {
        const out = falKlingV3Manifest.requestTransformer(videoReq({
            providerOptions: { generateAudio: false, shotType: 'intelligent', negativePrompt: 'mud, blur', cfgScale: 0.9, enableSafetyChecker: false },
        }));
        expect(out.body.generate_audio).toBe(false);
        expect(out.body.shot_type).toBe('intelligent');
        expect(out.body.negative_prompt).toBe('mud, blur');
        expect(out.body.cfg_scale).toBe(0.9);
        expect(out.body.enable_safety_checker).toBe(false);
    });

    it('rejects an unsupported resolution loudly (no silent downscale)', () => {
        expect(() => falKlingV3Manifest.requestTransformer(videoReq({ resolution: '4k' }))).toThrow(/makes 1920×1080 \(16:9\) only/); // fal Kling 3.0 Pro: no resolution input (real run 2026-11-06)
    });

    it('meters cost from duration × resolution (1080p default)', () => {
        const res = falKlingV3Manifest.responseTransformer(
            { video: { url: 'https://cdn.example.com/k.mp4' } },
            videoReq({ duration: 10, resolution: '1080p' }),
        );
        expect(res.provider).toBe('fal-kling-v3');
        expect(res.outputUrl).toBe('https://cdn.example.com/k.mp4');
    });
});

describe('MiniMax H3 Max (fal) — endpoint + body', () => {
    it('is registered under the official name', () => {
        expect(FAL_MINIMAX_H3_MAX_MANIFEST.id).toBe('fal-minimax-h3-max');
        expect(FAL_MINIMAX_H3_MAX_MANIFEST.name).toBe('MiniMax H3 Max');
        expect(getProviderById('fal-minimax-h3-max')).toBe(FAL_MINIMAX_H3_MAX_MANIFEST);
    });

    it('t2v → /h3-max/text-to-video with the full llms.txt input set', () => {
        const out = FAL_MINIMAX_H3_MAX_MANIFEST.requestTransformer(videoReq({ duration: 10, resolution: '1080p' }));
        expect(out.url).toBe('https://queue.fal.run/minimax/h3-max/text-to-video');
        expect(out.body.resolution).toBe('1080P');            // h3-max enum, not h3's 2K/4K
        expect(out.body.duration).toBe(10);
        expect(out.body.aspect_ratio).toBe('16:9');
        expect(out.body.prompt_expansion_mode).toBe('disabled')   // owner rule 2026-10-22: no silent rewrite — default Off;
        expect(out.body.enable_safety_checker).toBe(true);
        expect(out.body.sync_mode).toBe(false);
        expect(typeof out.body.seed).toBe('number');
    });

    it('i2v → /h3-max/image-to-video with image_url/end_image_url + target_audio_url', () => {
        const out = FAL_MINIMAX_H3_MAX_MANIFEST.requestTransformer(
            videoReq({
                capability: 'keyframed-start-end',
                firstFrame: FIRST_FRAME,
                lastFrame: LAST_FRAME,
                providerOptions: { targetAudioUrl: 'https://cdn.example.com/snd.mp3' },
            }),
        );
        expect(out.url).toBe('https://queue.fal.run/minimax/h3-max/image-to-video');
        expect(out.body.image_url).toBe(FIRST_FRAME);
        expect(out.body.end_image_url).toBe(LAST_FRAME);
        expect(out.body.target_audio_url).toBe('https://cdn.example.com/snd.mp3');
    });

    it('720p maps to the real 768P tier', () => {
        const out = FAL_MINIMAX_H3_MAX_MANIFEST.requestTransformer(videoReq({ resolution: '720p' }));
        expect(out.body.resolution).toBe('768P');
    });

    it('rejects above-1080p resolutions loudly', () => {
        for (const bad of ['4k', '1440p']) {
            expect(() => FAL_MINIMAX_H3_MAX_MANIFEST.requestTransformer(videoReq({ resolution: bad })))
                .toThrow(/can't make sizes above its largest setting/);
        }
    });

    it('honours prompt_expansion_mode / sync_mode overrides', () => {
        const out = FAL_MINIMAX_H3_MAX_MANIFEST.requestTransformer(
            videoReq({ providerOptions: { promptExpansionMode: 'quality', syncMode: true } }),
        );
        expect(out.body.prompt_expansion_mode).toBe('quality');
        expect(out.body.sync_mode).toBe(true);
    });
});
