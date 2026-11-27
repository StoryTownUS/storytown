/* H-RUN-90 follow-up guard (2026-11-11): asked size → the WIRE body's size == the size the pixel table / quote says.
   Three wires used to send another size than the card priced/showed:
   1. Seedance 2.5 audio-to-video sent 480p when 1080p was picked (fal's endpoint takes 480p/720p/1080p).
   2. LTX-2 19B sent 1280×720 for 1440p/4K — now the model offers 720p/1080p only, so the decider clamps 4K → 1080p,
      says so, and the wire, the price and the card all say 1920×1080.
   3. OpenRouter Seedance 1:1 had no pixels; the wire sends resolution + ratio, so ByteDance's table decides (960×960). */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey', 'openrouterKey']), gpuReachable: false, today: '2026-11-11' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});

import type { GenerationRequest } from '@/lib/studio-bridge/types';
import { falSeedanceA2vManifest } from '@/lib/studio-bridge/manifests/fal-seedance-a2v';
import { falLtxManifest } from '@/lib/studio-bridge/manifests/fal-ltx';
import { openrouterVideoManifest } from '@/lib/studio-bridge/manifests/openrouter-video';
import { pixelSize, sizeText } from '@/lib/studio-bridge/pixel-table';
import { videoCell, type VideoCell } from '@/components/vpb/ltx/video-cell';

const ok = (a: Awaited<ReturnType<typeof videoCell>>): VideoCell => { if ('error' in a) throw new Error(a.error); return a; };
const body = (m: typeof falLtxManifest, req: Record<string, unknown>) =>
    (m.requestTransformer(req as unknown as GenerationRequest) as { body: Record<string, unknown> }).body;

describe('Seedance 2.5 audio-to-video: the size picked is the size sent and priced', () => {
    const req = (resolution: string) => ({ capability: 'audio-to-video', prompt: 'dance', audioUrl: 'https://x/a.mp3', audioDurationSec: 6, resolution });
    it.each(['720p', '1080p'])('%s → wire %s, price at %s, table has its pixels', (res) => {
        expect(body(falSeedanceA2vManifest, req(res)).resolution).toBe(res);
        const est = falSeedanceA2vManifest.costEstimator!(req(res) as unknown as GenerationRequest);
        expect(est.unit).toContain(res);
        expect(pixelSize('fal-seedance-a2v', 'seedance-2.5-a2v', res, '16:9')).not.toBeNull();
    });
    it('1080p is priced at fal\'s 1080p rate, not 480p', () => {
        const est = falSeedanceA2vManifest.costEstimator!(req('1080p') as unknown as GenerationRequest);
        expect(est.min).toBeCloseTo(6 * 1.164, 4);
        expect(sizeText('fal-seedance-a2v', 'seedance-2.5-a2v', '1080p', '16:9')).toBe('1920×1080');
    });
});

describe('LTX-2 19B: 1440p/4K asked → clamped to 1080p everywhere (decider, card, wire, price)', () => {
    const req = (resolution: string) => ({ capability: 'video-to-video', prompt: 'p', sourceVideo: 'https://x/v.mp4', duration: 5, resolution, providerOptions: { model: 'ltx-2-19b' } });
    it.each(['1440p', '4k'])('raw %s on the wire → 1920×1080, priced at 1080p', (res) => {
        expect(body(falLtxManifest, req(res)).video_size).toEqual({ width: 1920, height: 1080 });
        expect(falLtxManifest.costEstimator!(req(res) as unknown as GenerationRequest).unit).toContain('1080p');
    });
    it('videoCell asked 4K → send 1080p, card says 1920×1080 and the clamp, wire sends that same size', async () => {
        const c = ok(await videoCell({ job: 'video-to-video', want: 'fal-ltx|ltx-2-19b', seconds: 5, resolution: '4K', aspect: '16:9', ability: 'performance-transfer' }));
        expect(c.send.resolution).toBe('1080p');
        expect(c.sizeText).toBe('1920×1080');
        expect(c.notes.join(' ')).toMatch(/doesn't make 4k — it will be made at 1920×1080/);
        const v = body(falLtxManifest, req(c.send.resolution!)).video_size as { width: number; height: number };
        expect(`${v.width}×${v.height}`).toBe(c.sizeText);
    });
});

describe('OpenRouter Seedance 2.0 1:1: wire sends resolution + ratio, the card shows ByteDance\'s pixels', () => {
    it.each([['720p', '960×960'], ['1080p', '1440×1440']])('%s 1:1 → %s', (res, px) => {
        const b = body(openrouterVideoManifest, { capability: 'text-to-video', prompt: 'p', duration: 5, resolution: res, aspectRatio: '1:1', providerOptions: { model: 'bytedance/seedance-2.0' } });
        expect(b.resolution).toBe(res);
        expect(b.aspect_ratio).toBe('1:1');
        expect(b).not.toHaveProperty('size'); // no pixel field: ByteDance's ratio table is what runs
        expect(sizeText('openrouter-video', 'bytedance/seedance-2.0', res, '1:1')).toBe(px);
    });
});
