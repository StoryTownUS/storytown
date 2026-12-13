// @vitest-environment jsdom
/* SHIP-FAL-A lock (owner ship bar 2026-11-13: every fal tool makes one working take; "engine shown ≠ engine run"
   and requests the maker rejects block ship). Evidence: ~/StoryTown/handoffs/step3-paid-2026-11-13.md.
   S3-24 (server route importing a client module) is locked by server-no-client-import.test.ts. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey', 'higgsfieldKey']), gpuReachable: false, today: '2026-11-13' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'fal-test-key-0000000000', higgsfieldKey: 'hf-test-key-000000000' }) }));
const runBridgeJob = vi.fn(async (_a: unknown) => ({ cdnUrl: 'https://cdn.example/out.mp4', cost: 0.18 }));
vi.mock('@/lib/studio-bridge/run-bridge-job', async (orig) => ({ ...(await orig<object>()), runBridgeJob: (a: unknown) => runBridgeJob(a) }));
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<object>()), getMedia: async () => new Blob(['x'], { type: 'video/mp4' }) }));
vi.mock('@/lib/bin-media', async (orig) => ({ ...(await orig<object>()), putMediaToBin: vi.fn(async () => 'ba-test') }));

import { GRID } from '@/lib/studio-bridge/grid';
import { runFinishingTool } from '@/lib/studio-bridge/finishing-tool';
import { toFriendlyError } from '@/lib/studio-bridge/friendly-error';
import { videoCell, nearestAspect, type VideoCell } from '@/components/vpb/ltx/video-cell';
import { estimateADJobAsync } from '@/lib/assistant-director/ad-budget';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { registerMuybridgeReader, registerSegmentAdder, registerSegmentMaker, registerTrackAdder, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';
import { useSegments } from '@/stores/segment-store';
import { getEditorProviderOptions } from '@/components/image-editor-providers';
import { getProviderById } from '@/lib/studio-bridge/registry';
import type { Segment } from '@/lib/segments';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const noQuote = { quote: async () => ({ usd: 1, sizeText: null }) } as never;
const cellOf = async (a: Parameters<typeof videoCell>[0]) => videoCell(a, noQuote);

describe('S3-13 / S3-14 — a finishing card\'s Prompt reaches the engine; a failure says the maker\'s reason', () => {
    const cells = GRID.flatMap((r) => r.cells).filter((c) => c.door.manifestId === 'fal-ltx-detailer' || c.door.manifestId === 'fal-ltx-hdr');
    it.each(['fal-ltx-detailer', 'fal-ltx-hdr'])('%s: the card Prompt is the request prompt', async (door) => {
        const cell = cells.find((c) => c.door.manifestId === door)!;
        expect(cell, `${door} on the grid`).toBeTruthy();
        runBridgeJob.mockClear();
        const realFetch = global.fetch;
        global.fetch = vi.fn(async () => ({ ok: true, blob: async () => new Blob(['y']) })) as unknown as typeof fetch;
        try {
            await runFinishingTool({ job: cell.jobs[0], modelId: cell.doorModelId, door, inputMediaKey: 'clip:test', settings: { prompt: '  Rich HDR look, deep blacks.  ' } }).catch(() => undefined);
        } finally { global.fetch = realFetch; }
        expect(runBridgeJob).toHaveBeenCalledTimes(1);
        expect((runBridgeJob.mock.calls[0][0] as { request: { prompt: string } }).request.prompt).toBe('Rich HDR look, deep blacks.');
    });

    it('an engine\'s own refusal is the headline, never a bare "This model failed"', () => {
        const f = toFriendlyError(new Error("LTX 2.3 22B Detailer needs a prompt describing the clip's real content."));
        expect(f.friendly).toMatch(/needs a prompt/);
        expect(f.friendly).not.toMatch(/Details are in the error log/);
    });
});

describe('S3-20 / S3-29 — shape and length the engine can\'t take are snapped BEFORE the card and said', () => {
    it('nearestAspect: 2.39:1 → 21:9 on the MiniMax list; a listed shape stays; no list = any', () => {
        expect(nearestAspect(['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'], '2.39:1')).toBe('21:9');
        expect(nearestAspect(['16:9', '9:16'], '16:9')).toBe('16:9');
        expect(nearestAspect([], '2.39:1')).toBe('2.39:1');
    });
    it.each(['fal-minimax-h3-max-turbo|minimax-h3-max-turbo', 'fal-minimax-h3-max|minimax-h3-max'])('%s on a 2.39:1 film → sent 21:9, said on the card', async (want) => {
        const c = await cellOf({ job: 'text-to-video', want, seconds: 5, aspect: '2.39:1' }) as VideoCell;
        expect('error' in c ? c : null).toBeNull();
        expect(c.send.aspect).toBe('21:9');
        expect(c.notes.join(' ')).toMatch(/21:9 — the closest shape .* makes \(it doesn't make 2\.39:1\)/);
    });
    it('Veo 3.1 (fal) asked 5 s → made at 6 s (4/6/8 only), said once on the card', async () => {
        const c = await cellOf({ job: 'text-to-video', want: 'fal-veo31|veo-3.1', seconds: 5 }) as VideoCell;
        expect(c.send.seconds).toBe(6);
        expect(c.notes.filter((n) => /6 s/.test(n))).toHaveLength(1);
        expect(getProviderById('fal-veo31')?.videoControls?.durationsSec).toEqual([4, 6, 8]);
    });
});

describe('S3-28 / S3-17 — a job the engine can\'t take is refused BEFORE the card', () => {
    it('Seedance 2.0 (fal) is never offered for text-to-video (no endpoint wired)', async () => {
        const c = await cellOf({ job: 'text-to-video', want: 'fal-seedance|seedance-2.0', seconds: 5 });
        expect('error' in c && c.error).toMatch(/not an engine that makes a text to video shot[\s\S]*Nothing was spent/);
    });
    it('best available audio-to-video is a door that really takes audio (never fal LTX-2.5 Fast, which route() refuses)', async () => {
        const c = await cellOf({ job: 'audio-to-video', seconds: 5 }) as VideoCell;
        expect(getProviderById(c.run.manifestId)?.capabilities).toContain('audio-to-video');
    });
    it('Kling O3 Edit refuses a 960×544 source (720 px minimum) with the plain reason', async () => {
        const c = await cellOf({ job: 'video-to-video', want: 'fal-kling-o3-edit|kling-o3-edit-standard', seconds: 5, source: { w: 960, h: 544 } });
        expect('error' in c && c.error).toMatch(/at least 720 px tall — this take is 544\..*or pick another model\. Nothing was spent/);
        const ok = await cellOf({ job: 'video-to-video', want: 'fal-kling-o3-edit|kling-o3-edit-standard', seconds: 5, source: { w: 1920, h: 1080 } });
        expect('error' in ok ? ok.error : '').toBe('');
    });
});

describe('S3-26 / S3-27 — a NEW shot\'s card and run are the engine the director named', () => {
    const snapshot: TimelineSnapshot = {
        shots: [], timeline: { id: 'tl1', name: 'Film' }, otherTimelines: [], tracks: [],
        clips: [{ id: 'clip-voice', trackId: 'A1', kind: 'audio', start: 0, end: 5.8, duration: 5.8, name: 'SE voice' }] as never, segments: [], pictures: [],
        drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 0,
    };
    let atMake: { pick?: string; pin?: string; aspect?: string } | null = null;
    beforeEach(() => {
        atMake = null;
        useSegments.setState({ segments: [] } as never);
        let n = 0;
        registerMuybridgeReader(() => snapshot);
        registerTrackAdder((kind) => ({ ok: true, trackId: `track-${kind}-1`, trackName: 'V9', kind }));
        registerSegmentAdder((a) => {
            n += 1;
            const seg = { id: `seg-n${n}`, trackId: a.trackId ?? '', start: a.start, duration: a.duration ?? 5, job: a.job ?? 'text-to-video', prompt: a.prompt ?? '', modelPick: a.modelPick, source: {}, status: 'idle' } as unknown as Segment;
            useSegments.getState().add(seg);
            return { ok: true, segment: seg };
        });
        registerSegmentMaker(async (id: string, pin?: string) => {
            const s = useSegments.getState().segments.find((x) => x.id === id);
            atMake = { pick: s?.modelPick, pin, aspect: s?.aspect };
            return { ok: false, segmentId: id, error: 'stopped by the test' } as never;
        });
    });
    afterEach(() => { registerMuybridgeReader(null); registerSegmentAdder(null); registerSegmentMaker(null); registerTrackAdder(null); });

    it.each([
        ['audio-to-video', 'fal-ltx-a2v|ltx-2.3-quality-a2v'],
        ['audio-to-video', 'fal-seedance-a2v|seedance-2.5-a2v'],
        ['audio-to-video', 'fal-ltx-fast-a2v|ltx-2-5-fast-a2v'],
        ['audio-to-video', 'fal-ltx-pro-a2v|ltx-2-5-pro-a2v'],
        ['text-to-video', 'fal-happyhorse|happy-horse-1.1'],
    ])('%s · %s: card cell = named; the placed shot runs that cell', async (job, engine) => {
        const tool = getADTool('makeSegment')!;
        const args = { job, engine, prompt: 'Maya at the counter', start: 90, ...(job === 'audio-to-video' ? { soundClipId: 'clip-voice' } : {}) };
        const est = await estimateADJobAsync(tool, args);
        expect(est.cellId).toBe(engine);
        await tool.run({ ...args, cell: est.cellId });
        expect(atMake).toMatchObject({ pick: engine, pin: engine });
    });

    it('an a2v new shot is priced at its sound clip\'s length, not 5 s / 1 s', async () => {
        const est = await estimateADJobAsync(getADTool('makeSegment')!, { job: 'audio-to-video', engine: 'fal-ltx-a2v|ltx-2.3-quality-a2v', prompt: 'x', start: 0, soundClipId: 'clip-voice' });
        expect(est.quote?.seconds).toBe(5.8);
    });

    it('generateVideo\'s shape (aspectRatio) rides on the new shot — the runner never falls back to the film\'s 2.39:1', async () => {
        await getADTool('generateVideo')!.run({ prompt: 'a diner at night', engine: 'fal-minimax-h3-max-turbo|minimax-h3-max-turbo', aspectRatio: '16:9' });
        expect(atMake?.aspect).toBe('16:9');
    });
});

describe('S3-1 — Higgsfield Soul 2.0 is a picture engine (the key IS in the bag)', () => {
    it('Make an image lists Soul 2 and never Higgsfield\'s video models', () => {
        const hf = getEditorProviderOptions('text-to-image').filter((o) => o.providerId === 'higgsfield');
        expect(hf.map((o) => o.modelName)).toEqual(['Higgsfield Soul 2.0']);
    });
});

describe('S3-11 — Topaz video makers send H.264 unless H.265 is picked by name (Chromium plays no H.265)', () => {
    const base = { type: 'video', capability: 'video-to-video', prompt: '', sourceVideo: 'https://x/clip.mp4' } as unknown as GenerationRequest;
    const body = (id: string, po: Record<string, unknown> = {}) => {
        const out = getProviderById(id)!.requestTransformer!({ ...base, providerOptions: po } as GenerationRequest) as { body: Record<string, unknown> };
        return out.body;
    };
    it.each(['fal-topaz-video-denoise', 'fal-topaz-video-refine', 'fal-topaz-colorize-video'])('%s: untouched → H264_output true', (id) => {
        expect(body(id).H264_output).toBe(true);
    });
    it('"H.265 (default)" picked by name still sends H.265', () => {
        expect(body('fal-topaz-video-denoise', { outputFormat: 'H.265 (default)' }).H264_output).toBeUndefined();
    });
});
