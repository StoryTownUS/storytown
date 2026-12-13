// @vitest-environment jsdom
/* ═══════════════════════════════════════════════════════════════
   LTX-RUN-FIX-2 lock (second live AD test 2026-12-10 ~17:05, "Leo test (throwaway)", Shot 1A, one Go-ahead for 2 cards).
   LOCKS.md row "LTX = the latest on fal" (rides beside ltx-latest-lock / ltx-latest-fix-lock). No network, fake keys.
   1. Day to Night DID run (5.1 min, Take 12) but its door wrote no dev-log line → it reaches fal's day-to-night queue
      AND says so in the log.
   2. A guide frame's look goes at the SOURCE clip's pixels (Shot Edit 422: 15.1 MB 5504×3072 PNG); a picture change
      asks the smallest size that covers its source (Nano Banana Pro: 1280×720 → 1K, never 4K).
   3. A batch with one card failed still backs the cards that landed (✓ lines) — the AD's report is not held back.
   4. The browser re-sends a waiting cost row on a REFRESHED sign-in, tells the server, and the Bell line clears.
   5. The Go-ahead says the measured length (5.1 s → "5.1 s").
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const fitted = vi.fn(async (u: string, w: number, h: number) => `data:image/jpeg;fit,${w}x${h},${u}`);
vi.mock('@/lib/shape-fit', async (o) => ({ ...(await o<object>()), fitPictureToSize: (u: string, w: number, h: number) => fitted(u, w, h) }));
vi.mock('@/lib/performance-actions', () => ({ toReadableMedia: async (k: string) => `data:image/png;base64,${k}` }));

describe('1 · Day to Night reaches fal-ai/ltx-2.3-quality/day-to-night and says so in the log', () => {
    it('the card\'s model → the request → the fal queue submit (mock fetch)', async () => {
        const urls: string[] = [];
        vi.stubGlobal('fetch', vi.fn(async (u: unknown) => {
            const url = typeof u === 'string' ? u : (u as Request).url ?? String(u);
            urls.push(url);
            return Response.json({ request_id: 'r1', status_url: 'https://queue.fal.run/fal-ai/ltx-2.3-quality/requests/r1/status', response_url: 'https://queue.fal.run/fal-ai/ltx-2.3-quality/requests/r1' });
        }));
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});
        const { falLtxQualityEffectsManifest: m } = await import('@/lib/studio-bridge/manifests/fal-ltx-quality-effects');
        const req = { type: 'video', capability: 'video-to-video', prompt: 'night', sourceVideo: 'https://cdn.example/take.mp4', duration: 5, resolution: '720p',
            providerOptions: { model: 'ltx-2-3-quality-day-to-night', sourceWidth: 1280, sourceHeight: 720, sourceSeconds: 5.1 } };
        const wire = m.requestTransformer(req as never);
        const job = await m.asyncLifecycle!.submit(wire.body as Record<string, unknown>, 'fal-test-key');
        expect(urls.some((u) => u.includes('fal-ai/ltx-2.3-quality/day-to-night')), urls.join('\n')).toBe(true);
        expect(job.jobId).toMatch(/^r1\|/);
        expect(log.mock.calls.map((c) => String(c[0])).join('\n')).toMatch(/\[fal-ltx-quality-effects\] Submitting to fal-ai\/ltx-2\.3-quality\/day-to-night/);
        log.mockRestore();
        vi.unstubAllGlobals();
    });
});

describe('2a · a guide frame\'s look is sent at the source clip\'s pixels', () => {
    beforeEach(() => fitted.mockClear());
    it('LTX 2.5 Shot Edit: every look → fitPictureToSize(…, 1280, 720)', async () => {
        const { changeCardSettings } = await import('@/components/vpb/run-modifier');
        const card = await changeCardSettings('fal-ltx|ltx-2-5-shot-edit', {}, {
            pins: [{ id: 'p1', at: 1, frameKey: 'f1', lookKey: 'look-5504x3072' }], clip: 'blob:x', frames: { fps: 24, frames: 122, w: 1280, h: 720 },
        });
        expect(fitted).toHaveBeenCalledWith('data:image/png;base64,look-5504x3072', 1280, 720);
        expect(card!.keyframes).toEqual(['data:image/jpeg;fit,1280x720,data:image/png;base64,look-5504x3072']);
        expect(card!.keyframe_times).toEqual([1]);
    });
    it('sourceFrames reads the clip\'s display size (the size the looks are fitted to)', async () => {
        const { readFileSync } = await import('node:fs');
        expect(readFileSync('src/components/vpb/run-modifier.ts', 'utf8')).toMatch(/w: track\.displayWidth, h: track\.displayHeight/);
    });
});

describe('2b · a picture change asks the smallest size that covers its source', () => {
    it('Nano Banana Pro: 1280×720 → 1K (1376×768), 1920×1080 → 2K, never the 4K 5504×3072', async () => {
        const { sourcePictureResolution } = await import('@/lib/image-tools/picture-cell');
        const { pixelSize } = await import('@/lib/studio-bridge/pixel-table');
        const nbp = { providerId: 'fal-nano-banana', modelId: 'nano-banana-pro/edit' };
        expect(sourcePictureResolution(nbp, 1280, 720)).toBe('1K');
        expect(pixelSize(nbp.providerId, 'nano-banana-pro', '1K', '16:9')).toMatchObject({ w: 1376, h: 768 }); // the /edit model rides its manifest's row
        expect(sourcePictureResolution(nbp, 1920, 1080)).toBe('2K');
        expect(sourcePictureResolution(nbp, 720, 1280)).toBe('1K');
        expect(sourcePictureResolution(nbp)).toBe('4K'); // no source size → the TOP size, as before
    });
    it('editPicture runs and prices that size', async () => {
        const { readFileSync } = await import('node:fs');
        expect(readFileSync('src/lib/assistant-director/ad-picture-tools.ts', 'utf8')).toMatch(/resolution: sourcePictureResolution\(eng\.engine, pic\.width, pic\.height\)/);
        expect(readFileSync('src/lib/assistant-director/ad-budget.ts', 'utf8')).toMatch(/pc\.sourcePictureResolution\(cell\.engine/);
    });
});

describe('3 · a partly failed batch still backs what landed', () => {
    it('"Day to Night landed on Shot 1A" is not held; a ✗ line backs nothing', async () => {
        const { staleShotClaim } = await import('@/lib/assistant-director/ad-honesty-grounded');
        const batch = { tool: 'makeToolCard', ok: false, message: '1 of 2 cards made.\n✓ card mod-r: Made the Relight card mod-r: a NEW TAKE on Shot 1A (take id v12)\n✗ card mod-e: Edit Video didn\'t make it: fal refused' };
        const set = { tool: 'setToolCard', ok: true, message: 'Set the Edit Video card' };
        expect(staleShotClaim('The Day to Night take has landed on Shot 1A.', [set, batch])).toBeUndefined();
        const bad = { ...batch, message: '0 of 1 cards made.\n✗ card mod-e: Shot 1A — Edit Video didn\'t make it' };
        expect(staleShotClaim('Shot 1A is made.', [set, bad])).toBe('Shot 1A is made.');
    });
});

describe('4 · a waiting cost row is re-sent on a refreshed sign-in; the Bell line clears', () => {
    it('JWT expired → refreshSession → saved → server told → "Not being saved" line fixed', async () => {
        const inserts: unknown[] = [];
        let first = true;
        const refreshSession = vi.fn(async () => ({ data: {}, error: null }));
        vi.doMock('@/lib/supabase', () => ({ supabase: {
            auth: { refreshSession },
            from: () => ({ insert: async (row: unknown) => { inserts.push(row); if (first) { first = false; return { error: { code: 'PGRST301', message: 'JWT expired' } }; } return { error: null }; } }),
        } }));
        vi.doMock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ Authorization: 'Bearer fresh' }) }));
        const calls: Array<{ url: string; method?: string; body?: string }> = [];
        vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => { calls.push({ url, method: init?.method, body: String(init?.body ?? '') }); return Response.json({ ok: true }); }));
        const mem = new Map<string, string>();
        vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });
        localStorage.setItem('storytown-usage-outbox', JSON.stringify([{ id: 'row-1', task: 'restyle' }]));
        const ob = await import('@/lib/usage-outbox');
        ob.__resetUsageOutboxBrowser();
        const posted = Date.now() - 1000;
        const r = await ob.flushUsageOutbox();
        expect(r).toEqual({ sent: 1, left: 0 });
        expect(refreshSession).toHaveBeenCalledTimes(1);
        expect(inserts).toHaveLength(2);
        expect(calls.find((c) => c.url === '/api/usage/record' && c.method === 'DELETE')?.body).toBe(JSON.stringify({ ids: ['row-1'] }));
        const { fixedNow } = await import('@/lib/bell-recheck');
        const live = { entry: () => undefined, unlinkedSince: () => null, offlineSince: () => null, usageClearedAt: ob.usageOutboxClearedAt };
        expect(fixedNow({ message: 'Not being saved: the cost records for Settings → Usage — StoryTown could not save …', timestamp: posted }, live)).toBe(true);
        expect(fixedNow({ message: 'Not being saved: the cost records for Settings → Usage', timestamp: Date.now() + 60_000 }, live)).toBe(false);
        vi.unstubAllGlobals();
        vi.doUnmock('@/lib/supabase'); vi.doUnmock('@/lib/getAuthHeaders');
    });
    it('the server drops the rows the browser saved and its cost-record health says fine', async () => {
        const rec = await import('@/lib/usage-recorder');
        const { noteCloudRecordFailure, cloudRecordHealth } = await import('@/lib/cloud-retry');
        noteCloudRecordFailure('usage', 'JWT expired');
        expect(rec.confirmSavedUsage('user-1', ['row-x'])).toBe(0);
        expect(cloudRecordHealth().find((h) => h.kind === 'usage')?.failing).toBe(0);
    });
});

describe('5 · the Go-ahead says the measured length', () => {
    it('5.1 s → "5.1 s" (ad-budget rounds the probe to 0.1 s; the price uses the unrounded length)', async () => {
        const { quoteLine } = await import('@/lib/assistant-director/ad-job-quote');
        expect(quoteLine({ usd: 0.5, engine: 'LTX 2.3 Quality Day to Night · fal.ai', seconds: 5.1, sizeText: '1280×720' } as never)).toBe('LTX 2.3 Quality Day to Night · fal.ai · 5.1 s · 1280×720');
    });
});
