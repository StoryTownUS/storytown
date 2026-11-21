// Engine truth (2026-11-09): result hosts, Higgsfield sizes + price, MiniMax Reference door length +
// price ("which door runs"), and "made but not saved" keeping the maker URL. No paid calls.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as proxyMedia } from '@/app/api/proxy-media/route';
import { higgsfieldManifest } from '@/lib/studio-bridge/manifests/higgsfield';
import { FAL_MINIMAX_H3_MAX_REF_MANIFEST } from '@/lib/studio-bridge/manifests/fal-minimax-h3-max-extras';
import { shotRunDoor, doorSeconds } from '@/lib/studio-bridge/reference-images';
import { saveMakerResult, MadeNotSavedError } from '@/components/vpb/ltx/clip-ai';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const vreq = (o: Record<string, unknown>) => ({ type: 'video', capability: 'text-to-video', prompt: 'a walk', ...o }) as unknown as GenerationRequest;
const proxied = (u: string) => proxyMedia(new NextRequest(`http://localhost/api/proxy-media?url=${encodeURIComponent(u)}`));

afterEach(() => vi.unstubAllGlobals());

describe('proxy-media result hosts', () => {
    it('lets the makers\' real result hosts through', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 200, headers: { 'content-type': 'video/mp4' } })));
        for (const u of [
            'https://d3u0tzju9qaucj.cloudfront.net/a/b.mp4',          // Higgsfield (the lost take)
            'https://dnznrvs05pmza.cloudfront.net/x.mp4',             // Runway
            'https://storage.cdn-luma.com/x.mp4',                      // Luma
            'https://delivery.eu1.bfl.ai/x.png',                       // BFL
            'https://v3b.fal.media/files/x.mp4',                       // fal (already there)
        ]) expect((await proxied(u)).status, u).toBe(200);
    });
    it('still blocks the rest of cloudfront.net', async () => {
        expect((await proxied('https://dabcdefg.cloudfront.net/x.mp4')).status).toBe(400);
    });
});

describe('Higgsfield Cinema Studio 4.0', () => {
    it('offers only the sizes it makes and refuses 1080p before a paid call', () => {
        expect(higgsfieldManifest.videoControls?.resolutions).toEqual(['480p', '720p']);
        expect(() => higgsfieldManifest.requestTransformer(vreq({ duration: 5, resolution: '1080p' }))).toThrow(/Nothing was sent/);
        expect(higgsfieldManifest.requestTransformer(vreq({ duration: 5, resolution: '720p' })).body.resolution).toBe('720p');
    });
    it('prices from Higgsfield\'s published token rate ($0.2057/s 480p, $0.4623/s 720p)', () => {
        const at = (resolution: string) => higgsfieldManifest.costEstimator(vreq({ duration: 5, resolution })).min;
        expect(at('720p')).toBeCloseTo(0.4623 * 5, 2);
        expect(at('480p')).toBeCloseTo(0.2057 * 5, 2);
    });
});

describe('MiniMax H3 Max — the Reference door that really runs', () => {
    const refReq = (duration: number) => vreq({ capability: 'image-to-video', duration, resolution: '720p' });
    it('sends the length the shot asked for (1 s stays 1 s)', () => {
        expect(FAL_MINIMAX_H3_MAX_REF_MANIFEST.requestTransformer(refReq(1)).body.duration).toBe(1);
        expect(doorSeconds('fal-minimax-h3-max-ref', 1)).toBe(1);
        expect(doorSeconds('fal-minimax-h3-max', 1)).toBe(5); // the plain door really makes 5 s
    });
    it('prices at the Reference door\'s own rate ($0.08/s at 768p), not the text-to-video promo', () => {
        expect(FAL_MINIMAX_H3_MAX_REF_MANIFEST.costEstimator(refReq(1)).min).toBeCloseTo(0.08, 4);
    });
    it('a shot from a first frame runs on the picked door, @Sal or not (AD-FIX I1: never the reference door next to a first frame)', () => {
        // AD-FIX I1 (owner 2026-11-17, KR5-1): a first frame goes to the engine's own image-to-video endpoint; the
        // Reference door (reference-to-video) is never used next to it — Sal's picture is on the card's Skips line.
        expect(shotRunDoor('fal-minimax-h3-max', 'minimax-h3-max', 'image-to-video', ['Sal'])).toMatchObject({ manifestId: 'fal-minimax-h3-max', viaRefDoor: false });
        expect(shotRunDoor('fal-minimax-h3-max', 'minimax-h3-max', 'image-to-video', [])).toMatchObject({ manifestId: 'fal-minimax-h3-max', viaRefDoor: false });
    });
});

describe('made but not saved', () => {
    it('a failed download keeps the maker URL (retry re-downloads, never re-runs)', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Host not allowed' }), { status: 400 })));
        const url = 'https://maker.example/take.mp4';
        const err = await saveMakerResult(url, 'video', 'Higgsfield', 'x').catch((e) => e);
        expect(err).toBeInstanceOf(MadeNotSavedError);
        expect(err.resultUrl).toBe(url);
        expect(err.message).toMatch(/HTTP 400 — Host not allowed/);
        expect(err.message).toMatch(/Try saving again/);
    });
});
