/* ═══════════════════════════════════════════════════════════════
   h3max-match.test.ts — Card t_4f84858e

   Match the H3 Max (fal) endpoints into the tools the app ALREADY has.
   One describe per row of the card's map. Each row proves:
     - the right endpoint URL is built,
     - the wire body carries every llms.txt input the endpoint documents,
     - unsupported values error LOUDLY (never a silent clamp/downscale),
     - the engine is registered under the maker's official display name.

   NO paid calls — the requestTransformer is pure, and the fal queue is
   never contacted. Fake keys only.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { FAL_MINIMAX_H3_MAX_MANIFEST } from '@/lib/studio-bridge/manifests/fal-minimax-h3-max';
import {
    FAL_MINIMAX_H3_MAX_TURBO_MANIFEST,
    FAL_MINIMAX_H3_MAX_REF_MANIFEST,
    FAL_MINIMAX_H3_MAX_EXTEND_MANIFEST,
    FAL_MINIMAX_H3_MAX_RELIGHT_MANIFEST,
    FAL_MINIMAX_H3_MAX_CAMERA_MANIFEST,
    FAL_MINIMAX_H3_MAX_3D_MANIFEST,
} from '@/lib/studio-bridge/manifests/fal-minimax-h3-max-extras';
import { getProviderById, getProvidersForCapability } from '@/lib/studio-bridge/registry';
import { VIDEO_PROVIDERS } from '@/lib/ai/video-router';
import { getAvailableLipsyncCapabilities } from '@/lib/ai/lipsync-router';
import { getAvailablePerfTransferCapabilities } from '@/lib/ai/perf-transfer-router';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const FIRST_FRAME = 'https://cdn.example.com/first.png';
const LAST_FRAME = 'https://cdn.example.com/last.png';
const SOURCE_VIDEO = 'https://cdn.example.com/src.mp4';
const FAKE_KEY = 'fal-test-key-1234567890';

function videoReq(over: Partial<Record<string, unknown>> = {}): GenerationRequest {
    return {
        type: 'video',
        capability: 'text-to-video',
        prompt: 'A red panda walks along a mossy log',
        ...over,
    } as unknown as GenerationRequest;
}

// The fake keyBag only needs FAL_KEY for the discovery asserts below.
const FAKE_KEYS = { FAL_KEY: FAKE_KEY } as unknown as Parameters<typeof getProvidersForCapability>[1];

// ═══════════════════════════════════════════════════════════════
//  Row 1 & 2 — MiniMax H3 Max t2v / i2v (already wired by parent t_b1c6b30c)
// ═══════════════════════════════════════════════════════════════

describe('row t2v/i2v — MiniMax H3 Max (fal)', () => {
    it('t2v builds the h3-max text-to-video endpoint', () => {
        const out = FAL_MINIMAX_H3_MAX_MANIFEST.requestTransformer(videoReq({ duration: 10, resolution: '1080p' }));
        expect(out.url).toBe('https://queue.fal.run/minimax/h3-max/text-to-video');
        expect(out.body._endpoint).toBe('minimax/h3-max/text-to-video');
        expect(out.body.resolution).toBe('1080P');
    });

    it('i2v builds the h3-max image-to-video endpoint with image_url/end_image_url', () => {
        const out = FAL_MINIMAX_H3_MAX_MANIFEST.requestTransformer(
            videoReq({ capability: 'keyframed-start-end', firstFrame: FIRST_FRAME, lastFrame: LAST_FRAME }),
        );
        expect(out.url).toBe('https://queue.fal.run/minimax/h3-max/image-to-video');
        expect(out.body.image_url).toBe(FIRST_FRAME);
        expect(out.body.end_image_url).toBe(LAST_FRAME);
    });

    it('is registered and advertised for the fal key', () => {
        expect(getProviderById('fal-minimax-h3-max')?.name).toBe('MiniMax H3 Max');
        expect(getProvidersForCapability('text-to-video', FAKE_KEYS).map(p => p.id))
            .toContain('fal-minimax-h3-max');
    });
});

// ═══════════════════════════════════════════════════════════════
//  Row 3 & 4 — MiniMax H3 Max Turbo → t2v / i2v
// ═══════════════════════════════════════════════════════════════

describe('row turbo — MiniMax H3 Max Turbo', () => {
    it('carries the maker\'s official display name and is registered', () => {
        expect(FAL_MINIMAX_H3_MAX_TURBO_MANIFEST.name).toBe('MiniMax H3 Max Turbo');
        expect(getProviderById('fal-minimax-h3-max-turbo')).toBe(FAL_MINIMAX_H3_MAX_TURBO_MANIFEST);
    });

    it('t2v → /h3-max-turbo/text-to-video with the full llms.txt input set', () => {
        const out = FAL_MINIMAX_H3_MAX_TURBO_MANIFEST.requestTransformer(videoReq({ duration: 10, resolution: '720p' }));
        expect(out.url).toBe('https://queue.fal.run/minimax/h3-max-turbo/text-to-video');
        expect(out.body.resolution).toBe('768P');
        expect(out.body.duration).toBe(10);
        expect(out.body.aspect_ratio).toBe('16:9');
        expect(out.body.prompt_expansion_mode).toBe('disabled'); // owner: no silent rewrite — default Off (Card L)
        expect(out.body.enable_safety_checker).toBe(true);
        expect(out.body.sync_mode).toBe(false);
    });

    it('i2v → /h3-max-turbo/image-to-video with image_url; end-only allowed', () => {
        const withFirst = FAL_MINIMAX_H3_MAX_TURBO_MANIFEST.requestTransformer(
            videoReq({ capability: 'image-to-video', firstFrame: FIRST_FRAME }),
        );
        expect(withFirst.url).toBe('https://queue.fal.run/minimax/h3-max-turbo/image-to-video');
        expect(withFirst.body.image_url).toBe(FIRST_FRAME);

        const endOnly = FAL_MINIMAX_H3_MAX_TURBO_MANIFEST.requestTransformer(
            videoReq({ capability: 'keyframed-start-end', lastFrame: LAST_FRAME }),
        );
        expect(endOnly.body.end_image_url).toBe(LAST_FRAME);
        expect(endOnly.body.image_url).toBeUndefined();
    });

    it('rejects above-1080p resolutions loudly', () => {
        for (const bad of ['4k', '1440p']) {
            expect(() => FAL_MINIMAX_H3_MAX_TURBO_MANIFEST.requestTransformer(videoReq({ resolution: bad })))
                .toThrow(/can't make sizes above its largest setting/);
        }
    });

    it('honours prompt_expansion_mode / safety / seed overrides', () => {
        const out = FAL_MINIMAX_H3_MAX_TURBO_MANIFEST.requestTransformer(
            videoReq({ providerOptions: { promptExpansionMode: 'quality', enableSafetyChecker: false, seed: 7 } }),
        );
        expect(out.body.prompt_expansion_mode).toBe('quality');
        expect(out.body.enable_safety_checker).toBe(false);
        expect(out.body.seed).toBe(7);
    });
});

// ═══════════════════════════════════════════════════════════════
//  Row 5 — reference-to-video → video-conditioning (Seedance 2.5 ref tool)
// ═══════════════════════════════════════════════════════════════

describe('row reference — MiniMax H3 Max Reference to Video', () => {
    it('is registered and advertised for video-conditioning', () => {
        expect(getProviderById('fal-minimax-h3-max-ref')).toBe(FAL_MINIMAX_H3_MAX_REF_MANIFEST);
        expect(getProvidersForCapability('video-conditioning', FAKE_KEYS).map(p => p.id))
            .toContain('fal-minimax-h3-max-ref');
    });

    it('builds the reference-to-video endpoint with the reference lists + frames', () => {
        const out = FAL_MINIMAX_H3_MAX_REF_MANIFEST.requestTransformer(
            videoReq({
                capability: 'video-conditioning',
                firstFrame: FIRST_FRAME,
                lastFrame: LAST_FRAME,
                providerOptions: {
                    referenceImageUrls: ['https://cdn.example.com/ref1.jpg'],
                    referenceVideoUrls: ['https://cdn.example.com/ref1.mp4'],
                    referenceAudioUrls: ['https://cdn.example.com/ref1.mp3'],
                    middleImageUrl: 'https://cdn.example.com/mid.jpg',
                    middleFrameTime: 2.5,
                },
            }),
        );
        expect(out.url).toBe('https://queue.fal.run/minimax/h3-max/reference-to-video');
        expect(out.body.reference_image_urls).toEqual(['https://cdn.example.com/ref1.jpg']);
        expect(out.body.reference_video_urls).toEqual(['https://cdn.example.com/ref1.mp4']);
        expect(out.body.reference_audio_urls).toEqual(['https://cdn.example.com/ref1.mp3']);
        expect(out.body.image_url).toBe(FIRST_FRAME);
        expect(out.body.end_image_url).toBe(LAST_FRAME);
        expect(out.body.middle_image_url).toBe('https://cdn.example.com/mid.jpg');
        expect(out.body.middle_frame_time).toBe(2.5);
        expect(out.body.aspect_ratio).toBe('adaptive');   // llms.txt default
    });

    it('rejects a middle frame with no first/last frame loudly', () => {
        expect(() => FAL_MINIMAX_H3_MAX_REF_MANIFEST.requestTransformer(
            videoReq({ capability: 'video-conditioning', providerOptions: { middleImageUrl: 'https://cdn.example.com/mid.jpg' } }),
        )).toThrow(/middle frame needs BOTH/);
    });
});

// ═══════════════════════════════════════════════════════════════
//  Row 6 — extend-video → video-router 'extend-video'
// ═══════════════════════════════════════════════════════════════

describe('row extend — MiniMax H3 Max Extend Video', () => {
    it('manifest is registered for extend-video', () => {
        expect(getProviderById('fal-minimax-h3-max-extend')).toBe(FAL_MINIMAX_H3_MAX_EXTEND_MANIFEST);
        expect(FAL_MINIMAX_H3_MAX_EXTEND_MANIFEST.capabilities).toContain('extend-video');
    });

    it('router exposes an extend-video engine under the fal key', () => {
        const entry = VIDEO_PROVIDERS['minimax-h3-max-extend'];
        expect(entry).toBeDefined();
        expect(entry.capabilities).toContain('extend-video');
        expect(entry.apiKeyEnvVar).toBe('FAL_KEY');
    });

    it('manifest builds /h3-max/extend-video with video_url + prompt + output', () => {
        const out = FAL_MINIMAX_H3_MAX_EXTEND_MANIFEST.requestTransformer(
            videoReq({ capability: 'extend-video', sourceVideo: SOURCE_VIDEO, duration: 8 }),
        );
        expect(out.url).toBe('https://queue.fal.run/minimax/h3-max/extend-video');
        expect(out.body.video_url).toBe(SOURCE_VIDEO);
        expect(out.body.prompt).toBe('A red panda walks along a mossy log');
        expect(out.body.duration).toBe(8);
        expect(out.body.output).toBe('extended');
        expect(out.body.enable_prompt_expansion).toBe(true);
    });

    it('manifest errors loudly with no source video', () => {
        expect(() => FAL_MINIMAX_H3_MAX_EXTEND_MANIFEST.requestTransformer(
            videoReq({ capability: 'extend-video' }),
        )).toThrow(/needs a source video/);
    });

    it('router entry errors loudly with no source video or prompt', () => {
        const entry = VIDEO_PROVIDERS['minimax-h3-max-extend'];
        // execute() throws before any network call when the source is missing.
        return expect(entry.execute({ capability: 'extend-video', prompt: 'x' } as never, FAKE_KEY))
            .rejects.toThrow(/needs a source video/);
    });
});

// ═══════════════════════════════════════════════════════════════
//  Row 7 — lip sync → lipsync-router
// ═══════════════════════════════════════════════════════════════

describe('row lip-sync — MiniMax H3 Max Lip Sync', () => {
    it('the lipsync router exposes audio-to-lipsync under the fal key', () => {
        expect(getAvailableLipsyncCapabilities(FAKE_KEYS)).toContain('audio-to-lipsync');
    });
});

// ═══════════════════════════════════════════════════════════════
//  Row 8 — recast → perf-transfer-router
// ═══════════════════════════════════════════════════════════════

describe('row recast — MiniMax H3 Max Recast', () => {
    it('the perf-transfer router exposes full-body-transfer under the fal key', () => {
        expect(getAvailablePerfTransferCapabilities(FAKE_KEYS)).toContain('full-body-transfer');
    });
});

// ═══════════════════════════════════════════════════════════════
//  Row 9 — relight → relight capability (next to iclight-v2)
// ═══════════════════════════════════════════════════════════════

describe('row relight — MiniMax H3 Max Relight', () => {
    it('is registered for the relight capability', () => {
        expect(getProviderById('fal-minimax-h3-max-relight')).toBe(FAL_MINIMAX_H3_MAX_RELIGHT_MANIFEST);
        expect(getProvidersForCapability('relight', FAKE_KEYS).map(p => p.id))
            .toContain('fal-minimax-h3-max-relight');
    });

    it('builds /h3-max/relight with video_url + a lighting-sphere reference_image_url', () => {
        const out = FAL_MINIMAX_H3_MAX_RELIGHT_MANIFEST.requestTransformer(
            videoReq({ capability: 'relight', sourceVideo: SOURCE_VIDEO, providerOptions: { referenceImage: 'https://cdn.example.com/sphere.jpg' } }),
        );
        expect(out.url).toBe('https://queue.fal.run/minimax/h3-max/relight');
        expect(out.body.video_url).toBe(SOURCE_VIDEO);
        expect(out.body.reference_image_url).toBe('https://cdn.example.com/sphere.jpg');
        expect(out.body.aspect_ratio).toBe('16:9');
    });

    it('errors loudly with no lighting reference', () => {
        expect(() => FAL_MINIMAX_H3_MAX_RELIGHT_MANIFEST.requestTransformer(
            videoReq({ capability: 'relight', sourceVideo: SOURCE_VIDEO }),
        )).toThrow(/lighting-sphere reference image/);
    });
});

// ═══════════════════════════════════════════════════════════════
//  Row 10 — camera-controls → angles (character-angle, next to multiple-angles)
// ═══════════════════════════════════════════════════════════════

describe('row angles — MiniMax H3 Max Camera Controls', () => {
    it('is registered for character-angle', () => {
        expect(getProviderById('fal-minimax-h3-max-camera')).toBe(FAL_MINIMAX_H3_MAX_CAMERA_MANIFEST);
        expect(getProvidersForCapability('character-angle', FAKE_KEYS).map(p => p.id))
            .toContain('fal-minimax-h3-max-camera');
    });

    it('builds /h3-max/camera-controls with image_url + camera_trajectory', () => {
        const out = FAL_MINIMAX_H3_MAX_CAMERA_MANIFEST.requestTransformer(
            videoReq({
                capability: 'character-angle',
                firstFrame: FIRST_FRAME,
                duration: 5,
                providerOptions: {
                    cameraTrajectory: [
                        { time: 0, distance: 1, azimuth: 0, elevation: 0 },
                        { time: 0.3, distance: 0.2, azimuth: 45, elevation: 15 },
                    ],
                },
            }),
        );
        expect(out.url).toBe('https://queue.fal.run/minimax/h3-max/camera-controls');
        expect(out.body.image_url).toBe(FIRST_FRAME);
        expect(out.body.camera_trajectory).toEqual([
            { time: 0, distance: 1, azimuth: 0, elevation: 0 },
            { time: 0.3, distance: 0.2, azimuth: 45, elevation: 15 },
        ]);
        expect(out.body.prompt_expansion_mode).toBe('balanced');
    });

    it('errors loudly with no source image', () => {
        expect(() => FAL_MINIMAX_H3_MAX_CAMERA_MANIFEST.requestTransformer(
            videoReq({ capability: 'character-angle' }),
        )).toThrow(/needs a source image/);
    });
});

// ═══════════════════════════════════════════════════════════════
//  AXON owner change — 3d-to-video → the EXISTING Video-to-video tool
// ═══════════════════════════════════════════════════════════════

describe('row 3d-to-video — MiniMax H3 Max 3D to Video (video-to-video)', () => {
    it('is registered for video-to-video (no new tool/screen)', () => {
        expect(getProviderById('fal-minimax-h3-max-3d')).toBe(FAL_MINIMAX_H3_MAX_3D_MANIFEST);
        expect(getProvidersForCapability('video-to-video', FAKE_KEYS).map(p => p.id))
            .toContain('fal-minimax-h3-max-3d');
    });

    it('builds /h3-max/3d-to-video with video_url + optional prompt + references', () => {
        const out = FAL_MINIMAX_H3_MAX_3D_MANIFEST.requestTransformer(
            videoReq({
                capability: 'video-to-video',
                sourceVideo: SOURCE_VIDEO,
                providerOptions: {
                    referenceImageUrls: ['https://cdn.example.com/ref1.jpg', 'https://cdn.example.com/ref2.jpg'],
                    maxGeneratedReferenceImages: 3,
                },
            }),
        );
        expect(out.url).toBe('https://queue.fal.run/minimax/h3-max/3d-to-video');
        expect(out.body.video_url).toBe(SOURCE_VIDEO);
        expect(out.body.reference_image_urls).toHaveLength(2);
        expect(out.body.max_generated_reference_images).toBe(3);
        expect(out.body.resolution).toBe('768P');
        // No duration/aspect_ratio/seed/sync_mode on this endpoint.
        expect(out.body.duration).toBeUndefined();
        expect(out.body.aspect_ratio).toBeUndefined();
    });

    it('errors loudly with no source clip', () => {
        expect(() => FAL_MINIMAX_H3_MAX_3D_MANIFEST.requestTransformer(
            videoReq({ capability: 'video-to-video' }),
        )).toThrow(/needs a source clip/);
    });

    it('errors loudly when more than 8 reference images are supplied', () => {
        const nine = Array.from({ length: 9 }, (_, i) => `https://cdn.example.com/r${i}.jpg`);
        expect(() => FAL_MINIMAX_H3_MAX_3D_MANIFEST.requestTransformer(
            videoReq({ capability: 'video-to-video', sourceVideo: SOURCE_VIDEO, providerOptions: { referenceImageUrls: nine } }),
        )).toThrow(/at most 8 reference images/);
    });
});
