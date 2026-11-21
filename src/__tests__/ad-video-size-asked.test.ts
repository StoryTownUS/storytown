/* H-RUN-90 guard (owner 2026-11-11: "the exact size the director asks for must reach the model; show real pixels").
   Live: "5-second video from shot 1A's picture, LTX through fal at 720p" → the card said "exact size shown after the first take … this
   call makes 1080p, not the requested 720p": generateVideo had no size argument, so the film's Output target ran.
   Pins: asked 720p → the PRICED send (pay card) and the SENT send (the runner's videoCell on the shot) are both 720p =
   1280×720 at 16:9, for generateVideo AND makeSegment; the price is that send's price; the film's Output target is
   never changed; an engine that can't make the size says its nearest REAL pixels before the run. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Segment } from '@/lib/segments';

vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-11' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});

import { registerMuybridgeReader, registerSegmentAdder, registerSegmentMaker, registerTrackAdder, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';
import { videoCell, videoSizeSetting, type VideoCell } from '@/components/vpb/ltx/video-cell';
import { estimateADJobAsync } from '@/lib/assistant-director/ad-budget';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { useSegments } from '@/stores/segment-store';
import { useOutputTarget } from '@/stores/output-target-store';

const LTX_FAST = 'fal-ltx|ltx-2-5-fast';
const ok = (a: Awaited<ReturnType<typeof videoCell>>): VideoCell => { if ('error' in a) throw new Error(a.error); return a; };

/** What the runner sent: use-segment-runner calls videoCell with the SHOT's own fields (source-pinned in
 *  video-grid-guards: `resolution: seg.resolution`). The stand-in maker does exactly that and stops. */
let SENT: VideoCell | null = null;
function wireDoors() {
    const snap: TimelineSnapshot = {
        shots: [], timeline: { id: 'tl1', name: 'Film' }, otherTimelines: [], tracks: [], clips: [], segments: [], pictures: [],
        drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 0,
    };
    registerMuybridgeReader(() => snap);
    registerTrackAdder((kind) => ({ ok: true, trackId: 'track-v-1', trackName: 'V1', kind }));
    registerSegmentAdder((a) => {
        const seg = { id: 'seg-new', trackId: a.trackId ?? '', start: a.start, duration: a.duration ?? 5, job: a.job ?? 'text-to-video',
            prompt: a.prompt ?? '', modelPick: a.modelPick, source: {}, status: 'idle' } as unknown as Segment;
        useSegments.getState().add(seg);
        return { ok: true, segment: seg };
    });
    registerSegmentMaker(async (id: string) => {
        const seg = useSegments.getState().segments.find((s) => s.id === id)!;
        SENT = ok(await videoCell({ job: seg.job, want: seg.modelPick, seconds: seg.duration, resolution: seg.resolution, aspect: seg.aspect || '16:9' }));
        return { ok: false, error: 'stopped by the test after the send was decided' };
    });
}

beforeEach(() => {
    SENT = null;
    useSegments.setState({ segments: [] } as never);
    useOutputTarget.setState({ target: '1080p' } as never); // the film says 1080p — the shot's 720p must win
    wireDoors();
});

describe('videoSizeSetting — the director\'s size words → the stored setting', () => {
    it('labels, maker words and pixels', () => {
        expect(videoSizeSetting('720p')).toBe('720p');
        expect(videoSizeSetting('HD')).toBe('720p');
        expect(videoSizeSetting('768p')).toBe('720p');
        expect(videoSizeSetting('1280×720')).toBe('720p');
        expect(videoSizeSetting('720x1280')).toBe('720p');
        expect(videoSizeSetting('1080p')).toBe('1080p');
        expect(videoSizeSetting('2160p')).toBe('4k');
        expect(videoSizeSetting('4K')).toBe('4k');
        expect(videoSizeSetting('cinematic')).toBeNull();
    });
});

describe('asked 720p → priced send == sent send == 1280×720, price = that send', () => {
    it('generateVideo', async () => {
        const tool = getADTool('generateVideo')!;
        const args = { prompt: 'a lighthouse at dusk', engine: LTX_FAST, durationSeconds: 5, resolution: '720p', aspectRatio: '16:9' };
        const est = await estimateADJobAsync(tool, args);
        expect(est.cellId).toBe(LTX_FAST);
        expect(est.quote?.setting).toBe('720p');
        expect(est.quote?.sizeText).toBe('1280×720');
        await tool.run({ ...args, cell: est.cellId });
        expect(SENT).not.toBeNull();
        expect(SENT!.pick).toBe(est.cellId);
        expect(SENT!.send.resolution).toBe('720p');
        expect(SENT!.sizeText).toBe('1280×720');
        expect(SENT!.send.seconds).toBe(est.quote?.seconds);
        expect(est.usd).toBeCloseTo(SENT!.usd!, 6);
        expect(useOutputTarget.getState().target).toBe('1080p'); // THIS shot only
    });

    it('makeSegment (a new shot)', async () => {
        const tool = getADTool('makeSegment')!;
        const args = { job: 'text-to-video', prompt: 'a lighthouse at dusk', start: 0, duration: 5, model: LTX_FAST, resolution: '720p' };
        const est = await estimateADJobAsync(tool, args);
        expect(est.quote?.setting).toBe('720p');
        expect(est.quote?.sizeText).toBe('1280×720');
        await tool.run({ ...args, cell: est.cellId });
        expect(SENT!.send.resolution).toBe('720p');
        expect(SENT!.sizeText).toBe('1280×720');
        expect(est.usd).toBeCloseTo(SENT!.usd!, 6);
        expect(useOutputTarget.getState().target).toBe('1080p');
    });

    it('makeSegment (a new take of an existing 1080p shot, asked 720p)', async () => {
        useSegments.getState().add({ id: 'seg-old', trackId: 'V1', start: 0, duration: 6, job: 'text-to-video', prompt: 'a lighthouse',
            modelPick: LTX_FAST, resolution: '1080p', source: {}, status: 'idle' } as unknown as Segment);
        const tool = getADTool('makeSegment')!;
        const args = { segmentId: 'seg-old', resolution: '720p' };
        const est = await estimateADJobAsync(tool, args);
        expect(est.quote?.sizeText).toBe('1280×720');
        await tool.run({ ...args, cell: est.cellId });
        expect(SENT!.sizeText).toBe('1280×720');
        expect(est.usd).toBeCloseTo(SENT!.usd!, 6);
    });

    it('a size that is not a size is refused before anything is placed', async () => {
        const r = await getADTool('generateVideo')!.run({ prompt: 'x y z', engine: LTX_FAST, resolution: 'cinematic' });
        expect(r.ok).toBe(false);
        expect(useSegments.getState().segments).toHaveLength(0);
    });
});

describe('an engine that can\'t make the asked size says its nearest REAL pixels before the run', () => {
    it('Kling 3.0 Pro (fal, 1080p only) asked 720p → "made at 1920×1080"', async () => {
        const c = ok(await videoCell({ job: 'text-to-video', want: 'fal-kling-v3|kling-v3.0-pro', seconds: 5, resolution: '720p', aspect: '16:9' }));
        expect(c.send.resolution).toBe('1080p');
        expect(c.notes.join(' ')).toMatch(/doesn't make 720p — it will be made at 1920×1080/);
    });
});
