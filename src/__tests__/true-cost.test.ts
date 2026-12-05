// True cost (2026-11-09, honest pricing): the price said BEFORE spending is for the length the engine really
// makes and bills, and the cost recorded AFTER is that real charge — never $0.00 for a paid take.
// Live: Higgsfield Cinema Studio 4.0, 480p, a 1 s shot → AD said "$0.21", the take was 4 s, Usage said $0.00.
// No paid calls: fetch is stubbed.
import { describe, it, expect, vi, afterEach } from 'vitest';

const { recordUsage } = vi.hoisted(() => ({ recordUsage: vi.fn() }));
vi.mock('next/server', async (importOriginal) => {
    const actual = await importOriginal<typeof import('next/server')>();
    return { ...actual, after: (fn: () => unknown) => { void fn(); } };
});
vi.mock('@/lib/usage-recorder', () => ({ recordUsageToSupabase: recordUsage, waitingUsageCountFor: () => 0 }));

import { quoteVideoJob, quoteLine, pricedQuoteLine } from '@/lib/assistant-director/ad-job-quote';
import { snappedLengthWords, doorSeconds, doorDurations } from '@/lib/studio-bridge/reference-images';
import { withBilledCost } from '@/lib/studio-bridge/routing';
import { higgsfieldManifest } from '@/lib/studio-bridge/manifests/higgsfield';
import { FAL_MINIMAX_H3_MAX_REF_MANIFEST } from '@/lib/studio-bridge/manifests/fal-minimax-h3-max-extras';
import { encodePollToken } from '@/lib/studio-bridge/poll-token';
import { POST } from '@/app/api/studio-bridge/route';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const RATE_480 = 0.2057; // Higgsfield's published Cinema Studio 4.0 rate per second at 480p (video-pricing.ts)
const vreq = (o: Record<string, unknown>) => ({ type: 'video', capability: 'text-to-video', prompt: 'a walk', ...o }) as unknown as GenerationRequest;

afterEach(() => { vi.unstubAllGlobals(); recordUsage.mockReset(); });

describe('price BEFORE spending = the length the engine bills', () => {
    it('Higgsfield 1 s → priced as 4 s at the 480p rate, with the plain words', async () => {
        const q = await quoteVideoJob({ manifestId: 'higgsfield', seconds: 1, resolution: '480p', capability: 'text-to-video' });
        expect(q?.seconds).toBe(4);
        expect(q?.usd).toBeCloseTo(4 * RATE_480, 2);
        // LENGTH LOCK (2026-11-13): priced at the length really made, and the AD says the snap plainly.
        expect(q?.lengthNote).toMatch(/^made at 4 s, not 1 s — the shortest Higgsfield makes \(/);
        expect(pricedQuoteLine(q!)).toMatch(/4 s · .* · \$0\.82 \(made at 4 s, not 1 s — the shortest Higgsfield makes/);
    });
    it('a length the engine makes is priced as asked, with no note', async () => {
        const q = await quoteVideoJob({ manifestId: 'higgsfield', seconds: 5, resolution: '480p', capability: 'text-to-video' });
        expect(q?.seconds).toBe(5);
        expect(q?.lengthNote).toBeUndefined();
    });
    it('MiniMax H3 Max Reference door makes 1 s (no note); the plain door makes 5 s and says so', () => {
        expect(doorSeconds('fal-minimax-h3-max-ref', 1)).toBe(1);
        expect(snappedLengthWords('MiniMax', doorDurations('fal-minimax-h3-max-ref'), 1)).toBe('');
        expect(snappedLengthWords('MiniMax H3 Max', doorDurations('fal-minimax-h3-max'), 1)).toMatch(/made at 5 s, not 1 s — the shortest MiniMax H3 Max makes/);
    });
});

describe('cost AFTER = the real charge, never $0.00 for a paid take', () => {
    it('Higgsfield sends no usd → recorded from its estimator on what was SENT (4 s at 480p)', () => {
        const sent = vreq({ duration: 4, resolution: '480p' });
        const made = withBilledCost(higgsfieldManifest, sent, { provider: 'higgsfield', capability: 'text-to-video', outputUrl: 'https://x/a.mp4', cost: null as never });
        expect(made.cost).toBeCloseTo(4 * RATE_480, 2);
    });
    it('the maker\'s own reported cost wins over the estimate', () => {
        const made = withBilledCost(higgsfieldManifest, vreq({ duration: 4, resolution: '480p' }), { provider: 'higgsfield', capability: 'text-to-video', outputUrl: 'x', cost: 0.5 });
        expect(made.cost).toBe(0.5);
    });
    it('MiniMax Reference door: 1 s at its own $0.08/s', () => {
        const made = withBilledCost(FAL_MINIMAX_H3_MAX_REF_MANIFEST, vreq({ capability: 'image-to-video', duration: 1, resolution: '720p' }), { provider: 'fal-minimax-h3-max-ref', capability: 'image-to-video', outputUrl: 'x' });
        expect(made.cost).toBeCloseTo(0.08, 4);
    });
    it('a job-mode (async) Higgsfield take writes a usage row with the real cost', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'completed', request_id: 'r1', video: { url: 'https://d3u0tzju9qaucj.cloudfront.net/t.mp4' } }), { status: 200 })));
        const pollToken = encodePollToken({
            manifestId: 'higgsfield', pollUrl: 'https://api.higgsfield.ai/requests/r1/status', sent: null,
            req: vreq({ duration: 4, resolution: '480p' }), submittedAt: Date.now() - 1000,
        });
        const res = await POST(new Request('http://localhost/api/studio-bridge', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ mode: 'poll', pollToken, providerKeys: { higgsfieldKey: 'test-key' } }),
        }) as never);
        const body = await res.json();
        expect(res.status).toBe(200);
        expect(body.done).toBe(true);
        expect(body._usage.estimatedCost).toBeCloseTo(4 * RATE_480, 2);
        expect(recordUsage).toHaveBeenCalledTimes(1);
        expect(recordUsage.mock.calls[0][1]).toMatchObject({ channel: 'video', provider: 'higgsfield' });
        expect(recordUsage.mock.calls[0][1].estimatedCost).toBeCloseTo(4 * RATE_480, 2);
    });
});
