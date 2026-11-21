/* ═══════════════════════════════════════════════════════════════
   t_4486dac8 — Higgsfield Genjutsu must be reachable from the
   PERFORMANCE (motion-transfer) router.

   Before this card the AD's performance tool (routePerfTransfer) had no
   Higgsfield entry, so a user holding ONLY a Higgsfield key could never pick
   Genjutsu — the AD reported "Higgsfield Genjutsu wasn't available in the
   performance routes".

   VIDEO-GRID (2026-11-11): every run names its grid cell (runPerfTransferCell, route() on that cell only).
   These tests pin:
     • the Genjutsu cell runs under a Higgsfield-only bag; no cell → a loud refusal, nothing called;
     • the request is mapped onto the manifest's Genjutsu wire (video_url +
       1–8 image_urls) THROUGH the Studio Bridge (no duplicate HTTP code here);
     • 0 references → a LOUD error before any network call;
     • the engine-pill discovery (getAvailablePerfTransferCapabilities) surfaces
       full-body-transfer for a Higgsfield-only key.

   NO paid calls: global fetch is stubbed to answer the manifest's async
   submit + poll with a completed body. Fake key only.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, afterEach } from 'vitest';
import {
    runPerfTransferCell,
    getAvailablePerfTransferCapabilities,
    type PerfTransferRequest,
} from '@/lib/ai/perf-transfer-router';

const HF_KEY = 'hf-fake-key-1234567890';
const HF_KEYS = { HIGGSFIELD_API_KEY: HF_KEY } as never;
const SOURCE = 'https://cdn.example.com/performance.mp4';
const CHAR = 'https://cdn.example.com/cellist.jpg';
const EXTRA = ['https://cdn.example.com/ref2.jpg', 'https://cdn.example.com/ref3.jpg'];
const GENJUTSU = 'higgsfield|higgsfield/genjutsu/motion-transfer/v1.0';
const routePerfTransfer = runPerfTransferCell;

afterEach(() => vi.restoreAllMocks());

/** Stub fetch for the whole Genjutsu flow: submit → (poll) completed. */
function stubGenjutsuFlow() {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        const u = String(url);
        if (init?.method === 'POST' && u.includes('/higgsfield/genjutsu/motion-transfer/')) {
            return new Response(JSON.stringify({
                status: 'queued',
                request_id: 'REQ-1',
                status_url: 'https://api.higgsfield.ai/requests/REQ-1/status',
            }), { status: 200 });
        }
        if (u.includes('/requests/REQ-1/status')) {
            return new Response(JSON.stringify({
                status: 'completed',
                request_id: 'REQ-1',
                video: { url: 'https://cdn.example.com/out.mp4' },
                usd: 0.42,
            }), { status: 200 });
        }
        // The durability re-download of the finished clip.
        if (u === 'https://cdn.example.com/out.mp4') {
            return new Response(new Uint8Array([0, 0, 0, 1]), { status: 200 });
        }
        throw new Error(`unexpected fetch: ${init?.method || 'GET'} ${u}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

function req(over: Partial<PerfTransferRequest> = {}): PerfTransferRequest {
    return {
        cell: GENJUTSU,
        drivingVideoUrl: SOURCE,
        characterImageUrl: CHAR,
        ...over,
    };
}

describe('runPerfTransferCell — Higgsfield Genjutsu reachable (t_4486dac8)', () => {
    it('no cell → a loud refusal before any network call (the card\'s engine must ride the run)', async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        await expect(routePerfTransfer(req({ cell: '' }), HF_KEYS)).rejects.toThrow(/Nothing was spent/);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('a Higgsfield-only key runs the Genjutsu cell through the Bridge', async () => {
        const fetchMock = stubGenjutsuFlow();
        const result = await routePerfTransfer(req(), HF_KEYS);

        expect(result.cell).toBe(GENJUTSU);
        expect(result.providerId).toBe('higgsfield');
        expect(result.model).toBe('higgsfield/genjutsu/motion-transfer/v1.0');
        // The durability download turns the CDN URL into a data URI for persistence.
        expect(result.videoUrl.startsWith('data:video/mp4;base64,')).toBe(true);
        // Cost comes straight from the provider's own `usd` echo when it sends one.
        expect(result.cost).toBe(0.42);

        // ── The wire body proves the perf request was mapped THROUGH the bridge
        //    onto the manifest's Genjutsu endpoint (no duplicate HTTP code here). ──
        const submit = fetchMock.mock.calls.find(
            c => (c[1] as RequestInit | undefined)?.method === 'POST'
                && String(c[0]).includes('/higgsfield/genjutsu/motion-transfer/'),
        );
        expect(submit, 'the manifest must POST the Genjutsu endpoint').toBeTruthy();
        const body = JSON.parse(String((submit![1] as RequestInit).body));
        expect(body.video_url).toBe(SOURCE);
        expect(body.image_urls).toEqual([CHAR]);
        // BYOK: the key rides ONLY in the Authorization header, never the body.
        expect(JSON.stringify(body)).not.toContain(HF_KEY);
        expect(((submit![1] as RequestInit).headers as Record<string, string>)['Authorization']).toBe(`Key ${HF_KEY}`);
    }, 20_000); // ~4 s alone (the durability download), so 5 s timed out on a busy box (2026-11-14)

    it('maps characterImageUrl + referenceImageUrls into 1–8 image_urls', async () => {
        const fetchMock = stubGenjutsuFlow();
        await routePerfTransfer(req({ referenceImageUrls: EXTRA }), HF_KEYS);

        const submit = fetchMock.mock.calls.find(
            c => (c[1] as RequestInit | undefined)?.method === 'POST'
                && String(c[0]).includes('/higgsfield/genjutsu/motion-transfer/'),
        );
        const body = JSON.parse(String((submit![1] as RequestInit).body));
        expect(body.image_urls).toEqual([CHAR, ...EXTRA]);
    });

    it('a cell the keys can\'t run (Runway Act-Two, no Runway key) is refused — never swapped for Genjutsu', async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        await expect(routePerfTransfer(req({ cell: 'runway|act-two' }), HF_KEYS)).rejects.toThrow(/Runway Act-Two/);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('0 references → a LOUD error, before any network call', async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        await expect(
            routePerfTransfer(req({ characterImageUrl: '', referenceImageUrls: [] }), HF_KEYS),
        ).rejects.toThrow(/reference images/i);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('more than 8 references → a LOUD error', async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        const nine = Array.from({ length: 9 }, (_, i) => `https://cdn.example.com/r${i}.jpg`);
        await expect(
            routePerfTransfer(req({ characterImageUrl: '', referenceImageUrls: nine }), HF_KEYS),
        ).rejects.toThrow(/at most 8/i);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('a blob: source video errors loudly (unreachable server-side)', async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        await expect(
            routePerfTransfer(req({ drivingVideoUrl: 'blob:https://app.local/abc' }), HF_KEYS),
        ).rejects.toThrow(/blob/i);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

describe('perf engine discovery — Higgsfield surfaces full-body-transfer', () => {
    it('a Higgsfield-only bag exposes full-body-transfer', () => {
        expect(getAvailablePerfTransferCapabilities(HF_KEYS)).toContain('full-body-transfer');
    });

    it('an empty bag exposes nothing (BYOK: no key → no engine)', () => {
        expect(getAvailablePerfTransferCapabilities({} as never)).toEqual([]);
    });
});
