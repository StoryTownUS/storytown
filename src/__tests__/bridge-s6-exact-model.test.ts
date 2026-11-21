/* Bridge S6 — exact-model rule for lip-sync + performance transfer (owner 2026-11-06).
   A PICKED engine runs exactly that model: a failure or a missing key is loud, and no other engine
   is ever called. LivePortrait is never used for AUDIO-driven lip-sync (it needs a driving video). */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { routeLipsync } from '@/lib/ai/lipsync-router';
import { runPerfTransferCell as routePerfTransfer } from '@/lib/ai/perf-transfer-router';
import type { KeyBag } from '@/lib/ai/key-bag';

const failingFetch = () => {
    const fn = vi.fn(async () => new Response('boom', { status: 500 }));
    vi.stubGlobal('fetch', fn);
    return fn;
};
const urlsOf = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls.map(c => String(c[0]));

afterEach(() => { vi.unstubAllGlobals(); });

describe('lip-sync: picked engine is exact', () => {
    it('picked engine fails → loud error, the second engine is never called', async () => {
        const fetchFn = failingFetch();
        const bag = { FAL_KEY: 'fal-test', HEDRA_API_KEY: 'hedra-test' } as KeyBag;
        await expect(routeLipsync({
            capability: 'video-lipsync', audioUrl: 'https://x/a.mp3', videoUrl: 'https://x/v.mp4', duration: 6,
            preferredProvider: 'sync-labs',
        }, bag)).rejects.toThrow(/Sync Lipsync 2\.0 · fal failed:[\s\S]*won't try another lip-sync engine/);
        const urls = urlsOf(fetchFn);
        expect(urls.length).toBe(1);
        expect(urls[0]).toContain('fal-ai/sync-lipsync/v2');
        expect(urls.some(u => u.includes('hedra'))).toBe(false);
        expect(urls.some(u => u.includes('minimax'))).toBe(false);
    });

    it('GRID-GAPS: Hedra (price not published) runs when NAMED — only Hedra\'s current API is called, never another engine', async () => {
        const fetchFn = failingFetch();
        await expect(routeLipsync({
            capability: 'audio-to-lipsync', audioUrl: 'https://x/a.mp3', imageUrl: 'https://x/p.png', duration: 6,
            preferredProvider: 'hedra',
        }, { FAL_KEY: 'fal-test', HEDRA_API_KEY: 'hedra-test-key-0123456789' } as KeyBag)).rejects.toThrow(/Hedra Character-3 · Hedra failed:[\s\S]*won't try another lip-sync engine/);
        const urls = urlsOf(fetchFn);
        expect(urls.length).toBeGreaterThan(0);
        expect(urls.every(u => u.startsWith('https://api.hedra.com/web-app/public/'))).toBe(true);
        expect(urls.some(u => u.includes('/v1/'))).toBe(false); // the old dead paths
        expect(fetchFn.mock.calls[0][1]).toMatchObject({ headers: expect.objectContaining({ 'X-API-Key': 'hedra-test-key-0123456789' }) });
    });

    it('no voice length → refused (never an assumed 10 s), nothing called', async () => {
        const fetchFn = failingFetch();
        await expect(routeLipsync({
            capability: 'video-lipsync', audioUrl: 'https://x/a.mp3', videoUrl: 'https://x/v.mp4', preferredProvider: 'sync-labs',
        }, { FAL_KEY: 'fal-test' } as KeyBag)).rejects.toThrow(/length could not be measured/);
        expect(fetchFn).not.toHaveBeenCalled();
    });

    it('LivePortrait is never used for audio lip-sync (best available, or picked)', async () => {
        const fetchFn = failingFetch();
        // GRID-GAPS: best available reaches any PRICED engine (MiniMax H3 Max on a picture) — never LivePortrait.
        await expect(routeLipsync({
            capability: 'audio-to-lipsync', audioUrl: 'https://x/a.mp3', imageUrl: 'https://x/p.png', duration: 6,
        }, { FAL_KEY: 'fal-test' } as KeyBag)).rejects.toThrow(/MiniMax H3 Max Lip Sync · fal failed/);
        expect(urlsOf(fetchFn).some(u => u.includes('live-portrait'))).toBe(false);

        await expect(routeLipsync({
            capability: 'audio-to-lipsync', audioUrl: 'https://x/a.mp3', imageUrl: 'https://x/p.png', duration: 6,
            preferredProvider: 'liveportrait',
        }, { FAL_KEY: 'fal-test' } as KeyBag)).rejects.toThrow(/LivePortrait is not lip-sync/); // H-RUN-93: perf transfer only
        expect(urlsOf(fetchFn).some(u => u.includes('live-portrait'))).toBe(false);
    });
});

describe('performance transfer: picked engine is exact', () => {
    it('picked engine with no key → plain message, no other engine runs', async () => {
        const fetchFn = failingFetch();
        // VIDEO-GRID: the picked cell is re-decided with the request's keys — no Runway key → a loud refusal naming it.
        await expect(routePerfTransfer({
            cell: 'runway|act-two', drivingVideoUrl: 'https://x/d.mp4', characterImageUrl: 'https://x/c.png', duration: 5,
        }, { FAL_KEY: 'fal-test' } as KeyBag)).rejects.toThrow(/Runway Act-Two · Runway can't make a video to video shot here/);
        expect(fetchFn).not.toHaveBeenCalled();
    });
});
