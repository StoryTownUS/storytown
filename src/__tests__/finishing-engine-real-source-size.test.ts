/* ═══════════════════════════════════════════════════════════════
   TOOLS-C5 REVIEW FIX (2026-11-08) — PRICE BY REAL SOURCE SIZE lock. fal-topaz-video-denoise's
   `denoiseCostFor()` and fal-ltx-detailer's `detailerCostFor()` used to price off
   `vid.resolution`, which finishing jobs never set — every clip was silently quoted as 720p
   (1080p under-quoted 2×, 4K 6× on Topaz). Both now read the REAL source
   width/height/fps off `providerOptions`, falling back to 1280×720 only when the caller sends
   neither, and mark that fallback in the CostEstimate's unit text instead of printing an
   exact-looking number. See fal-flashvsr.ts's `outputDims()` for the pattern this copies.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect } from 'vitest';
import { falTopazVideoDenoiseManifest } from '../lib/studio-bridge/manifests/fal-topaz-video-denoise';
import { falLtxDetailerManifest } from '../lib/studio-bridge/manifests/fal-ltx-detailer';
import type { VideoGenerationRequest } from '../lib/studio-bridge/types';

function videoReq(overrides: Partial<VideoGenerationRequest> = {}): VideoGenerationRequest {
    return {
        capability: 'decompress',
        sourceVideo: 'https://example.com/clip.mp4',
        ...overrides,
    } as VideoGenerationRequest;
}

describe('fal-topaz-video-denoise: cost scales with the REAL source height + fps, never a 720p default', () => {
    it('10s @ 1920×1080 @30fps = $0.20 (1080p tier, no fps scaling)', () => {
        const req = videoReq({ providerOptions: { durationSec: 10, sourceWidth: 1920, sourceHeight: 1080, sourceFps: 30 } });
        const est = falTopazVideoDenoiseManifest.costEstimator!(req);
        expect(est.min).toBe(0.20);
        expect(est.max).toBe(0.20);
    });

    it('10s @ 3840×2160 @30fps = $0.60 (4K tier)', () => {
        const req = videoReq({ providerOptions: { durationSec: 10, sourceWidth: 3840, sourceHeight: 2160, sourceFps: 30 } });
        const est = falTopazVideoDenoiseManifest.costEstimator!(req);
        expect(est.min).toBe(0.60);
        expect(est.max).toBe(0.60);
    });

    it('10s @ 1280×720 @60fps = $0.20 (720p tier rate doubled by the fps/30 scale)', () => {
        const req = videoReq({ providerOptions: { durationSec: 10, sourceWidth: 1280, sourceHeight: 720, sourceFps: 60 } });
        const est = falTopazVideoDenoiseManifest.costEstimator!(req);
        expect(est.min).toBe(0.20);
        expect(est.max).toBe(0.20);
    });

    it('no source dims sent: falls back to 1280x720/30fps, and the unit text marks it an assumption, never an exact-looking number', () => {
        const req = videoReq({ providerOptions: { durationSec: 10 } });
        const est = falTopazVideoDenoiseManifest.costEstimator!(req);
        expect(est.min).toBe(0.10); // today's 720p fallback rate
        expect(est.unit).toMatch(/assumed/);
    });
});

describe('fal-ltx-detailer: cost scales with the REAL source width×height, never a 720p default', () => {
    it("1280×720, 5s @24fps (121 frames, fal's own worked example) ≈ $0.179", () => {
        const req = videoReq({
            capability: 'refine',
            prompt: 'a man walks through a town',
            providerOptions: { sourceWidth: 1280, sourceHeight: 720, durationSec: 5, fps: 24 },
        });
        const est = falLtxDetailerManifest.costEstimator!(req);
        expect(est.min).toBeCloseTo(0.179, 3);
        expect(est.max).toBeCloseTo(0.179, 3);
        expect(est.unit).toMatch(/121f/);
    });

    it('a real 1080p source prices higher than the 720p fallback for the same frame count', () => {
        const req720 = videoReq({ capability: 'refine', prompt: 'x', providerOptions: { sourceWidth: 1280, sourceHeight: 720, numFrames: 121 } });
        const req1080 = videoReq({ capability: 'refine', prompt: 'x', providerOptions: { sourceWidth: 1920, sourceHeight: 1080, numFrames: 121 } });
        const est720 = falLtxDetailerManifest.costEstimator!(req720);
        const est1080 = falLtxDetailerManifest.costEstimator!(req1080);
        expect(est1080.min).toBeGreaterThan(est720.min);
    });

    it('no source dims sent: falls back to 1280x720, and the unit text marks it an assumption, never an exact-looking number', () => {
        const req = videoReq({ capability: 'refine', prompt: 'x', providerOptions: {} });
        const est = falLtxDetailerManifest.costEstimator!(req);
        expect(est.unit).toMatch(/assumed/);
    });
});
