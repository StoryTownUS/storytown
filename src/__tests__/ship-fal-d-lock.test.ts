// @vitest-environment jsdom
/* SHIP-FAL-D lock (owner GO 2026-11-13). Evidence: ~/StoryTown/handoffs/recheck-fal-2026-11-13.md "Re-check after
   ship-fal-c" — R-11 (HDR answer = preview_video + EXR zip; a paid job we can't use still gets its Usage row), R-8 (a
   job fal refused for good is red + never re-checked), R-2 (the card always says the shape; the after-check flags
   another one), R-14 (A2V card length/price = what fal makes and bills). The card-side half is ship-fal-d-cards-lock. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';

const falResult = vi.hoisted(() => ({ impl: async (): Promise<unknown> => ({ data: {} }) }));
vi.mock('@fal-ai/client', () => ({ createFalClient: () => ({ queue: { result: () => falResult.impl() } }) }));
vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-13' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'fal-test-key-0000000000' }) }));

import { getProviderById } from '@/lib/studio-bridge/registry';
import { pollAsyncJob } from '@/lib/studio-bridge/routing';
import { ProviderJobFailedError, PaidJobUnusableError } from '@/lib/studio-bridge/provider-job-failed';
import { falQueue } from '@/lib/studio-bridge/fal-queue';
import { videoCell, videoCellLine } from '@/components/vpb/ltx/video-cell';
import { verifyLanding } from '@/lib/assistant-director/ad-executor';
import { ltxA2vBill } from '@/lib/studio-bridge/manifests/fal-ltx-a2v';
import { a2vShotSeconds } from '@/lib/assistant-director/ad-muybridge-tools';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { estimateADJobAsync } from '@/lib/assistant-director/ad-budget';
import { registerMuybridgeReader, registerSegmentAdder, registerSegmentMaker, registerTrackAdder, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';
import { useSegments } from '@/stores/segment-store';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const src = (f: string) => readFileSync(f, 'utf8');
const hdrReq = { type: 'video', capability: 'hdr-look', prompt: 'night diner', sourceVideo: 'https://x/c.mp4' } as unknown as GenerationRequest;

describe('R-11 — LTX 2.3 Quality HDR: the preview is the take, the EXR zip rides along; an unusable paid job is still billed', () => {
    const hdr = getProviderById('fal-ltx-hdr')!;
    it('fal\'s real answer (preview_video + exr_frames_url) → the preview is the output, the zip url is kept', () => {
        const r = hdr.responseTransformer({ preview_video: { url: 'https://fal/p.mp4' }, exr_frames_url: { url: 'https://fal/f.zip' } }, hdrReq);
        expect(r.outputUrl).toBe('https://fal/p.mp4');
        expect(r.metadata?.exrZipUrl).toBe('https://fal/f.zip');
        expect(hdr.responseTransformer({ preview_video: { url: 'https://fal/p.mp4' }, exr_frames_url: 'https://fal/g.zip' }, hdrReq).metadata?.exrZipUrl).toBe('https://fal/g.zip');
    });
    it('a COMPLETED job whose answer can\'t be read → PaidJobUnusableError (terminal) carrying what was charged', async () => {
        const life = hdr.asyncLifecycle!;
        const poll = life.poll;
        life.poll = async () => ({ done: true, result: { something_else: 1 } });
        try {
            const e = await pollAsyncJob('fal-ltx-hdr', 'r|||fal-ai/ltx-2.3-quality/hdr', { FAL_KEY: 'k' } as never, hdrReq, null, 'gen-1').catch((x) => x);
            expect(e).toBeInstanceOf(PaidJobUnusableError);
            expect(e).toBeInstanceOf(ProviderJobFailedError); // → jobFailed 422: polling stops
            expect(e.charged).toBe(hdr.costEstimator!(hdrReq).min);
            expect(e.charged).toBeGreaterThan(0);
            expect(e.message).toMatch(/finished the job and it was charged, but the app could not use what came back .* Nothing landed — the charge is written in Settings → Usage\./);
            expect(e.message).not.toMatch(/\$/); // NO-PRICES: the amount lives in Usage only
        } finally { life.poll = poll; }
    });
    it('the poll leg writes that job\'s Usage row (422 + _usage), and the browser list records it too', () => {
        const route = src('src/app/api/studio-bridge/route.ts');
        expect(route).toMatch(/pollErr instanceof PaidJobUnusableError\) \{\s*return respondWithUsage\(\{ jobFailed: true[\s\S]{0,400}estimatedCost: pollErr\.charged, success: false[\s\S]{0,40}\}, req, 422\)/);
        expect(src('src/lib/studio-bridge/run-bridge-job.ts')).toMatch(/if \(data\?\._usage\) \(await import\('@\/lib\/fetchAI'\)\)\.recordUsageFromResponse\(data\);\s*throw bridgeErrorFrom/);
    });
});

describe('R-8 — a job fal refused for good is a terminal failure with fal\'s reason (never "check again" forever)', () => {
    it('result 422 → ProviderJobFailedError in plain words; a 500 stays a plain Error (the paid job is kept)', async () => {
        falResult.impl = async () => { throw { status: 422, body: { detail: [{ loc: ['body', 'resolution'], msg: 'Input should be a valid dictionary' }] } }; };
        const e = await falQueue('k', 'fal-ai/ltx-2.3-quality/hdr').result('r1').catch((x) => x);
        expect(e).toBeInstanceOf(ProviderJobFailedError);
        expect(e.message).toBe('fal refused the job: resolution: Input should be a valid dictionary');
        falResult.impl = async () => { throw { status: 500, body: 'boom' }; };
        const e2 = await falQueue('k', 'x/y').result('r1').catch((x) => x);
        expect(e2).not.toBeInstanceOf(ProviderJobFailedError);
        expect(e2.message).toMatch(/HTTP 500/);
    });
    it('the fal result retry loops pass that failure straight through (never 3 retries then a plain Error)', () => {
        for (const f of ['fal-flux-3-max', 'fal-kling-v3', 'fal-kling-v4', 'fal-minimax-h3-max-recast', 'fal-minimax-h3-max', 'fal-minimax-h3-max-extras', 'fal-seedvr']) {
            expect(src(`src/lib/studio-bridge/manifests/${f}.ts`), f).toMatch(/\.result\(requestId[\s\S]{0,400}catch \(e\) \{\s*if \(e instanceof ProviderJobFailedError\) throw e;/);
        }
        expect(src('src/lib/studio-bridge/manifests/fal-ltx-a2v.ts')).toMatch(/resultRes\.status === 400 \|\| resultRes\.status === 422\) throw new ProviderJobFailedError/);
    });
});

describe('R-2 — the card always names the shape it will make; the after-check flags a file in another shape', () => {
    const noQuote = { quote: async () => ({ usd: 0.14, sizeText: null }) } as never;
    it('Turbo text-to-video with no size → the card line still says the shape', async () => {
        for (const aspect of ['16:9', '21:9']) {
            const c = await videoCell({ job: 'text-to-video', want: 'fal-minimax-h3-max-turbo|minimax-h3-max-turbo', seconds: 5, aspect }, noQuote);
            if ('error' in c) throw new Error(c.error);
            // FIX P1 (KC11-3): the size word leads ("768p at 16:9") — the shape is still said, never alone where a size goes
            expect(videoCellLine(c)).toMatch(new RegExp(`5 s · (\\S+ at )?${aspect} · exact size shown after the first take`));
        }
        expect(src('src/lib/assistant-director/ad-budget.ts')).toMatch(/sizeText: `\$\{ask\.source \? .*\$\{cellSizeWords\(cell\)\}`, seconds: cell\.send\.seconds/); // the AD's pay card: same words (after the measured source)
    });
    it('no shape named by the director → the after-check compares the file to the shape SENT', async () => {
        const readers = {
            readFile: async () => ({ size: 50_000, type: 'video/mp4' }), binItem: () => null, shotPicture: () => null,
            timelineClip: () => ({ kind: 'video', mediaKey: 'k1', savedMediaKey: 'k1' }),
            probe: async () => ({ opens: true, width: 1344, height: 768, duration: 5.2 }),
        };
        const res = await verifyLanding('makeSegment', { ok: true, message: 'New take 3', data: { ok: true, segmentId: 's', clipId: 'c', take: 3, sent: { seconds: 5, aspect: '21:9' } } } as never, readers as never, {});
        expect(res.message).toMatch(/came out 16:9 \(1344×768\), not 21:9 as asked/);
    });
});

describe('R-14 — LTX 2.3 Quality A2V: card length and price = what fal makes and bills', () => {
    const a2v = getProviderById('fal-ltx-a2v')!;
    const req = { type: 'video', capability: 'audio-to-video', prompt: 'p', audioUrl: 'https://x/a.wav', audioDurationSec: 5, resolution: '720p', aspectRatio: '16:9' } as unknown as GenerationRequest;
    it('one bill: 5 s of sound → 121 frames at the 1280×768 fal makes, MP rounded up; card = billed', () => {
        expect(ltxA2vBill(req)).toEqual({ numFrames: 121, width: 1280, height: 768, cost: +(119 * 0.0024075).toFixed(4) });
        expect(a2v.costEstimator!(req).min).toBe(ltxA2vBill(req).cost);
        expect(a2v.responseTransformer({ video: { url: 'https://fal/v.mp4' } }, req).cost).toBe(ltxA2vBill(req).cost); // never 49 frames × 1280×720
    });

    const snapshot: TimelineSnapshot = {
        shots: [], timeline: { id: 'tl1', name: 'Film' }, otherTimelines: [], tracks: [{ id: 'A6', name: 'A6', kind: 'audio', muted: false, locked: false }],
        clips: [{ id: 'clip-voice', trackId: 'A6', kind: 'audio', start: 34.6, end: 40.399, duration: 5.799, name: 'voice', assetId: 'va', sourceIn: 0, speed: 1 }] as never,
        segments: [], pictures: [], drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 40.399,
    };
    let placed: number | undefined;
    beforeEach(() => {
        placed = undefined;
        useSegments.setState({ segments: [] } as never);
        registerMuybridgeReader(() => snapshot);
        registerTrackAdder((kind) => ({ ok: true, trackId: `track-${kind}-1`, trackName: 'V9', kind }));
        registerSegmentAdder((a) => { placed = a.duration; return { ok: false, error: 'stopped by the test' }; });
        registerSegmentMaker(async (id: string) => ({ ok: false, segmentId: id, error: 'stopped by the test' }) as never);
    });
    afterEach(() => { registerMuybridgeReader(null); registerSegmentAdder(null); registerSegmentMaker(null); registerTrackAdder(null); });

    it('a new A2V shot is PLACED as long as the card prices it (the sound left under it), so the run slices that length', async () => {
        const args = { job: 'audio-to-video', engine: 'fal-ltx-a2v|ltx-2.3-quality-a2v', prompt: 'a waitress talks quietly', start: 34.6, soundClipId: 'clip-voice' };
        expect(a2vShotSeconds(args)).toBeCloseTo(5.799, 3);
        expect(a2vShotSeconds({ ...args, start: 36.6 })).toBeCloseTo(3.799, 3); // starts mid-voice → the rest of it
        expect(a2vShotSeconds({ ...args, duration: 4 })).toBe(4); // asked length wins
        const est = await estimateADJobAsync(getADTool('makeSegment')!, args);
        await getADTool('makeSegment')!.run(args);
        expect(placed).toBeCloseTo(est.quote!.seconds!, 2);
    });
});
