/* H-RUN-97 guard (live 2026-11-11): asked "LTX 2.5 Fast · fal · 720p · 5 s" on Shot 1 whose last take was made on
   Higgsfield → the AD said "raising LTX card" but the card was Higgsfield's $2.31, twice. Pins: an existing shot on
   engine A + a named engine B → the card's cell is B and the run's cell is B; the shot's pick switches to B in the RUN
   (KR3-8, 2026-11-17: never at the ask — a Not now changes nothing). */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Segment } from '@/lib/segments';

vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey', 'higgsfieldKey']), gpuReachable: false, today: '2026-11-11' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});

import { registerSegmentMaker, registerSegmentAdder } from '@/components/vpb/ltx/muybridge-handle';
import { videoCell, type VideoCell } from '@/components/vpb/ltx/video-cell';
import { estimateADJobAsync } from '@/lib/assistant-director/ad-budget';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { useSegments } from '@/stores/segment-store';

const LTX_FAST = 'fal-ltx|ltx-2-5-fast';
let SENT: VideoCell | null = null;

beforeEach(() => {
    SENT = null;
    useSegments.setState({ segments: [] } as never);
    registerSegmentAdder(() => ({ ok: false, error: 'no new shots in this test' }) as never);
    // The runner decides from the SHOT's own pick (use-segment-runner: `want: seg.modelPick`), and refuses a pin that differs.
    registerSegmentMaker(async (id: string, pin?: string) => {
        const seg = useSegments.getState().segments.find((s) => s.id === id)!;
        const c = await videoCell({ job: seg.job, want: seg.modelPick, seconds: seg.duration, resolution: seg.resolution, aspect: '16:9' });
        if ('error' in c) return { ok: false, error: c.error };
        if (pin && pin !== c.pick) return { ok: false, error: `pin ${pin} ≠ ${c.pick}` };
        SENT = c;
        return { ok: false, error: 'stopped by the test after the send was decided' };
    });
});

describe('a named engine for a new take of an existing shot', () => {
    it('shot on Higgsfield, asked LTX 2.5 Fast · fal → pick switched, card cell = LTX, run cell = LTX', async () => {
        const hf = (await videoCell({ job: 'text-to-video', want: 'Cinema Studio 4.0 via Higgsfield', seconds: 5 }));
        if ('error' in hf) throw new Error(hf.error);
        useSegments.getState().add({ id: 'seg-1', trackId: 'V1', start: 0, duration: 5, job: 'text-to-video', prompt: 'a lighthouse',
            modelPick: hf.pick, resolution: '720p', source: {}, status: 'done' } as unknown as Segment);

        const tool = getADTool('makeSegment')!;
        const args = { segmentId: 'seg-1', engine: 'LTX 2.5 Fast · fal', resolution: '720p' };
        expect(await tool.precheck!(args)).toBeNull();
        // KR3-8 (owner 2026-11-17): the ask only CHECKS — a Not now must leave the shot's engine as it was. The card prices
        // the named engine from the args (below); the pick switches in the run, after Go ahead.
        expect(useSegments.getState().segments[0].modelPick).toBe(hf.pick);

        const est = await estimateADJobAsync(tool, args);
        expect(est.cellId).toBe(LTX_FAST);
        expect(est.engine).toMatch(/LTX 2\.5 Fast/);
        await tool.run({ ...args, cell: est.cellId });
        expect(SENT?.pick).toBe(LTX_FAST);
        expect(useSegments.getState().segments[0].modelPick).toBe(LTX_FAST); // switched in the run
    });

    it('the card prices the named engine even before the switch (no stale pick on the card)', async () => {
        useSegments.getState().add({ id: 'seg-2', trackId: 'V1', start: 0, duration: 5, job: 'text-to-video', prompt: 'x',
            modelPick: 'higgsfield|higgsfield/cinema-studio/4.0', source: {}, status: 'done' } as unknown as Segment);
        const est = await estimateADJobAsync(getADTool('makeSegment')!, { segmentId: 'seg-2', engine: LTX_FAST });
        expect(est.cellId).toBe(LTX_FAST);
    });

    it('a named engine the keys can\'t run is refused before any card; the pick is left alone', async () => {
        useSegments.getState().add({ id: 'seg-3', trackId: 'V1', start: 0, duration: 5, job: 'text-to-video', prompt: 'x',
            modelPick: LTX_FAST, source: {}, status: 'done' } as unknown as Segment);
        const r = await getADTool('makeSegment')!.precheck!({ segmentId: 'seg-3', engine: 'no such engine' });
        expect(r).toMatch(/Nothing was spent/);
        expect(useSegments.getState().segments[0].modelPick).toBe(LTX_FAST);
    });
});
