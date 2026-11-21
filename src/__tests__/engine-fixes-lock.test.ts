/* ENGINE FIXES LOCK (owner 2026-11-13: "all these problems need to go") — four doors the size check caught:
   1. LTX-2 19B / 19B Distilled (fal) sent a LANDSCAPE video_size for a 9:16 shot → now the shot's own shape.
   2. A door with NO size input on its maker's API offers no size choice (LTX 2.5 Fast/Pro a2v, fal Kling 2.6 / 3.0);
      LTX 2.3 Quality a2v HAS one (`resolution`) → the asked size is sent.
   3. Seedance 2.0 Fast via OpenRouter: 480p/720p only (OpenRouter's supported_resolutions) — no 1080p.
   4. Higgsfield rates = the dated source (open.higgsfield.ai model pages, re-read 2026-11-12). */
import { describe, it, expect } from 'vitest';
import type { GenerationRequest } from '@/lib/studio-bridge/types';
import { falLtxManifest } from '@/lib/studio-bridge/manifests/fal-ltx';
import { falLtxA2vManifest } from '@/lib/studio-bridge/manifests/fal-ltx-a2v';
import { openrouterVideoManifest } from '@/lib/studio-bridge/manifests/openrouter-video';
import { pixelOffers, pixelSize } from '@/lib/studio-bridge/pixel-sizes';
import { VIDEO_PRICING, videoCostUsd } from '@/lib/studio-bridge/video-pricing';

type M = typeof falLtxManifest;
const body = (m: M, req: Record<string, unknown>) =>
    (m.requestTransformer(req as unknown as GenerationRequest) as { body: Record<string, unknown> }).body;

describe('1. LTX-2 19B on fal: a 9:16 shot is sent a TALL size', () => {
    for (const model of ['ltx-2-19b', 'ltx-2-19b-distilled']) {
        for (const [res, w, h] of [['720p', 720, 1280], ['1080p', 1080, 1920]] as const) {
            it(`${model} ${res} 9:16 → ${w}×${h} on the wire = the pixel table`, () => {
                const b = body(falLtxManifest, { capability: 'video-to-video', prompt: 'p', sourceVideo: 'https://x/v.mp4', duration: 5, resolution: res, aspectRatio: '9:16', providerOptions: { model } });
                expect(b.video_size).toEqual({ width: w, height: h });
                expect(pixelSize('fal-ltx', model, res, '9:16')).toMatchObject({ w, h });
            });
        }
    }
});

describe('2. size input or no size choice', () => {
    it('LTX 2.3 Quality a2v sends the asked size in its shape (fal `resolution`)', () => {
        const b = body(falLtxA2vManifest, { capability: 'audio-to-video', prompt: 'p', audioUrl: 'https://x/a.mp3', audioDurationSec: 5, resolution: '720p', aspectRatio: '9:16' });
        expect(b.resolution).toEqual({ width: 720, height: 1280 });
        const b2 = body(falLtxA2vManifest, { capability: 'audio-to-video', prompt: 'p', audioUrl: 'https://x/a.mp3', audioDurationSec: 5, resolution: '1080p', aspectRatio: '16:9' });
        expect(b2.resolution).toEqual({ width: 1920, height: 1080 });
    });
    // fal openapi (re-read 2026-11-12): these endpoints take aspect_ratio only — one size, never a picker.
    for (const id of ['fal-ltx-fast-a2v', 'fal-ltx-pro-a2v', 'fal-kling', 'fal-kling-v3']) {
        it(`${id} offers exactly one size`, () => {
            const offers = pixelOffers().filter(o => o.manifestId === id);
            expect(offers.length, id).toBeGreaterThan(0);
            for (const o of offers) expect(o.settings, `${id}:${o.modelId}`).toEqual(['1080p']);
        });
    }
});

describe('3. Seedance 2.0 Fast on OpenRouter: no 1080p', () => {
    const model = 'bytedance/seedance-2.0-fast';
    it('the menu offers 480p / 720p only', () => {
        const o = pixelOffers().find(x => x.manifestId === 'openrouter-video' && x.modelId === model)!;
        expect(o.settings).toEqual(['480p', '720p']);
    });
    it('a 1080p ask is refused loudly before anything is sent', () => {
        expect(() => body(openrouterVideoManifest as M, { capability: 'text-to-video', prompt: 'p', duration: 5, resolution: '1080p', providerOptions: { model } }))
            .toThrow(/480p or 720p/);
    });
});

describe('4. Higgsfield rates = the dated source (open.higgsfield.ai, read 2026-11-12)', () => {
    it('Cinema Studio 4.0: $0.0214 per 1,000 video tokens (no video input) → $0.2057/s 480p, $0.4623/s 720p', () => {
        const r = VIDEO_PRICING['higgsfield/cinema-studio/4.0'];
        expect(r.tokenRule?.ratePerKTokens).toEqual({ '480p': 0.0214, '720p': 0.0214 });
        expect(r.pricingUrl).toBe('https://open.higgsfield.ai/models/higgsfield/cinema-studio/4.0/playground');
        expect(r.verifiedDate).toBe('2026-11-12');
        expect(videoCostUsd('higgsfield/cinema-studio/4.0', 1, '480p')).toBeCloseTo(0.2057, 3);
        expect(videoCostUsd('higgsfield/cinema-studio/4.0', 1, '720p')).toBeCloseTo(0.4623, 3);
    });
    it('Genjutsu: $0.1540 / $0.3446 / $0.8346 per second', () => {
        const r = VIDEO_PRICING['higgsfield/genjutsu/motion-transfer/v1.0'];
        expect([r.perSecond, r.perSecond720p, r.perSecond1080p]).toEqual([0.154, 0.3446, 0.8346]);
        expect(r.pricingUrl).toBe('https://open.higgsfield.ai/models/higgsfield/genjutsu/motion-transfer/v1.0/playground');
        expect(r.verifiedDate).toBe('2026-11-12');
    });
});
