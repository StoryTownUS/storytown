/* ═══════════════════════════════════════════════════════════════
   t_979c6bae — Genjutsu PRICE in the cost data the AD gate reads, and the
   HIGHEST resolution when none is chosen.

   Facts verified against Higgsfield's own pages (2026-10-24):
     • model page (open.higgsfield.ai/models/higgsfield/genjutsu/motion-transfer/
       v1.0/playground): "$0.154 at 480p, $0.3446 at 720p, $0.8346 at 1080p.
       Input duration is rounded up to the nearest whole second. Rates before any
       customer discount." (t_55b5a65c — 1080p is the LIST rate 0.8346, not the
       0.816 discounted figure; and seconds round UP.)
     • docs model page: `resolution` param, default "720p", allowed
       720p | 480p | 1080p — FIXED tiers, no "match the source" mode.

   These tests pin:
     • the manifest's costEstimator prices a Genjutsu (video-to-video) run from
       the ONE video table, so the AD's spend gate stops saying "no clear price";
     • Soul 2 still returns 0 (no published static rate); Cinema Studio 4.0 prices from
       Higgsfield's published token rate (2026-11-09);
     • the perf adapter (Genjutsu cell) picks 1080p (highest) when the caller names no tier and
       SAYS SO (resolutionNote); an explicit tier is honoured exactly;
     • a run logs a real cost (the provider's `usd`, else the ONE table);
     • pickPerfTransferProvider is the perf router's ONE selection rule.

   NO paid calls: fetch is stubbed for the Genjutsu submit/poll flow; fake key.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { higgsfieldManifest } from '@/lib/studio-bridge/manifests/higgsfield';
import { VIDEO_PRICING, videoCostUsd } from '@/lib/studio-bridge/video-pricing';
import { runPerfTransferCell, type PerfTransferRequest } from '@/lib/ai/perf-transfer-router';
import { pickPerfTransferProvider } from '@/lib/ai/perf-transfer-pick';
// VIDEO-GRID (2026-11-11): every run names its grid cell and goes through route() on it.
const routePerfTransfer = runPerfTransferCell;
import { estimateADToolCostAsync } from '@/lib/assistant-director/ad-budget';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

afterEach(() => vi.restoreAllMocks());

const GENJUTSU_ID = 'higgsfield/genjutsu/motion-transfer/v1.0';
const HF_KEY = 'hf-fake-key-1234567890';
const HF_KEYS = { HIGGSFIELD_API_KEY: HF_KEY } as never;
const SOURCE = 'https://cdn.example.com/performance.mp4';
const CHAR = 'https://cdn.example.com/cellist.jpg';

/** Stub the whole Genjutsu flow; `usd` is what the provider echoes (null = none). */
function stubGenjutsuFlow(usd: number | null) {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        const u = String(url);
        if (init?.method === 'POST' && u.includes('/higgsfield/genjutsu/motion-transfer/')) {
            return new Response(JSON.stringify({
                status: 'queued', request_id: 'REQ-1',
                status_url: 'https://api.higgsfield.ai/requests/REQ-1/status',
            }), { status: 200 });
        }
        if (u.includes('/requests/REQ-1/status')) {
            return new Response(JSON.stringify({
                status: 'completed', request_id: 'REQ-1',
                video: { url: 'https://cdn.example.com/out.mp4' },
                ...(usd != null ? { usd } : {}),
            }), { status: 200 });
        }
        if (u === 'https://cdn.example.com/out.mp4') {
            return new Response(new Uint8Array([0, 0, 0, 1]), { status: 200 });
        }
        throw new Error(`unexpected fetch: ${init?.method || 'GET'} ${u}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

function req(over: Partial<PerfTransferRequest> = {}): PerfTransferRequest {
    return { cell: 'higgsfield|higgsfield/genjutsu/motion-transfer/v1.0', drivingVideoUrl: SOURCE, characterImageUrl: CHAR, ...over };
}

describe('Genjutsu price — the ONE table + the manifest estimator', () => {
    it('VIDEO_PRICING carries Genjutsu per-second, resolution-tiered rates', () => {
        const rate = VIDEO_PRICING[GENJUTSU_ID];
        expect(rate, 'Genjutsu must be in the ONE video price table').toBeTruthy();
        expect(rate.perSecond).toBe(0.154);       // 480p list
        expect(rate.perSecond720p).toBe(0.3446);   // 720p list
        expect(rate.perSecond1080p).toBe(0.8346);  // 1080p LIST (NOT the 0.816 discount)
        expect(rate.verified).toBe(true);
        expect(rate.pricingUrl).toContain('higgsfield');
    });

    it('videoCostUsd rounds input seconds UP (Genjutsu bills whole seconds)', () => {
        // 5.04 s → 6 s billed.
        expect(videoCostUsd(GENJUTSU_ID, 5.04, '1080p')).toBe(+(0.8346 * 6).toFixed(4)); // 9.792
        // An exact whole second is unchanged.
        expect(videoCostUsd(GENJUTSU_ID, 6, '1080p')).toBe(+(0.8346 * 6).toFixed(4));
        // Just over a whole second still rounds up.
        expect(videoCostUsd(GENJUTSU_ID, 5.0001, '720p')).toBe(+(0.3446 * 6).toFixed(4));
    });

    it('costEstimator prices a Genjutsu run: per-second × duration at the tier', () => {
        const est = higgsfieldManifest.costEstimator({
            type: 'video', capability: 'video-to-video', prompt: '',
            duration: 5, resolution: '1080p',
        } as unknown as GenerationRequest);
        // 5 s × $0.8346/s (1080p list) = $4.173
        expect(est.min).toBe(4.173);
        expect(est.max).toBe(4.173);
        expect(est.unit).toMatch(/per-second/);
    });

    it('costEstimator rounds a fractional duration up (5.04 s → 6 s)', () => {
        const est = higgsfieldManifest.costEstimator({
            type: 'video', capability: 'video-to-video', prompt: '',
            duration: 5.04, resolution: '1080p',
        } as unknown as GenerationRequest);
        // 6 s (ceil) × $0.8346/s = $5.0076
        expect(est.min).toBe(+(0.8346 * 6).toFixed(4));
    });

    it('costEstimator defaults to 5 s when the caller sent no duration', () => {
        const est = higgsfieldManifest.costEstimator({
            type: 'video', capability: 'video-to-video', prompt: '',
        } as unknown as GenerationRequest);
        // 5 s × $0.154/s (base 480p) = $0.77
        expect(est.min).toBe(videoCostUsd(GENJUTSU_ID, 5));
        expect(est.min).toBeGreaterThan(0);
    });

    it('Soul 2 prices its published rate ($0.0057 unasked/1080p); Cinema Studio 4.0 prices from its published token rate', () => {
        const soul = higgsfieldManifest.costEstimator({
            type: 'image', capability: 'text-to-image', prompt: '',
        } as unknown as GenerationRequest);
        expect(soul.min).toBe(0.0057);

        const cinema = higgsfieldManifest.costEstimator({
            type: 'video', capability: 'text-to-video', prompt: '', duration: 10,
        } as unknown as GenerationRequest);
        // 10 s, no size → 720p: 1280×720×10×24/1024 tokens × $0.0214/1k (2026-11-09 Higgsfield page).
        expect(cinema.min).toBe(videoCostUsd('higgsfield/cinema-studio/4.0', 10, '720p'));
        expect(cinema.min).toBeCloseTo(4.623, 2);
    });
});

describe('Genjutsu resolution — highest tier when none is chosen', () => {
    it('no requested tier → 1080p (highest) AND says so', async () => {
        stubGenjutsuFlow(0.42);
        const result = await routePerfTransfer(req(), HF_KEYS);
        expect(result.resolution).toBe('1080p');
        expect(result.resolutionNote).toMatch(/highest/i);
    });

    it('an explicit tier is honoured exactly (no note)', async () => {
        stubGenjutsuFlow(0.42);
        const result = await routePerfTransfer(req({ resolution: '480p' }), HF_KEYS);
        expect(result.resolution).toBe('480p');
        expect(result.resolutionNote).toBeUndefined();
    });

    it('the chosen tier rides the wire body (resolution: 1080p)', async () => {
        const fetchMock = stubGenjutsuFlow(0.42);
        await routePerfTransfer(req(), HF_KEYS);
        const submit = fetchMock.mock.calls.find(
            c => (c[1] as RequestInit | undefined)?.method === 'POST'
                && String(c[0]).includes('/higgsfield/genjutsu/motion-transfer/'),
        );
        const body = JSON.parse(String((submit![1] as RequestInit).body));
        expect(body.resolution).toBe('1080p');
    });
});

describe('Genjutsu cost in the result (Usage records a real number)', () => {
    it('uses the provider `usd` echo when it sends one', async () => {
        stubGenjutsuFlow(0.42);
        const result = await routePerfTransfer(req(), HF_KEYS);
        expect(result.cost).toBe(0.42);
    });

    it('falls back to the ONE table when the provider echoes no usd', async () => {
        stubGenjutsuFlow(null);
        const result = await routePerfTransfer(req({ resolution: '720p' }), HF_KEYS);
        // 5 s × $0.3446/s = $1.723
        expect(result.cost).toBeCloseTo(1.723, 3);
        expect(result.model).toBe(GENJUTSU_ID); // the ledger's model is the cell's real model, not a router id
    });
});

describe('pickPerfTransferProvider — the perf router ONE selection rule', () => {
    it('a Higgsfield-only bag picks higgsfield-genjutsu', () => {
        expect(pickPerfTransferProvider({ capability: 'full-body-transfer' }, HF_KEYS)).toBe('higgsfield-genjutsu');
    });

    it('no key → undefined (nothing would run)', () => {
        expect(pickPerfTransferProvider({ capability: 'full-body-transfer' }, {} as never)).toBeUndefined();
    });

    it('a forced preferredProvider that has no key → undefined (no substitution)', () => {
        expect(
            pickPerfTransferProvider({ capability: 'full-body-transfer', preferredProvider: 'luma-ray-edit' }, HF_KEYS),
        ).toBeUndefined();
    });
});

describe('the AD spend gate prices a Genjutsu performance transfer', () => {
    it('estimateADToolCostAsync returns a real number for perfTransfer', async () => {
        // The gate builds the key bag from the user's config (client-only). Stand
        // in a Higgsfield-keyed config so the perf engine resolves to Genjutsu.
        vi.doMock('@/lib/providerStore', () => ({
            getProviderConfig: () => ({ higgsfieldKey: HF_KEY }),
        }));
        // VIDEO-GRID: the video decider reads the grid truth of this browser — a Higgsfield key held.
        vi.doMock('@/lib/studio-bridge/browser-truth', () => {
            const ctx = () => ({ keyBag: new Set(['higgsfieldKey']), gpuReachable: false, today: '2026-11-11' });
            return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
        });
        vi.resetModules();
        const budget = await import('@/lib/assistant-director/ad-budget');
        const tool = getADTool('perfTransfer')!;
        const cost = await budget.estimateADToolCostAsync(tool, {
            capability: 'full-body-transfer', duration: 5, resolution: '1080p',
        });
        // 5 s × $0.8346/s (1080p list) = $4.173 — NOT null ("no clear price") and NOT 0.
        expect(cost).toBeCloseTo(4.173, 2);
    });
});
